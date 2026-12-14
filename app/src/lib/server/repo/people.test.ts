import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { openTestDb } from '../test-db';
import { createRepos, NotFoundError, RepoError, TagInUseError, type Repos } from '.';
import { attendance, auditLog, devices, groups, memberships, people, scans, sessions } from '../db/schema';
import { verifyChain, type AuditActor } from '../audit';
import { GRADE_RANGE } from '../../grades';
import type { DB } from '../db';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };
const bad: AuditActor = { type: 'nobody' as AuditActor['type'], id: 'x' };
const G = GRADE_RANGE.min + 2;

let db: DB;
let repos: Repos;

beforeEach(() => {
	({ db } = openTestDb());
	repos = createRepos(db);
});

const audit = () => db.select().from(auditLog).all();
const mk = (name = 'Anna', surname = 'Smith', tagUid?: string) =>
	repos.people.add(admin, { name, surname, grade: G, tagUid });

describe('people repo', () => {
	it('every write adds one audit row and the chain stays valid', () => {
		const p = mk('Anna', 'Smith', '04A1B2C3');
		repos.people.update(admin, p.id, { name: 'Anne' });
		repos.people.assignTag(admin, p.id, '04A1B2C4');
		repos.people.clearTag(admin, p.id);
		repos.people.erase(admin, p.id);
		const rows = audit();
		expect(rows.map((r) => r.action)).toEqual([
			'person.add',
			'person.update',
			'person.tag.assign',
			'person.tag.clear',
			'person.erase'
		]);
		for (const r of rows) expect(r).toMatchObject({ entityType: 'person', entityId: p.id });
		expect(verifyChain(db).ok).toBe(true);
	});

	it('rolls back a tag move when the audit write fails', () => {
		const a = mk('A', 'One');
		const b = mk('B', 'Two', '04A1B2C3');
		expect(() => repos.people.assignTag(bad, a.id, '04A1B2C3', { move: true })).toThrow();
		expect(repos.people.get(b.id)?.tagUid).toBe('04A1B2C3');
		expect(repos.people.get(a.id)?.tagUid).toBeNull();
	});

	it('rolls back an erase when the audit write fails', () => {
		const p = mk();
		const g = db.insert(groups).values({ id: 'g', type: 'class', name: '10A', year: 2026 }).returning().get();
		db.insert(memberships).values({ groupId: g.id, personId: p.id }).run();
		db.insert(devices).values({ id: 'd', name: 'd', tokenHash: 'h' }).run();
		db.insert(scans).values({ id: 's', tagUid: 'AAAAAAAA', deviceId: 'd', at: 'x', personId: p.id }).run();
		expect(() => repos.people.erase(bad, p.id)).toThrow();
		expect(repos.people.get(p.id)).toBeDefined();
		expect(db.select().from(memberships).all()).toHaveLength(1);
		expect(db.select().from(scans).all()).toHaveLength(1);
	});

	it('keeps personal values and tag UIDs out of the audit log', () => {
		const p = repos.people.add(admin, { name: 'Zanele', surname: 'Mokoena', grade: 10, tagUid: '04:a1:b2:c3:d4:e5:f6' });
		const other = mk('Other', 'Person');
		repos.people.update(admin, p.id, { name: 'Zanelle', surname: 'Mokoenaa', grade: 11, active: false });
		repos.people.assignTag(admin, p.id, '04A1B2C3');
		repos.people.assignTag(admin, other.id, '04A1B2C3', { move: true });
		repos.people.clearTag(admin, other.id);
		repos.people.erase(admin, p.id);
		const rows = audit();
		for (const r of rows) {
			const { hash, prevHash, ...rest } = r;
			const json = JSON.stringify(rest).toLowerCase();
			for (const s of ['zanele', 'mokoena', '04a1b2c3d4e5f6', '04a1b2c3']) expect(json).not.toContain(s);
			const changes = r.changes ? JSON.parse(r.changes) : {};
			for (const k of ['grade', 'name', 'surname', 'tagUid']) expect(changes).not.toHaveProperty(k);
		}
		const add = JSON.parse(rows[0].changes!);
		expect(add.redacted).toEqual(expect.arrayContaining(['name', 'surname', 'grade', 'tagUid']));
		expect(add.active).toEqual([null, true]);
	});

	it('does not log no-op writes', () => {
		const p = mk('A', 'B', '04A1B2C3');
		const n = audit().length;
		repos.people.update(admin, p.id, { name: 'A', surname: 'B', grade: G, active: true });
		repos.people.assignTag(admin, p.id, '04:a1:b2:c3');
		const q = mk('C', 'D');
		repos.people.clearTag(admin, q.id);
		expect(audit().length).toBe(n + 1);
	});

	it('stores tags normalised and handles conflicts and moves', () => {
		const a = mk('A', 'One');
		const b = mk('B', 'Two', '04:a1:b2:c3');
		expect(b.tagUid).toBe('04A1B2C3');
		const n = audit().length;
		try {
			repos.people.assignTag(admin, a.id, '04A1B2C3');
			expect.unreachable();
		} catch (e) {
			expect(e).toBeInstanceOf(TagInUseError);
			expect((e as TagInUseError).holderId).toBe(b.id);
		}
		expect(audit().length).toBe(n);
		expect(() => mk('C', 'Three', '04A1B2C3')).toThrow(TagInUseError);

		repos.people.assignTag(admin, a.id, '04A1B2C3', { move: true });
		expect(repos.people.get(b.id)?.tagUid).toBeNull();
		expect(repos.people.get(a.id)?.tagUid).toBe('04A1B2C3');
		const last = audit().at(-1)!;
		expect(last).toMatchObject({ action: 'person.tag.move', entityId: a.id });
		expect(JSON.parse(last.changes!)).toEqual({ fromPersonId: b.id, redacted: ['tagUid'] });
	});

	it('validates names and grades', () => {
		expect(() => repos.people.add(admin, { name: ' ', surname: 'X', grade: G })).toThrow(RepoError);
		expect(() => repos.people.add(admin, { name: 'X', surname: '', grade: G })).toThrow(RepoError);
		for (const g of [GRADE_RANGE.min - 1, GRADE_RANGE.max + 1, null, NaN, 9.5]) {
			expect(() => repos.people.add(admin, { name: 'X', surname: 'Y', grade: g as number })).toThrow(RepoError);
		}
		expect(audit()).toHaveLength(0);
		const lo = repos.people.add(admin, { name: 'X', surname: 'Y', grade: GRADE_RANGE.min });
		repos.people.add(admin, { name: 'X', surname: 'Z', grade: GRADE_RANGE.max });
		expect(() => repos.people.update(admin, lo.id, { grade: GRADE_RANGE.min - 1 })).toThrow(RepoError);
		expect(repos.people.get(lo.id)?.grade).toBe(GRADE_RANGE.min);
	});

	it('throws NotFoundError for unknown ids and writes nothing', () => {
		for (const fn of [
			() => repos.people.update(admin, 'nope', { name: 'X' }),
			() => repos.people.assignTag(admin, 'nope', '04A1B2C3'),
			() => repos.people.clearTag(admin, 'nope'),
			() => repos.people.erase(admin, 'nope')
		]) {
			try {
				fn();
				expect.unreachable();
			} catch (e) {
				expect(e).toBeInstanceOf(NotFoundError);
				expect(e).toBeInstanceOf(RepoError);
			}
		}
		expect(audit()).toHaveLength(0);
	});

	it('erases a person with memberships, attendance and linked scans only', () => {
		const p = mk('P', 'One', '04A1B2C3');
		const q = mk('Q', 'Two');
		db.insert(groups).values({ id: 'g', type: 'class', name: '10A', year: 2026 }).run();
		for (const id of ['s1', 's2'])
			db.insert(sessions).values({ id, groupId: 'g', date: id === 's1' ? '2026-03-02' : '2026-03-03', startsAt: 'a', endsAt: 'b' }).run();
		db.insert(devices).values({ id: 'd', name: 'd', tokenHash: 'h' }).run();
		for (const person of [p, q]) db.insert(memberships).values({ groupId: 'g', personId: person.id }).run();
		for (const person of [p, q])
			for (const s of ['s1', 's2'])
				db.insert(attendance).values({ sessionId: s, personId: person.id, status: 'present', source: 'manual', updatedBy: 'x' }).run();
		const scan = (id: string, personId: string | null) =>
			db.insert(scans).values({ id, tagUid: '04A1B2C3', deviceId: 'd', at: 'x', personId }).run();
		scan('p1', p.id);
		scan('p2', p.id);
		scan('unlinked', null);
		scan('q1', q.id);
		const before = audit().length;

		const res = repos.people.erase(admin, p.id);
		expect(res).toEqual({ attendance: 2, memberships: 1, scans: 2 });
		expect(repos.people.get(p.id)).toBeUndefined();
		expect(db.select().from(attendance).where(eq(attendance.personId, p.id)).all()).toHaveLength(0);
		expect(db.select().from(memberships).where(eq(memberships.personId, p.id)).all()).toHaveLength(0);
		expect(db.select().from(scans).all().map((s) => s.id).sort()).toEqual(['q1', 'unlinked']);
		expect(db.select().from(attendance).where(eq(attendance.personId, q.id)).all()).toHaveLength(2);
		expect(db.select().from(memberships).where(eq(memberships.personId, q.id)).all()).toHaveLength(1);
		expect(db.select().from(people).where(eq(people.id, q.id)).all()).toHaveLength(1);

		const rows = audit();
		expect(rows).toHaveLength(before + 1);
		const last = rows.at(-1)!;
		expect(last).toMatchObject({ action: 'person.erase', entityId: p.id });
		expect(JSON.parse(last.changes!)).toEqual(res);
		expect(rows.filter((r) => r.entityId === p.id)).toHaveLength(2);
		expect(verifyChain(db).ok).toBe(true);
	});

	it('deactivates and searches', () => {
		const p = repos.people.add(admin, { name: 'Zanele', surname: 'Mokoena', grade: G });
		mk('Other', 'Person');
		repos.people.update(admin, p.id, { active: false });
		expect(repos.people.list({ active: true }).map((x) => x.id)).not.toContain(p.id);
		expect(repos.people.list({ active: false }).map((x) => x.id)).toEqual([p.id]);
		expect(repos.people.get(p.id)).toBeDefined();
		expect(repos.people.list({ q: 'moko' }).map((x) => x.id)).toEqual([p.id]);
		expect(repos.people.list({ q: 'zanele mok' }).map((x) => x.id)).toEqual([p.id]);
		expect(repos.people.list({ q: '%' })).toHaveLength(0);
	});
});
