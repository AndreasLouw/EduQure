import { describe, it, expect, beforeEach } from 'vitest';
import { createRepos, NotFoundError, RepoError, type Repos } from '.';
import { attendance, auditLog, groups, memberships, schedules, sessions } from '../db/schema';
import { verifyChain, type AuditActor } from '../audit';
import { GRADE_RANGE } from '../../grades';
import { openTestDb } from '../test-db';
import type { DB } from '../db';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };
const bad: AuditActor = { type: 'nobody' as AuditActor['type'], id: 'x' };
const G = GRADE_RANGE.min + 2;

let db: DB;
let repos: Repos;

beforeEach(() => {
	({ db } = openTestDb());
	repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
});

const audit = () => db.select().from(auditLog).all();
const mkGroup = (name = '10A', type: 'choir' | 'class' = 'class', year = 2026) =>
	repos.groups.create(admin, { type, name, year });
const mkPerson = (name = 'Anna', surname = 'Smith') => repos.people.add(admin, { name, surname, grade: G });
const T = { email: 't@school.test', role: 'teacher' as const };
const A = { email: 'admin@school.test', role: 'admin' as const };

describe('audited writes', () => {
	it('each write adds exactly one audit row and the chain stays valid', () => {
		const p = mkPerson();
		const base = audit().length;
		const g = mkGroup();
		repos.groups.rename(admin, g.id, '10B');
		repos.groups.addMembers(admin, g.id, [p.id]);
		repos.groups.removeMember(admin, g.id, p.id);
		repos.groups.assignTeacher(admin, g.id, 't@school.test');
		repos.groups.unassignTeacher(admin, g.id, 't@school.test');
		const s = repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '14:00', endsAt: '15:00' });
		repos.groups.removeSchedule(admin, g.id, s.id);
		const rows = audit().slice(base);
		expect(rows.map((r) => [r.action, r.entityType, r.entityId, r.groupId])).toEqual([
			['group.create', 'group', g.id, g.id],
			['group.rename', 'group', g.id, g.id],
			['membership.add', 'group', g.id, g.id],
			['membership.remove', 'group', g.id, g.id],
			['group.teacher.add', 'group', g.id, g.id],
			['group.teacher.remove', 'group', g.id, g.id],
			['schedule.add', 'schedule', s.id, g.id],
			['schedule.remove', 'schedule', s.id, g.id]
		]);
		expect(verifyChain(db).ok).toBe(true);
	});

	it('rolls back when the audit write fails', () => {
		const p = mkPerson();
		const g = mkGroup();
		expect(() => repos.groups.create(bad, { type: 'class', name: 'X', year: 2026 })).toThrow();
		expect(db.select().from(groups).all()).toHaveLength(1);
		expect(() => repos.groups.addMembers(bad, g.id, [p.id])).toThrow();
		expect(db.select().from(memberships).all()).toHaveLength(0);
		expect(() => repos.groups.addSchedule(bad, g.id, { weekday: 1, startsAt: '08:00', endsAt: '09:00' })).toThrow();
		expect(db.select().from(schedules).all()).toHaveLength(0);
	});

	it('no-ops write nothing and log nothing', () => {
		const p = mkPerson();
		const g = mkGroup();
		repos.groups.addMembers(admin, g.id, [p.id]);
		repos.groups.assignTeacher(admin, g.id, 't@school.test');
		const n = audit().length;
		repos.groups.rename(admin, g.id, '10A');
		expect(repos.groups.addMembers(admin, g.id, [p.id])).toEqual({ added: 0 });
		repos.groups.assignTeacher(admin, g.id, 'T@School.test');
		const q = mkPerson('Other', 'Person');
		const h = mkGroup('9A');
		const m = audit().length;
		repos.groups.removeMember(admin, g.id, q.id);
		repos.groups.unassignTeacher(admin, h.id, 't@school.test');
		expect(m).toBe(n + 2); // only the two setup writes (person.add, group.create)
		expect(audit().length).toBe(m);
	});

	it('keeps learner names out of audit rows', () => {
		const a = mkPerson('Zanele', 'Mokoena');
		const b = mkPerson('Sipho', 'Dlamini');
		const g = mkGroup();
		repos.groups.addMembers(admin, g.id, [a.id, b.id]);
		repos.groups.removeMember(admin, g.id, b.id);
		const rows = audit().filter((r) => r.action.startsWith('membership.'));
		const add = rows.find((r) => r.action === 'membership.add')!;
		expect(JSON.parse(add.changes!)).toEqual({ personIds: [a.id, b.id] });
		for (const r of audit()) {
			const { hash, prevHash, ...rest } = r;
			void hash;
			void prevHash;
			const text = JSON.stringify(rest).toLowerCase();
			for (const n of ['zanele', 'mokoena', 'sipho', 'dlamini']) expect(text).not.toContain(n);
		}
	});
});

describe('groups', () => {
	it('stores the trimmed name', () => {
		expect(mkGroup('  10A  ').name).toBe('10A');
	});

	it('rejects duplicates without an audit row, allows other type or year', () => {
		mkGroup('Senior', 'choir', 2026);
		const n = audit().length;
		expect(() => mkGroup('Senior', 'choir', 2026)).toThrow(RepoError);
		expect(audit().length).toBe(n);
		expect(() => mkGroup('Senior', 'class', 2026)).not.toThrow();
		expect(() => mkGroup('Senior', 'choir', 2027)).not.toThrow();
	});

	it('validates input', () => {
		const c = (v: { type: unknown; name: unknown; year: unknown }) => repos.groups.create(admin, v);
		expect(() => c({ type: 'club', name: 'x', year: 2026 })).toThrow(RepoError);
		expect(() => c({ type: 'class', name: '  ', year: 2026 })).toThrow(RepoError);
		for (const year of [2019, 2101, 2026.5, NaN]) {
			expect(() => c({ type: 'class', name: 'x', year })).toThrow(RepoError);
		}
	});

	it('rename rejects a name used in the same type and year, and unknown groups', () => {
		mkGroup('10A');
		const b = mkGroup('10B');
		expect(() => repos.groups.rename(admin, b.id, '10A')).toThrow(RepoError);
		expect(() => repos.groups.rename(admin, 'nope', 'x')).toThrow(NotFoundError);
		expect(() => repos.groups.addMembers(admin, 'nope', ['x'])).toThrow(NotFoundError);
	});
});

describe('memberships', () => {
	it('lists members by surname', () => {
		const g = mkGroup();
		const z = mkPerson('A', 'Zulu');
		const a = mkPerson('B', 'Adams');
		repos.groups.addMembers(admin, g.id, [z.id, a.id]);
		expect(repos.groups.members(g.id).map((m) => m.surname)).toEqual(['Adams', 'Zulu']);
		expect(repos.groups.list()[0].memberCount).toBe(2);
	});

	it('rejects inactive and unknown learners, writing none of the batch', () => {
		const g = mkGroup();
		const ok = mkPerson('A', 'One');
		const off = mkPerson('B', 'Two');
		repos.people.update(admin, off.id, { active: false });
		expect(() => repos.groups.addMembers(admin, g.id, [ok.id, off.id])).toThrow(RepoError);
		expect(() => repos.groups.addMembers(admin, g.id, [ok.id, 'missing'])).toThrow(RepoError);
		expect(() => repos.groups.addMembers(admin, g.id, [])).toThrow(RepoError);
		expect(repos.groups.members(g.id)).toHaveLength(0);
	});

	it('activeOnly hides learners deactivated after joining; forPerson lists their groups', () => {
		const g1 = mkGroup('10A');
		const g2 = mkGroup('10B');
		mkGroup('10C');
		const p = mkPerson();
		repos.groups.addMembers(admin, g1.id, [p.id]);
		repos.groups.addMembers(admin, g2.id, [p.id]);
		repos.people.update(admin, p.id, { active: false });
		expect(repos.groups.members(g1.id)).toHaveLength(1);
		expect(repos.groups.members(g1.id, { activeOnly: true })).toHaveLength(0);
		expect(repos.groups.forPerson(p.id).map((g) => g.id).sort()).toEqual([g1.id, g2.id].sort());
	});

	it('removing a member keeps their attendance', () => {
		const g = mkGroup();
		const p = mkPerson();
		repos.groups.addMembers(admin, g.id, [p.id]);
		db.insert(sessions).values({ id: 's', groupId: g.id, date: '2026-03-02', startsAt: '14:00', endsAt: '15:00' }).run();
		db.insert(attendance)
			.values({ sessionId: 's', personId: p.id, status: 'present', source: 'manual', updatedBy: 'x' })
			.run();
		repos.groups.removeMember(admin, g.id, p.id);
		expect(db.select().from(attendance).all()).toHaveLength(1);
		expect(repos.groups.members(g.id)).toHaveLength(0);
	});
});

describe('group teachers', () => {
	it('rejects unknown and deactivated teachers', () => {
		const g = mkGroup();
		expect(() => repos.groups.assignTeacher(admin, g.id, 'nobody@school.test')).toThrow(RepoError);
		repos.teachers.add(admin, { email: 'off@school.test', role: 'teacher' });
		repos.teachers.update(admin, 'off@school.test', { active: false });
		expect(() => repos.groups.assignTeacher(admin, g.id, 'off@school.test')).toThrow(RepoError);
	});

	it('normalises the email and lists assigned teachers', () => {
		const g = mkGroup();
		repos.groups.assignTeacher(admin, g.id, ' T@School.test ');
		expect(repos.groups.teachersFor(g.id).map((t) => t.email)).toEqual(['t@school.test']);
	});
});

describe('schedules', () => {
	const add = (groupId: string, weekday: unknown, startsAt: string, endsAt: string) =>
		repos.groups.addSchedule(admin, groupId, { weekday, startsAt, endsAt });

	it('validates weekday and times', () => {
		const g = mkGroup();
		const n = audit().length;
		for (const w of [0, 8, 1.5, NaN]) expect(() => add(g.id, w, '14:00', '15:00')).toThrow(RepoError);
		for (const t of ['7:30', '24:00', '12:60']) {
			expect(() => add(g.id, 1, t, '23:59')).toThrow(RepoError);
		}
		expect(() => add(g.id, 1, '14:00', '14:00')).toThrow(RepoError);
		expect(() => add(g.id, 1, '14:00', '13:00')).toThrow(RepoError);
		expect(audit().length).toBe(n);
	});

	it('allows one schedule per weekday, in the repo and in the database', () => {
		const g = mkGroup();
		const first = add(g.id, 2, '14:00', '15:00');
		const n = audit().length;
		expect(() => add(g.id, 2, '16:00', '17:00')).toThrow(RepoError);
		expect(repos.groups.schedulesFor(g.id)).toEqual([first]);
		expect(audit().length).toBe(n);
		expect(() =>
			db.insert(schedules).values({ id: 'dup', groupId: g.id, weekday: 2, startsAt: '08:00', endsAt: '09:00' }).run()
		).toThrow();
	});

	it('refuses to remove another group\'s schedule', () => {
		const g1 = mkGroup('10A');
		const g2 = mkGroup('10B');
		const s = add(g1.id, 3, '14:00', '15:00');
		expect(() => repos.groups.removeSchedule(admin, g2.id, s.id)).toThrow(NotFoundError);
		expect(repos.groups.schedulesFor(g1.id)).toHaveLength(1);
	});
});

describe('viewer access', () => {
	it('teachers see only assigned groups, admins see all', () => {
		const g1 = mkGroup('10A');
		const g2 = mkGroup('10B');
		repos.groups.assignTeacher(admin, g1.id, T.email);
		expect(repos.groups.listForViewer(T).map((g) => g.id)).toEqual([g1.id]);
		expect(repos.groups.listForViewer(A).map((g) => g.id).sort()).toEqual([g1.id, g2.id].sort());
		expect(repos.groups.canAccess(T, g1.id)).toBe(true);
		expect(repos.groups.canAccess(T, g2.id)).toBe(false);
		repos.groups.unassignTeacher(admin, g1.id, T.email);
		expect(repos.groups.canAccess(T, g1.id)).toBe(false);
		expect(repos.groups.canAccess(A, 'missing')).toBe(false);
		expect(repos.groups.canAccess(A, g2.id)).toBe(true);
	});
});
