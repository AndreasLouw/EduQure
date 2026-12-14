import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createRepos, NotFoundError, RepoError, type Repos } from '.';
import { attendance, auditLog, sessions, people } from '../db/schema';
import { verifyChain, type AuditActor } from '../audit';
import { openTestDb } from '../test-db';
import type { DB } from '../db';
import { GRADE_RANGE } from '../../grades';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };
const tActor: AuditActor = { type: 'teacher', id: 't@school.test' };
const bad: AuditActor = { type: 'nobody' as AuditActor['type'], id: 'x' };
const A = { email: 'admin@school.test', role: 'admin' as const };
const T = { email: 't@school.test', role: 'teacher' as const };
const OTHER = { email: 'other@school.test', role: 'teacher' as const };
const TODAY = '2026-03-16';
const D1 = '2026-03-02'; // Monday, scheduled
const D2 = '2026-03-09';
const G = GRADE_RANGE.min + 2;
const TAG = 'AABBCCDD';

let db: DB;
let repos: Repos;

beforeEach(() => {
	({ db } = openTestDb());
	repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
	repos.teachers.add(admin, { email: 'other@school.test', role: 'teacher' });
});

const audit = () => db.select().from(auditLog).all();
const counts = () => [
	db.select().from(sessions).all().length,
	db.select().from(attendance).all().length,
	audit().length
];

function fixture(type: 'class' | 'choir' = 'class') {
	const g = repos.groups.create(admin, { type, name: 'G1', year: 2026 });
	repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
	repos.groups.assignTeacher(admin, g.id, 't@school.test');
	const mk = (name: string, surname: string) => {
		const p = repos.people.add(admin, { name, surname, grade: G });
		repos.groups.addMembers(admin, g.id, [p.id]);
		return p;
	};
	const anna = mk('Anna', 'Adams');
	const ben = mk('Ben', 'Brown');
	const cleo = mk('Cleo', 'Clark');
	return { g, anna, ben, cleo };
}

const save = (
	groupId: string,
	date: string,
	entries: { personId: string; status: string; homeworkDone?: boolean | null }[],
	extra: { homeworkChecked?: boolean; times?: { startsAt: string; endsAt: string }; viewer?: { email: string; role: 'admin' | 'teacher' }; actor?: AuditActor } = {}
) =>
	repos.register.save(
		extra.viewer ?? T,
		extra.actor ?? tActor,
		{
			groupId,
			date,
			entries: entries.map((e) => ({ personId: e.personId, status: e.status, homeworkDone: e.homeworkDone ?? null })),
			homeworkChecked: extra.homeworkChecked,
			times: extra.times
		},
		{ today: TODAY }
	);
const load = (groupId: string, date: string, viewer: { email: string; role: 'admin' | 'teacher' } = T) => repos.register.load(viewer, groupId, date, { today: TODAY });
const row = (v: ReturnType<typeof load>, id: string) => v.rows.find((r) => r.personId === id)!;

describe('load', () => {
	it('writes nothing and shows the scheduled window', () => {
		const { g } = fixture();
		const before = counts();
		const v = load(g.id, D1);
		expect(v.window).toEqual({ startsAt: '16:00', endsAt: '18:00' });
		expect(v.session).toBeNull();
		expect(v.rows).toHaveLength(3);
		expect(v.rows.every((r) => r.status === null && r.editable)).toBe(true);
		expect(v.rows.map((r) => r.surname)).toEqual(['Adams', 'Brown', 'Clark']);
		expect(v.homeworkChecked).toBe(false);
		expect(counts()).toEqual(before);
	});

	it('flags blocked dates', () => {
		const { g } = fixture();
		expect(load(g.id, '2026-03-23').blocked).toBe('future');
		expect(load(g.id, '2025-03-03').blocked).toBe('outside_year');
		expect(load(g.id, D1).blocked).toBeNull();
		expect(() => load(g.id, 'nope')).toThrow(RepoError);
	});
});

describe('save', () => {
	it('writes session, attendance and both audit rows in one transaction', () => {
		const { g, anna, ben } = fixture();
		const base = audit().length;
		const r = save(g.id, D1, [
			{ personId: anna.id, status: 'present' },
			{ personId: ben.id, status: 'absent' }
		]);
		expect(r.changed).toBe(2);
		const att = db.select().from(attendance).all();
		expect(att).toHaveLength(2);
		expect(att.every((a) => a.source === 'manual' && a.updatedBy === 't@school.test')).toBe(true);
		const rows = audit().slice(base);
		expect(rows.map((x) => x.action)).toEqual(['session.create', 'register.save']);
		expect(rows[1].id).toBe(rows[0].id + 1);
		expect(rows.every((x) => x.groupId === g.id)).toBe(true);
		const ch = JSON.parse(rows[1].changes!);
		expect(ch.rows[anna.id].status).toEqual([null, 'present']);
		expect(ch.homeworkChecked).toBe(false);
		expect(rows[1].entityId).toBe(r.sessionId);
		expect(verifyChain(db).ok).toBe(true);
	});

	it('rolls back on a non-member and on a failed audit write', () => {
		const { g, anna } = fixture();
		const stranger = repos.people.add(admin, { name: 'Zed', surname: 'Zulu', grade: G });
		const before = counts();
		expect(() =>
			save(g.id, D1, [
				{ personId: anna.id, status: 'present' },
				{ personId: stranger.id, status: 'present' }
			])
		).toThrow(RepoError);
		expect(counts()).toEqual(before);
		expect(() => save(g.id, D1, [{ personId: anna.id, status: 'present' }], { actor: bad })).toThrow();
		expect(counts()).toEqual(before);
	});

	it('a second save adds no session.create and logs only the changed person', () => {
		const { g, anna, ben } = fixture();
		save(g.id, D1, [
			{ personId: anna.id, status: 'present' },
			{ personId: ben.id, status: 'absent' }
		]);
		const base = audit().length;
		const r = save(g.id, D1, [
			{ personId: anna.id, status: 'present' },
			{ personId: ben.id, status: 'excused' }
		]);
		expect(r.changed).toBe(1);
		const rows = audit().slice(base);
		expect(rows.map((x) => x.action)).toEqual(['register.save']);
		const ch = JSON.parse(rows[0].changes!);
		expect(Object.keys(ch.rows)).toEqual([ben.id]);
		expect(ch.rows[ben.id].status).toEqual(['absent', 'excused']);
	});

	it('a no-op writes nothing, even on a scheduled date', () => {
		const { g, anna } = fixture();
		const before = counts();
		expect(save(g.id, D1, []).changed).toBe(0);
		expect(counts()).toEqual(before);
		save(g.id, D1, [{ personId: anna.id, status: 'present' }]);
		const after = counts();
		expect(save(g.id, D1, [{ personId: anna.id, status: 'present' }]).changed).toBe(0);
		expect(counts()).toEqual(after);
	});

	it('isolates dates (v1 bug)', () => {
		const { g, anna } = fixture();
		save(g.id, D1, [{ personId: anna.id, status: 'present' }]);
		expect(load(g.id, D2).rows.every((r) => r.status === null)).toBe(true);
	});

	it('rejects future, other-year and invalid dates', () => {
		const { g, anna } = fixture();
		const before = counts();
		for (const d of ['2026-03-23', '2025-03-03', 'nope']) {
			expect(() => save(g.id, d, [{ personId: anna.id, status: 'present' }])).toThrow(RepoError);
		}
		expect(counts()).toEqual(before);
	});

	it('ad-hoc: needs times when unscheduled', () => {
		const { g, anna } = fixture();
		const d = '2026-03-03';
		expect(() => save(g.id, d, [{ personId: anna.id, status: 'present' }])).toThrow(RepoError);
		expect(counts()[0]).toBe(0);
		save(g.id, d, [{ personId: anna.id, status: 'present' }], { times: { startsAt: '09:00', endsAt: '10:00' } });
		expect(load(g.id, d).session?.startsAt).toBe('09:00');
	});

	it('rejects duplicates and unknown statuses', () => {
		const { g, anna } = fixture();
		expect(() =>
			save(g.id, D1, [
				{ personId: anna.id, status: 'present' },
				{ personId: anna.id, status: 'absent' }
			])
		).toThrow(RepoError);
		expect(() => save(g.id, D1, [{ personId: anna.id, status: 'late' }])).toThrow(RepoError);
		expect(counts()).toEqual([0, 0, audit().length]);
	});
});

describe('access', () => {
	it('hides groups from unassigned teachers and unknown ids', () => {
		const { g, anna } = fixture();
		const before = counts();
		expect(() => load(g.id, D1, OTHER)).toThrow(NotFoundError);
		expect(() => save(g.id, D1, [{ personId: anna.id, status: 'present' }], { viewer: OTHER })).toThrow(NotFoundError);
		expect(() => load('nope', D1)).toThrow(NotFoundError);
		expect(counts()).toEqual(before);
	});

	it('lets an assigned teacher and an admin in', () => {
		const { g, anna } = fixture();
		expect(save(g.id, D1, [{ personId: anna.id, status: 'present' }]).changed).toBe(1);
		expect(save(g.id, D1, [{ personId: anna.id, status: 'absent' }], { viewer: A, actor: admin }).changed).toBe(1);
		expect(load(g.id, D1, A).rows.length).toBe(3);
	});
});

describe('homework switch', () => {
	const hwOf = (id: string) => db.select().from(attendance).where(eq(attendance.personId, id)).get()!.homeworkDone;

	it('off saves null even if true is sent', () => {
		const { g, anna } = fixture();
		save(g.id, D1, [{ personId: anna.id, status: 'present', homeworkDone: true }], { homeworkChecked: false });
		expect(hwOf(anna.id)).toBeNull();
	});

	it('on saves true/false for present learners and null for others', () => {
		const { g, anna, ben, cleo } = fixture();
		const x = repos.people.add(admin, { name: 'Dan', surname: 'Dunn', grade: G });
		repos.groups.addMembers(admin, g.id, [x.id]);
		save(
			g.id,
			D1,
			[
				{ personId: anna.id, status: 'present', homeworkDone: true },
				{ personId: ben.id, status: 'present', homeworkDone: false },
				{ personId: cleo.id, status: 'present', homeworkDone: null },
				{ personId: x.id, status: 'excused', homeworkDone: true }
			],
			{ homeworkChecked: true }
		);
		expect([anna, ben, cleo, x].map((p) => hwOf(p.id))).toEqual([true, false, false, null]);
	});

	it('switching off clears earlier values and audits it', () => {
		const { g, anna, ben } = fixture();
		const entries = [
			{ personId: anna.id, status: 'present', homeworkDone: true },
			{ personId: ben.id, status: 'present', homeworkDone: false }
		];
		save(g.id, D1, entries, { homeworkChecked: true });
		expect(load(g.id, D1).homeworkChecked).toBe(true);
		const base = audit().length;
		save(g.id, D1, entries, { homeworkChecked: false });
		const ch = JSON.parse(audit()[base].changes!);
		expect(ch.homeworkChecked).toBe(false);
		expect(ch.rows[anna.id].homeworkDone).toEqual([true, null]);
		expect(ch.rows[ben.id].homeworkDone).toEqual([false, null]);
		expect(hwOf(anna.id)).toBeNull();
		expect(load(g.id, D1).homeworkChecked).toBe(false);
	});

	it('reopen state', () => {
		const { g, anna } = fixture();
		expect(load(g.id, D1).homeworkChecked).toBe(false);
		save(g.id, D1, [{ personId: anna.id, status: 'absent' }], { homeworkChecked: true });
		expect(load(g.id, D1).homeworkChecked).toBe(false); // nobody present
		save(g.id, D2, [{ personId: anna.id, status: 'present', homeworkDone: true }], { homeworkChecked: true });
		expect(load(g.id, D2).homeworkChecked).toBe(true);
	});

	it('choir refuses homework and never reports the switch on', () => {
		const { g, anna } = fixture('choir');
		const before = counts();
		expect(() => save(g.id, D1, [{ personId: anna.id, status: 'present' }], { homeworkChecked: true })).toThrow(RepoError);
		expect(() => save(g.id, D1, [{ personId: anna.id, status: 'present', homeworkDone: false }])).toThrow(RepoError);
		expect(counts()).toEqual(before);
		save(g.id, D1, [{ personId: anna.id, status: 'present' }]);
		expect(load(g.id, D1).homeworkChecked).toBe(false);
	});

	it('a tag row changes when the switch is turned on', () => {
		const { g, anna } = fixture();
		const s = db.insert(sessions).values({ id: 's1', groupId: g.id, date: D1, startsAt: '16:00', endsAt: '18:00' }).returning().get();
		db.insert(attendance).values({ sessionId: s.id, personId: anna.id, status: 'present', source: 'tag', timeIn: '2026-03-02T13:02:00Z', updatedBy: 'dev-1' }).run();
		expect(save(g.id, D1, [{ personId: anna.id, status: 'present' }], { homeworkChecked: false }).changed).toBe(0);
		expect(db.select().from(attendance).get()!.source).toBe('tag');
		const base = audit().length;
		save(g.id, D1, [{ personId: anna.id, status: 'present', homeworkDone: false }], { homeworkChecked: true });
		const ch = JSON.parse(audit()[base].changes!);
		expect(ch.rows[anna.id].homeworkDone).toEqual([null, false]);
		expect(db.select().from(attendance).get()!.source).toBe('manual');
	});
});

describe('homework switch and former members', () => {
	it('a former member\'s value does not keep the switch on', () => {
		const { g, anna, ben } = fixture();
		save(
			g.id,
			D1,
			[
				{ personId: anna.id, status: 'present', homeworkDone: true },
				{ personId: ben.id, status: 'present', homeworkDone: false }
			],
			{ homeworkChecked: true }
		);
		repos.groups.removeMember(admin, g.id, anna.id);
		save(g.id, D1, [{ personId: ben.id, status: 'present' }], { homeworkChecked: false });
		const v = load(g.id, D1);
		expect(row(v, anna.id).homeworkDone).toBe(true); // read-only, untouched
		expect(v.homeworkChecked).toBe(false);
		const before = counts();
		expect(save(g.id, D1, [{ personId: ben.id, status: 'present' }], { homeworkChecked: false }).changed).toBe(0);
		expect(counts()).toEqual(before);
		expect(db.select().from(attendance).where(eq(attendance.personId, ben.id)).get()!.homeworkDone).toBeNull();
	});
});

describe('concurrent identical save', () => {
	it('writes no audit row when the in-transaction recheck finds nothing', () => {
		const { g, anna } = fixture();
		save(g.id, D1, [{ personId: anna.id, status: 'present' }]);
		const before = counts();
		// first plan (outside the transaction) sees a change, then a rival save lands
		const real = db.transaction.bind(db);
		let raced = false;
		(db as any).transaction = (fn: any, opts: any) => {
			if (!raced) {
				raced = true;
				db.insert(attendance)
					.values({ sessionId: db.select().from(sessions).get()!.id, personId: anna.id, status: 'absent', source: 'manual', updatedBy: 'x' })
					.onConflictDoUpdate({ target: [attendance.sessionId, attendance.personId], set: { status: 'absent' } })
					.run();
			}
			return real(fn, opts);
		};
		const r = save(g.id, D1, [{ personId: anna.id, status: 'absent' }]);
		(db as any).transaction = real;
		expect(raced).toBe(true);
		expect(r.changed).toBe(0);
		expect(audit().length).toBe(before[2]);
	});
});

describe('tag rows', () => {
	it('keeps unchanged tag rows, and keeps time_in when changed', () => {
		const { g, anna, ben } = fixture();
		const s = db.insert(sessions).values({ id: 's1', groupId: g.id, date: D1, startsAt: '16:00', endsAt: '18:00' }).returning().get();
		for (const p of [anna, ben]) {
			db.insert(attendance).values({ sessionId: s.id, personId: p.id, status: 'present', source: 'tag', timeIn: '2026-03-02T13:02:00Z', updatedBy: 'dev-1' }).run();
		}
		expect(row(load(g.id, D1), anna.id).timeIn).toBe('15:02');
		const base = audit().length;
		save(g.id, D1, [
			{ personId: anna.id, status: 'present' },
			{ personId: ben.id, status: 'excused' }
		]);
		const atts = db.select().from(attendance).all();
		const a = atts.find((x) => x.personId === anna.id)!;
		const b = atts.find((x) => x.personId === ben.id)!;
		expect(a.source).toBe('tag');
		expect([b.source, b.timeIn]).toEqual(['manual', '2026-03-02T13:02:00Z']);
		const ch = JSON.parse(audit()[base].changes!);
		expect(Object.keys(ch.rows)).toEqual([ben.id]);
		expect(ch.rows[ben.id].source).toEqual(['tag', 'manual']);
	});
});

describe('membership', () => {
	it('lists inactive members only with a row, and former members read-only', () => {
		const { g, anna, ben, cleo } = fixture();
		save(g.id, D1, [
			{ personId: anna.id, status: 'present' },
			{ personId: ben.id, status: 'present' }
		]);
		repos.people.update(admin, ben.id, { active: false });
		repos.people.update(admin, cleo.id, { active: false });
		repos.groups.removeMember(admin, g.id, anna.id);

		const v = load(g.id, D1);
		expect(v.rows.map((r) => r.personId).sort()).toEqual([anna.id, ben.id].sort());
		expect(row(v, ben.id).editable).toBe(true);
		expect(row(v, anna.id).editable).toBe(false);
		expect(() => save(g.id, D1, [{ personId: anna.id, status: 'absent' }])).toThrow(RepoError);
		expect(load(g.id, D2).rows).toHaveLength(0); // inactive, no row, and anna left
	});
});

describe('audit content', () => {
	it('never contains names or tag uids', () => {
		const { g, anna, ben } = fixture();
		repos.people.assignTag(admin, anna.id, TAG);
		save(g.id, D1, [
			{ personId: anna.id, status: 'present', homeworkDone: true },
			{ personId: ben.id, status: 'excused' }
		], { homeworkChecked: true });
		save(g.id, D1, [{ personId: anna.id, status: 'absent' }]);
		const text = JSON.stringify(audit());
		for (const p of db.select().from(people).all()) {
			expect(text).not.toContain(p.name);
			expect(text).not.toContain(p.surname);
		}
		expect(text).not.toContain(TAG);
	});
});
