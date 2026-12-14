import { describe, it, expect, beforeEach } from 'vitest';
import { createRepos, NotFoundError, RepoError, type Repos } from '.';
import { auditLog, devices } from '../db/schema';
import { hashToken } from './devices';
import { verifyChain, type AuditActor } from '../audit';
import { openTestDb } from '../test-db';
import type { DB } from '../db';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };
let db: DB;
let repos: Repos;

beforeEach(() => {
	({ db } = openTestDb());
	repos = createRepos(db);
});

describe('devices', () => {
	it('returns the token once and stores only its hash, never auditing it', () => {
		const { device, token } = repos.devices.create(admin, { name: ' Hall reader ' });
		expect(device.name).toBe('Hall reader');
		const row = db.select().from(devices).all()[0];
		expect(row.tokenHash).toBe(hashToken(token));
		expect(JSON.stringify(row)).not.toContain(token);
		const rows = JSON.stringify(db.select().from(auditLog).all());
		expect(rows).not.toContain(token);
		expect(rows).not.toContain(row.tokenHash);
		expect(JSON.stringify(device)).not.toContain(row.tokenHash);
	});

	it('rejects bad names', () => {
		expect(() => repos.devices.create(admin, { name: '  ' })).toThrow(RepoError);
		expect(() => repos.devices.create(admin, { name: 'x'.repeat(101) })).toThrow(RepoError);
	});

	it('authenticates valid tokens only, and not after revoke', () => {
		const { device, token } = repos.devices.create(admin, { name: 'A' });
		expect(repos.devices.authenticate(token)).toEqual({ id: device.id, name: 'A' });
		expect(repos.devices.authenticate('x'.repeat(43))).toBeNull();
		expect(repos.devices.authenticate('short')).toBeNull();
		expect(repos.devices.authenticate('')).toBeNull();
		expect(repos.devices.authenticate('x'.repeat(201))).toBeNull();
		repos.devices.revoke(admin, device.id);
		expect(repos.devices.authenticate(token)).toBeNull();
	});

	it('audits create and revoke; a second revoke writes nothing', () => {
		const { device } = repos.devices.create(admin, { name: 'A' });
		repos.devices.revoke(admin, device.id);
		const n = db.select().from(auditLog).all().length;
		repos.devices.revoke(admin, device.id);
		const rows = db.select().from(auditLog).all();
		expect(rows.length).toBe(n);
		expect(rows.map((r) => r.action)).toEqual(['device.create', 'device.revoke']);
		expect(() => repos.devices.revoke(admin, 'nope')).toThrow(NotFoundError);
		expect(verifyChain(db).ok).toBe(true);
	});

	it('list never exposes the token hash', () => {
		repos.devices.create(admin, { name: 'A' });
		const [d] = repos.devices.list();
		expect(Object.keys(d).sort()).toEqual(['createdAt', 'id', 'name', 'revokedAt']);
	});
});
