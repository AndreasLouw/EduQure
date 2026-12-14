import { describe, it, expect, beforeEach } from 'vitest';
import { openTestDb } from '../test-db';
import { createRepos, type Repos } from '.';
import { RepoError } from './teachers';
import { auditLog } from '../db/schema';
import { verifyChain, type AuditActor } from '../audit';
import type { DB } from '../db';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };

let db: DB;
let repos: Repos;

beforeEach(() => {
	({ db } = openTestDb());
	repos = createRepos(db);
	repos.teachers.bootstrapAdmins(['Admin@School.test']);
});

const auditRows = () => db.select().from(auditLog).all();

describe('teachers repo', () => {
	it('bootstraps the first admin once, as a system action', () => {
		expect(repos.teachers.getActive('admin@school.test')?.role).toBe('admin');
		expect(repos.teachers.bootstrapAdmins(['second@school.test'])).toBe(0);
		expect(auditRows()).toHaveLength(1);
		expect(auditRows()[0]).toMatchObject({ actorType: 'system', actorId: 'bootstrap', action: 'teacher.add' });
	});

	it('every write leaves an audit row, and the chain stays valid', () => {
		repos.teachers.add(admin, { email: ' Mia@School.test ', role: 'teacher', displayName: 'Mia' });
		repos.teachers.update(admin, 'mia@school.test', { role: 'admin' });
		repos.teachers.update(admin, 'mia@school.test', { active: false });

		const actions = auditRows().map((r) => [r.actorId, r.action, r.entityId]);
		expect(actions).toEqual([
			['bootstrap', 'teacher.add', 'admin@school.test'],
			['admin@school.test', 'teacher.add', 'mia@school.test'],
			['admin@school.test', 'teacher.update', 'mia@school.test'],
			['admin@school.test', 'teacher.update', 'mia@school.test']
		]);
		expect(verifyChain(db).ok).toBe(true);
	});

	it('keeps personal values out of the audit log', () => {
		repos.teachers.add(admin, { email: 'mia@school.test', role: 'teacher', displayName: 'Mia Secret' });
		repos.teachers.update(admin, 'mia@school.test', { displayName: 'Mia Other' });
		for (const r of auditRows()) expect(r.changes ?? '').not.toMatch(/Mia/);
		expect(JSON.parse(auditRows()[2].changes!)).toEqual({ redacted: ['displayName'] });
	});

	it('does not log a no-op update', () => {
		repos.teachers.add(admin, { email: 'mia@school.test', role: 'teacher' });
		repos.teachers.update(admin, 'mia@school.test', { role: 'teacher' });
		expect(auditRows()).toHaveLength(2);
	});

	it('deactivated teachers are no longer active', () => {
		repos.teachers.add(admin, { email: 'mia@school.test', role: 'teacher' });
		repos.teachers.update(admin, 'mia@school.test', { active: false });
		expect(repos.teachers.getActive('mia@school.test')).toBeUndefined();
	});

	it('refuses to remove the last active admin', () => {
		expect(() => repos.teachers.update(admin, 'admin@school.test', { role: 'teacher' })).toThrow(RepoError);
		expect(() => repos.teachers.update(admin, 'admin@school.test', { active: false })).toThrow(RepoError);
		repos.teachers.add(admin, { email: 'second@school.test', role: 'admin' });
		expect(() => repos.teachers.update(admin, 'admin@school.test', { active: false })).not.toThrow();
	});

	it('rejects duplicates and invalid emails without logging', () => {
		expect(() => repos.teachers.add(admin, { email: 'ADMIN@school.test', role: 'teacher' })).toThrow(/already/);
		expect(() => repos.teachers.add(admin, { email: 'not-an-email', role: 'teacher' })).toThrow(/valid/);
		expect(auditRows()).toHaveLength(1);
	});
});

describe('audit repo', () => {
	it('records non-change events and filters by actor and action prefix', () => {
		repos.audit.record(admin, { action: 'audit.view' });
		repos.audit.record({ type: 'system', id: 'auth' }, { action: 'auth.signin.denied', entityId: 'x@y.test' });
		expect(repos.audit.search({ actor: 'ADMIN@school.test' }).map((r) => r.action)).toEqual(['audit.view']);
		expect(repos.audit.search({ action: 'auth.' }).map((r) => r.entityId)).toEqual(['x@y.test']);
		expect(repos.audit.verify().ok).toBe(true);
	});
});
