import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createRepos, type Repos } from '.';
import { attendance, auditLog, people, scans, sessions } from '../db/schema';
import { verifyChain, type AuditActor } from '../audit';
import { openTestDb } from '../test-db';
import type { DB } from '../db';
import { GRADE_RANGE } from '../../grades';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };
const tActor: AuditActor = { type: 'teacher', id: 't@school.test' };
const T = { email: 't@school.test', role: 'teacher' as const };
const NOW = new Date('2026-03-02T22:00:00Z');
const D = '2026-03-02'; // Monday
const TAG = '04A1B2C3D4';
const G = GRADE_RANGE.min + 2;

let db: DB;
let repos: Repos;
let dev: AuditActor;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

beforeEach(() => {
	({ db } = openTestDb());
	repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
	const { device } = repos.devices.create(admin, { name: 'Reader' });
	dev = { type: 'device', id: device.id };
});

const audits = () => db.select().from(auditLog).all();
const counts = () => [
	db.select().from(scans).all().length,
	db.select().from(sessions).all().length,
	db.select().from(attendance).all().length,
	audits().length
];
const at = (hhmmSast: string, date = D) => {
	const [h, m] = hhmmSast.split(':').map(Number);
	return new Date(Date.parse(`${date}T00:00:00Z`) + ((h - 2) * 60 + m) * 60_000).toISOString();
};
const scan = (time: string, tagUid = TAG, id = uuid()) => ({ id, tagUid, at: at(time) });
const ingest = (items: unknown[], now = NOW, actor = dev) => repos.scans.ingest(actor, items as never, { now });
const att = (personId: string) => db.select().from(attendance).where(eq(attendance.personId, personId)).get();
const saveReg = (groupId: string, entries: { personId: string; status: string }[], date = D) =>
	repos.register.save(
		T,
		tActor,
		{ groupId, date, entries: entries.map((e) => ({ ...e, homeworkDone: null })) },
		{ today: '2026-03-16' }
	);

function fixture(type: 'class' | 'choir' = 'choir') {
	const g = repos.groups.create(admin, { type, name: 'G1', year: 2026 });
	repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
	repos.groups.assignTeacher(admin, g.id, 't@school.test');
	const anna = repos.people.add(admin, { name: 'Anna', surname: 'Adams', grade: G, tagUid: TAG });
	const ben = repos.people.add(admin, { name: 'Ben', surname: 'Brown', grade: G, tagUid: 'BBBBBBBB' });
	repos.groups.addMembers(admin, g.id, [anna.id, ben.id]);
	return { g, anna, ben };
}

describe('valid batch and duplicates', () => {
	it('creates the scheduled session and a tag attendance row', () => {
		const { anna } = fixture();
		const s = scan('16:05');
		const r = ingest([s]);
		expect(r).toEqual({ accepted: [s.id], duplicates: [], rejected: [] });
		const [session] = db.select().from(sessions).all();
		expect([session.startsAt, session.endsAt]).toEqual(['16:00', '18:00']);
		expect(att(anna.id)).toMatchObject({ status: 'present', source: 'tag', timeIn: s.at, updatedBy: dev.id, upgradedAt: null });
		const a = audits();
		expect(a.find((x) => x.action === 'session.create')?.actorType).toBe('device');
		expect(a.at(-1)?.action).toBe('device.scans');
		expect(verifyChain(db).ok).toBe(true);
	});

	it('treats a retry, in-batch repeats and other-case ids as duplicates, writing nothing', () => {
		fixture();
		const s = scan('16:05');
		ingest([s]);
		const before = counts();
		const r = ingest([s, { ...s, id: s.id.toUpperCase() }]);
		expect(r.accepted).toEqual([]);
		expect(r.duplicates).toEqual([s.id, s.id.toUpperCase()]);
		expect(counts()).toEqual(before);
		const t = scan('16:06');
		const r2 = ingest([t, t]);
		expect(r2.accepted).toEqual([t.id]);
		expect(r2.duplicates).toEqual([t.id]);
	});

	it('accepts the valid scan in a mixed batch and reports each rejection', () => {
		fixture();
		const ok = scan('16:05');
		const r = ingest([
			{ id: 'nope', tagUid: TAG, at: ok.at },
			{ id: uuid(), tagUid: 'zzzz', at: ok.at },
			{ id: uuid(), tagUid: TAG, at: '1970-01-01T00:00:00Z' },
			{ id: uuid(), tagUid: TAG, at: '2026-03-02T22:10:00Z' },
			{ id: uuid(), tagUid: TAG, at: '2026-03-02T14:00:00+02:00' },
			null,
			ok
		]);
		expect(r.accepted).toEqual([ok.id]);
		expect(r.rejected.map((x) => x.reason)).toEqual([
			'bad_id',
			'bad_tag',
			'bad_timestamp',
			'bad_timestamp',
			'bad_timestamp',
			'bad_id'
		]);
		expect(r.rejected[0].id).toBe('nope');
		expect(r.rejected[1].id).not.toBeNull();
		expect(r.rejected.at(-1)?.id).toBeNull();
	});

	it('echoes ids exactly as sent, and nulls only non-strings and over-long strings', () => {
		fixture();
		const up = uuid().replace(/[a-f]/g, 'A');
		const mixed = '0000000A-0000-4000-8000-00000000000B';
		const long = 'z'.repeat(65);
		const r = ingest([
			{ id: mixed, tagUid: TAG, at: at('16:05') },
			{ id: mixed.toLowerCase(), tagUid: TAG, at: at('16:05') },
			{ id: up, tagUid: 'zzzz', at: at('16:05') },
			{ id: long, tagUid: TAG, at: at('16:05') },
			{ id: 42, tagUid: TAG, at: at('16:05') },
			{ id: 'z'.repeat(64), tagUid: TAG, at: at('16:05') }
		]);
		expect(r.accepted).toEqual([mixed]);
		expect(r.duplicates).toEqual([mixed.toLowerCase()]);
		expect(r.rejected).toEqual([
			{ id: up, reason: 'bad_tag' },
			{ id: null, reason: 'bad_id' },
			{ id: null, reason: 'bad_id' },
			{ id: 'z'.repeat(64), reason: 'bad_id' }
		]);
	});

	it('rejects impossible calendar times instead of rolling them forward', () => {
		fixture();
		const r = ingest([
			{ id: uuid(), tagUid: TAG, at: '2026-02-30T10:00:00Z' },
			{ id: uuid(), tagUid: TAG, at: '2026-03-01T24:00:00Z' },
			{ id: uuid(), tagUid: TAG, at: '2026-03-02T10:60:00Z' },
			{ id: uuid(), tagUid: TAG, at: '2026-03-02T10:00:00.123Z' }
		]);
		expect(r.rejected.map((x) => x.reason)).toEqual(['bad_timestamp', 'bad_timestamp', 'bad_timestamp']);
		expect(r.accepted).toHaveLength(1);
		expect(db.select().from(scans).get()?.at).toBe('2026-03-02T10:00:00.123Z');
	});

	it('records only a rejected row when nothing valid arrives', () => {
		fixture();
		ingest([{ id: 'x', tagUid: TAG, at: 'y' }]);
		expect(counts().slice(0, 3)).toEqual([0, 0, 0]);
		expect(audits().at(-1)?.action).toBe('device.scans.rejected');
		expect(audits().at(-1)?.changes).toBe('{"rejected":1,"reasons":{"bad_id":1}}');
	});

	it('rejects batches over the cap', () => {
		expect(() => ingest(Array.from({ length: 201 }, () => scan('16:05')))).toThrow();
	});
});

describe('overlap rule 2', () => {
	it('picks the closest start among windows that strictly contain the scan', () => {
		const a = repos.groups.create(admin, { type: 'class', name: 'A', year: 2026 });
		const b = repos.groups.create(admin, { type: 'class', name: 'B', year: 2026 });
		repos.groups.addSchedule(admin, a.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
		repos.groups.addSchedule(admin, b.id, { weekday: 1, startsAt: '16:20', endsAt: '17:30' });
		const p = repos.people.add(admin, { name: 'P', surname: 'Q', grade: G, tagUid: TAG });
		repos.groups.addMembers(admin, a.id, [p.id]);
		repos.groups.addMembers(admin, b.id, [p.id]);
		ingest([scan('16:30')]); // inside both; B starts 10 min earlier, A 30 (name order would pick A)
		expect(db.select().from(sessions).all().map((s) => s.groupId)).toEqual([b.id]);
	});
});

describe('unknown tags', () => {
	it('stores the scan without a person, session or attendance', () => {
		fixture();
		const s = scan('16:05', 'CCCCCCCC');
		const r = ingest([s]);
		expect(r.accepted).toEqual([s.id]);
		expect(db.select().from(scans).get()?.personId).toBeNull();
		expect(counts().slice(1, 3)).toEqual([0, 0]);
		expect(JSON.parse(audits().at(-1)!.changes!).unknownTag).toBe(1);
	});

	it('treats an inactive learner like an unknown tag', () => {
		const { anna } = fixture();
		db.update(people).set({ active: false }).where(eq(people.id, anna.id)).run();
		ingest([scan('16:05')]);
		expect(db.select().from(scans).get()?.personId).toBeNull();
		expect(counts()[2]).toBe(0);
	});
});

describe('grace window', () => {
	it.each([
		['15:00', true],
		['14:59', false],
		['18:30', true],
		['18:31', false]
	])('scan at %s matches: %s', (time, matches) => {
		fixture();
		const r = ingest([scan(time)]);
		expect(r.accepted).toHaveLength(1);
		expect(db.select().from(sessions).all().length).toBe(matches ? 1 : 0);
	});
});

describe('time_in', () => {
	it('keeps the earliest time, regardless of batch order or stored format', () => {
		const { anna } = fixture();
		const late = scan('16:30');
		const early = scan('16:10');
		ingest([late]);
		ingest([scan('16:40')]);
		expect(att(anna.id)?.timeIn).toBe(late.at);
		ingest([early]);
		expect(att(anna.id)?.timeIn).toBe(early.at);
		ingest([scan('16:30'), scan('16:05')]);
		expect(att(anna.id)?.timeIn).toBe(at('16:05'));
		// a stored value without milliseconds
		db.update(attendance).set({ timeIn: '2026-03-02T14:05:00Z' }).run();
		const before = counts();
		ingest([{ id: uuid(), tagUid: TAG, at: '2026-03-02T14:05:00.500Z' }]);
		expect(att(anna.id)?.timeIn).toBe('2026-03-02T14:05:00Z');
		expect(counts().slice(0, 3)).toEqual([before[0] + 1, before[1], before[2]]);
	});
});

describe('manual rows', () => {
	it.each(['excused', 'present'])('never touches a manual %s row', (status) => {
		const { g, anna } = fixture();
		saveReg(g.id, [{ personId: anna.id, status }]);
		const before = att(anna.id);
		const auditsBefore = audits().length;
		ingest([scan('16:20')]);
		expect(att(anna.id)).toEqual(before);
		expect(audits().map((a) => a.action)).not.toContain('attendance.upgrade');
		expect(JSON.parse(audits().at(-1)!.changes!).skippedManual).toBe(1);
		expect(audits().length).toBe(auditsBefore + 1);
	});

	it('upgrades a manual absent and flags it for review', () => {
		const { g, ben } = fixture();
		saveReg(g.id, [{ personId: ben.id, status: 'absent' }]);
		const before = att(ben.id)!;
		const s = { id: uuid(), tagUid: 'bbbbbbbb', at: '2026-03-02T14:20:00Z' };
		const r = ingest([s], new Date('2026-03-02T15:00:00.123Z'));
		expect(r.accepted).toEqual([s.id]);
		const after = att(ben.id)!;
		expect(after).toMatchObject({
			status: 'present',
			source: 'tag',
			timeIn: '2026-03-02T14:20:00.000Z',
			upgradedAt: '2026-03-02T15:00:00.123Z',
			updatedBy: dev.id,
			homeworkDone: null
		});
		expect(after.updatedAt).toBe('2026-03-02T15:00:00.123Z');
		expect(before.updatedAt).not.toBe(after.updatedAt);
		const up = audits().find((a) => a.action === 'attendance.upgrade')!;
		expect(up.entityId).toBe(after.sessionId);
		expect(JSON.parse(up.changes!)).toEqual({
			personId: ben.id,
			status: ['absent', 'present'],
			source: ['manual', 'tag'],
			previousUpdatedBy: 't@school.test'
		});
		const batch = JSON.parse(audits().at(-1)!.changes!);
		expect(batch.upgraded).toBe(1);
		expect(batch.attendance).toEqual([{ sessionId: after.sessionId, personId: ben.id, op: 'upgrade' }]);

		// later scans only lower time_in and leave the flag alone
		ingest([scan('16:40', 'BBBBBBBB')]);
		expect(att(ben.id)?.timeIn).toBe('2026-03-02T14:20:00.000Z');
		ingest([scan('16:10', 'BBBBBBBB')]);
		expect(att(ben.id)).toMatchObject({ timeIn: at('16:10'), upgradedAt: '2026-03-02T15:00:00.123Z' });
	});

	it('takes time_in from the scan when an old tag time_in is on the absent row', () => {
		const { g, ben } = fixture();
		ingest([scan('16:05', 'BBBBBBBB')]);
		saveReg(g.id, [{ personId: ben.id, status: 'absent' }]);
		expect(att(ben.id)?.timeIn).toBe(at('16:05'));
		ingest([scan('16:50', 'BBBBBBBB')]);
		expect(att(ben.id)).toMatchObject({ status: 'present', timeIn: at('16:50') });
	});

	it('upgrades once for two scans in a batch and keeps the earliest time', () => {
		const { g, ben } = fixture();
		saveReg(g.id, [{ personId: ben.id, status: 'absent' }]);
		ingest([scan('16:40', 'BBBBBBBB'), scan('16:20', 'BBBBBBBB')]);
		expect(audits().filter((a) => a.action === 'attendance.upgrade')).toHaveLength(1);
		expect(att(ben.id)?.timeIn).toBe(at('16:20'));
	});

	it('keeps updated_at and updated_by for scans that change nothing, and moves them for writes', () => {
		const { anna } = fixture();
		ingest([scan('16:30')], new Date('2026-03-02T15:00:00Z'));
		const first = att(anna.id)!;
		ingest([scan('16:40')], new Date('2026-03-02T15:05:00Z'));
		expect(att(anna.id)).toEqual(first);
		ingest([scan('16:10')], new Date('2026-03-02T15:06:00Z'));
		expect(att(anna.id)).toMatchObject({ updatedAt: '2026-03-02T15:06:00.000Z', updatedBy: dev.id });
	});
});

describe('consistency with the register', () => {
	it('keeps tag rows tag when unchanged, and scans leave a manual excused alone', () => {
		const { g, anna } = fixture();
		ingest([scan('16:05')]);
		saveReg(g.id, [{ personId: anna.id, status: 'present' }]);
		expect(att(anna.id)?.source).toBe('tag');
		saveReg(g.id, [{ personId: anna.id, status: 'excused' }]);
		expect(att(anna.id)).toMatchObject({ source: 'manual', timeIn: at('16:05') });
		ingest([scan('16:01')]);
		expect(att(anna.id)).toMatchObject({ status: 'excused', timeIn: at('16:05') });
	});

	it('re-upgrades when a teacher changes a tag row back to absent', () => {
		const { g, anna } = fixture();
		ingest([scan('16:05')]);
		saveReg(g.id, [{ personId: anna.id, status: 'absent' }]);
		expect(att(anna.id)?.source).toBe('manual');
		ingest([scan('16:30')]);
		expect(att(anna.id)).toMatchObject({ status: 'present', source: 'tag' });
		expect(att(anna.id)?.upgradedAt).not.toBeNull();
	});

	it('keeps tag source and upgraded_at when a teacher saves an upgraded row unchanged', () => {
		const { g, ben } = fixture();
		saveReg(g.id, [{ personId: ben.id, status: 'absent' }]);
		ingest([scan('16:20', 'BBBBBBBB')]);
		saveReg(g.id, [{ personId: ben.id, status: 'present' }]);
		expect(att(ben.id)).toMatchObject({ source: 'tag' });
		expect(att(ben.id)?.upgradedAt).not.toBeNull();
	});
});

describe('session matching', () => {
	it('uses an existing ad-hoc session, but devices never create one', () => {
		const { g, anna } = fixture();
		const tue = '2026-03-03';
		expect(ingest([{ id: uuid(), tagUid: TAG, at: at('10:10', tue) }], new Date('2026-03-03T12:00:00Z')).accepted).toHaveLength(1);
		expect(db.select().from(sessions).all()).toHaveLength(0);
		saveReg(g.id, [{ personId: anna.id, status: 'absent' }], D);
		repos.register.save(
			T,
			tActor,
			{ groupId: g.id, date: tue, entries: [{ personId: anna.id, status: 'absent', homeworkDone: null }], times: { startsAt: '10:00', endsAt: '11:00' } },
			{ today: '2026-03-16' }
		);
		expect(ingest([{ id: uuid(), tagUid: TAG, at: at('10:10', tue) }], new Date('2026-03-03T12:00:00Z')).accepted).toHaveLength(1);
		const s = db.select().from(sessions).where(eq(sessions.date, tue)).get()!;
		expect(db.select().from(attendance).where(eq(attendance.sessionId, s.id)).get()?.status).toBe('present');
	});

	it('maps a scan to one session: back-to-back classes split at the boundary', () => {
		const a = repos.groups.create(admin, { type: 'class', name: 'A', year: 2026 });
		const b = repos.groups.create(admin, { type: 'class', name: 'B', year: 2026 });
		repos.groups.addSchedule(admin, a.id, { weekday: 1, startsAt: '07:30', endsAt: '08:15' });
		repos.groups.addSchedule(admin, b.id, { weekday: 1, startsAt: '08:15', endsAt: '09:00' });
		const p = repos.people.add(admin, { name: 'P', surname: 'Q', grade: G, tagUid: TAG });
		repos.groups.addMembers(admin, a.id, [p.id]);
		repos.groups.addMembers(admin, b.id, [p.id]);
		ingest([scan('08:10')]);
		ingest([scan('08:20')]);
		const rows = db.select().from(attendance).all();
		const byGroup = Object.fromEntries(
			db.select().from(sessions).all().map((s) => [s.id, s.groupId])
		);
		expect(rows.map((r) => byGroup[r.sessionId]).sort()).toEqual([a.id, b.id].sort());
		expect(rows).toHaveLength(2);
	});

	it('breaks a tie between overlapping windows in favour of choir', () => {
		const cls = repos.groups.create(admin, { type: 'class', name: 'A', year: 2026 });
		const ch = repos.groups.create(admin, { type: 'choir', name: 'Z', year: 2026 });
		repos.groups.addSchedule(admin, cls.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
		repos.groups.addSchedule(admin, ch.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
		const p = repos.people.add(admin, { name: 'P', surname: 'Q', grade: G, tagUid: TAG });
		repos.groups.addMembers(admin, cls.id, [p.id]);
		repos.groups.addMembers(admin, ch.id, [p.id]);
		ingest([scan('16:30')]);
		expect(db.select().from(sessions).all().map((s) => s.groupId)).toEqual([ch.id]);
		expect(db.select().from(attendance).all()).toHaveLength(1);
	});

	it('prefers a strict match over a grace-only match and the closest start otherwise', () => {
		const early = repos.groups.create(admin, { type: 'choir', name: 'E', year: 2026 });
		const mid = repos.groups.create(admin, { type: 'class', name: 'M', year: 2026 });
		repos.groups.addSchedule(admin, early.id, { weekday: 1, startsAt: '15:00', endsAt: '16:10' });
		repos.groups.addSchedule(admin, mid.id, { weekday: 1, startsAt: '16:30', endsAt: '17:30' });
		const p = repos.people.add(admin, { name: 'P', surname: 'Q', grade: G, tagUid: TAG });
		repos.groups.addMembers(admin, early.id, [p.id]);
		repos.groups.addMembers(admin, mid.id, [p.id]);
		ingest([scan('16:05')]); // strictly in E, grace-only for M
		expect(db.select().from(sessions).get()?.groupId).toBe(early.id);
	});

	it('ignores non-members and groups from another year', () => {
		const { g } = fixture();
		repos.people.add(admin, { name: 'Out', surname: 'Sider', grade: G, tagUid: 'DDDDDDDD' });
		ingest([scan('16:05', 'DDDDDDDD')]);
		expect(counts().slice(1, 3)).toEqual([0, 0]);
		const old = repos.groups.create(admin, { type: 'choir', name: 'Old', year: 2025 });
		repos.groups.addSchedule(admin, old.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
		const p = repos.people.add(admin, { name: 'O', surname: 'P', grade: G, tagUid: 'EEEEEEEE' });
		repos.groups.addMembers(admin, old.id, [p.id]);
		ingest([scan('16:05', 'EEEEEEEE')]);
		expect(counts().slice(1, 3)).toEqual([0, 0]);
		void g;
	});
});

describe('audit', () => {
	it('keeps tag UIDs, names and scan times out of the audit log', () => {
		const { g, ben } = fixture();
		saveReg(g.id, [{ personId: ben.id, status: 'absent' }]);
		ingest([scan('16:05'), scan('16:20', 'BBBBBBBB'), scan('16:05', 'CCCCCCCC')]);
		const text = JSON.stringify(audits()).toLowerCase();
		for (const secret of [TAG, 'bbbbbbbb', 'cccccccc', 'anna', 'adams', 'brown', at('16:05').toLowerCase()]) {
			expect(text).not.toContain(secret.toLowerCase());
		}
		expect(verifyChain(db).ok).toBe(true);
	});

	it('rolls everything back when the audit row cannot be written', () => {
		fixture();
		const before = counts();
		// the scan and session inserts succeed: only the audit insert (unknown actor type) fails
		expect(() => ingest([scan('16:05')], NOW, { type: 'nobody' as AuditActor['type'], id: dev.id })).toThrow();
		expect(counts()).toEqual(before);
	});
});
