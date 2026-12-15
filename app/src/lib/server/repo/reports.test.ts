import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRepos, NotFoundError, type Repos } from '.';
import { auditLog } from '../db/schema';
import { verifyChain, type AuditActor } from '../audit';
import { openTestDb } from '../test-db';
import type { DB } from '../db';
import { GRADE_RANGE } from '../../grades';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };
const tActor: AuditActor = { type: 'teacher', id: 't@school.test' };
const A = { email: 'admin@school.test', role: 'admin' as const };
const T = { email: 't@school.test', role: 'teacher' as const };
const OTHER = { email: 'other@school.test', role: 'teacher' as const };
const TODAY = '2026-12-01';
const MONDAYS = ['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23', '2026-03-30'];
const G = GRADE_RANGE.min + 2;

let db: DB;
let sqlite: ReturnType<typeof openTestDb>['sqlite'];
let repos: Repos;

beforeEach(() => {
	nameN = 0;
	({ db, sqlite } = openTestDb());
	repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
	repos.teachers.add(admin, { email: 'other@school.test', role: 'teacher' });
});

const audits = () => db.select().from(auditLog).all();

let nameN = 0;
function group(names: [string, string][], type: 'class' | 'choir' = 'choir', name = nameN++ ? `Report Choir ${nameN}` : 'Report Choir') {
	const g = repos.groups.create(admin, { type, name, year: 2026 });
	repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
	repos.groups.assignTeacher(admin, g.id, 't@school.test');
	const people = names.map(([name, surname]) => {
		const p = repos.people.add(admin, { name, surname, grade: G });
		repos.groups.addMembers(admin, g.id, [p.id]);
		return p;
	});
	return { g, people };
}

const save = (groupId: string, date: string, entries: [string, string][]) =>
	repos.register.save(
		A,
		admin,
		{ groupId, date, entries: entries.map(([personId, status]) => ({ personId, status, homeworkDone: null })) },
		{ today: TODAY }
	);

const yearly = (groupId: string, viewer: { email: string; role: 'admin' | 'teacher' } = T) => repos.reports.yearly(viewer, groupId);
const rowOf = (r: ReturnType<typeof yearly>, personId: string) => r.rows.find((x) => x.personId === personId)!;

describe('yearly counting', () => {
	it('shows absent and unmarked as absent, excused as excused, and leaves excused out of the percentage', () => {
		const { g, people: [a, b, c] } = group([['Anna', 'Adams'], ['Ben', 'Brown'], ['Cleo', 'Clark']]);
		save(g.id, MONDAYS[0], [[a.id, 'present'], [b.id, 'excused'], [c.id, 'absent']]);
		save(g.id, MONDAYS[1], [[a.id, 'present'], [b.id, 'present']]);
		save(g.id, MONDAYS[2], [[a.id, 'excused'], [b.id, 'absent'], [c.id, 'present']]);
		const r = yearly(g.id);
		expect(r.dates).toEqual(MONDAYS.slice(0, 3));
		expect(rowOf(r, a.id)).toMatchObject({ marks: ['present', 'present', 'excused'], present: 2, pct: '100.0%' });
		expect(rowOf(r, b.id)).toMatchObject({ marks: ['excused', 'present', 'absent'], present: 1, pct: '50.0%' });
		expect(rowOf(r, c.id)).toMatchObject({ marks: ['absent', 'absent', 'present'], present: 1, pct: '33.3%' });
	});

	it('gives N/A when every session is excused', () => {
		const { g, people: [a] } = group([['Anna', 'Adams']]);
		save(g.id, MONDAYS[0], [[a.id, 'excused']]);
		save(g.id, MONDAYS[1], [[a.id, 'excused']]);
		expect(rowOf(yearly(g.id), a.id)).toMatchObject({ present: 0, excused: 2, pct: 'N/A' });
	});

	it('keeps a session with no attendance rows as a column', () => {
		const { g, people: [a, b] } = group([['Anna', 'Adams'], ['Ben', 'Brown']]);
		save(g.id, MONDAYS[0], [[a.id, 'present'], [b.id, 'present']]);
		save(g.id, MONDAYS[1], [[a.id, 'present']]);
		repos.people.erase(admin, a.id);
		const r = yearly(g.id);
		expect(r.dates).toHaveLength(2);
		expect(r.rows).toHaveLength(1);
		expect(r.rows[0]).toMatchObject({ marks: ['present', 'absent'], pct: '50.0%' });
	});

	it('ignores scheduled dates that were never held', () => {
		const { g, people: [a] } = group([['Anna', 'Adams']]);
		save(g.id, MONDAYS[0], [[a.id, 'present']]);
		const r = yearly(g.id);
		expect(r.dates).toEqual([MONDAYS[0]]);
		expect(r.rows[0].pct).toBe('100.0%');
	});

	it('counts tag rows and upgraded rows as present', () => {
		const g = repos.groups.create(admin, { type: 'choir', name: 'Tags', year: 2026 });
		repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
		repos.groups.assignTeacher(admin, g.id, 't@school.test');
		const a = repos.people.add(admin, { name: 'Anna', surname: 'Adams', grade: G, tagUid: 'AAAAAAAA' });
		const b = repos.people.add(admin, { name: 'Ben', surname: 'Brown', grade: G, tagUid: 'BBBBBBBB' });
		repos.groups.addMembers(admin, g.id, [a.id, b.id]);
		const { device } = repos.devices.create(admin, { name: 'Reader' });
		const dev: AuditActor = { type: 'device', id: device.id };
		const day = MONDAYS[0];
		const at = new Date(Date.parse(`${day}T14:05:00Z`)).toISOString(); // 16:05 SAST
		save(g.id, day, [[b.id, 'absent']]); // Ben was marked absent, then scans in late
		repos.scans.ingest(
			dev,
			[
				{ id: '00000000-0000-4000-8000-000000000001', tagUid: 'AAAAAAAA', at },
				{ id: '00000000-0000-4000-8000-000000000002', tagUid: 'BBBBBBBB', at }
			] as never,
			{ now: new Date(`${day}T20:00:00Z`) }
		);
		const r = yearly(g.id);
		expect(rowOf(r, a.id).marks).toEqual(['present']);
		expect(rowOf(r, b.id).marks).toEqual(['present']);
	});

	it('sorts dates ascending, drops former members, keeps inactive members and sorts rows by surname', () => {
		const { g, people: [zed, amy, gone, idle] } = group([['Zed', 'Adams'], ['Amy', 'Adams'], ['Gone', 'Brown'], ['Idle', 'Clark']]);
		save(g.id, MONDAYS[1], [[zed.id, 'present']]);
		save(g.id, MONDAYS[0], [[zed.id, 'present']]);
		repos.groups.removeMember(admin, g.id, gone.id);
		repos.people.update(admin, idle.id, { active: false });
		const r = yearly(g.id);
		expect(r.dates).toEqual([MONDAYS[0], MONDAYS[1]]);
		expect(r.rows.map((x) => x.personId)).toEqual([amy.id, zed.id, idle.id]);
		expect(rowOf(r, idle.id).active).toBe(false);
	});
});

describe('v1 parity CSV', () => {
	it('matches the v1 layout exactly', () => {
		const { g, people: [lerato, pieter, naledi] } = group([['Lerato', 'Mokoena'], ['Pieter', 'Smit'], ['Naledi', 'Sithole']]);
		save(g.id, MONDAYS[0], [[lerato.id, 'present'], [pieter.id, 'excused'], [naledi.id, 'absent']]);
		save(g.id, MONDAYS[1], [[lerato.id, 'present'], [pieter.id, 'present']]);
		save(g.id, MONDAYS[2], [[lerato.id, 'excused'], [pieter.id, 'absent'], [naledi.id, 'present']]);
		const { filename, body } = repos.reports.yearlyCsv(T, tActor, g.id);
		expect(filename).toBe('attendance-2026-report-choir.csv');
		expect(body.startsWith('﻿')).toBe(true);
		expect(body.slice(1).split('\r\n')).toEqual([
			`Name,${MONDAYS.slice(0, 3).join(',')},Total,%`,
			'Lerato Mokoena,✅,✅,📝,2,100.0%',
			'Naledi Sithole,❌,❌,✅,1,33.3%',
			'Pieter Smit,📝,✅,❌,1,50.0%'
		]);
	});
});

describe('fixed query count', () => {
	function build(sessionsN: number, membersN: number) {
		const { g, people } = group(Array.from({ length: membersN }, (_, i) => [`N${i}`, `S${i}`] as [string, string]));
		for (let i = 0; i < sessionsN; i++) {
			const d = new Date(Date.parse(MONDAYS[0] + 'T00:00:00Z') + i * 7 * 86_400_000).toISOString().slice(0, 10);
			save(g.id, d, people.map((p) => [p.id, 'present'] as [string, string]));
		}
		return g.id;
	}
	const prepared = (fn: () => unknown) => {
		const spy = vi.spyOn(sqlite, 'prepare');
		spy.mockClear();
		fn();
		const n = spy.mock.calls.length;
		spy.mockRestore();
		return n;
	};

	it.each([
		['teacher', T],
		['admin', A]
	])('does not grow with sessions or members (%s)', (_n, viewer) => {
		const small = build(2, 2);
		const a1 = prepared(() => repos.reports.yearly(viewer, small));
		const a2 = prepared(() => repos.reports.yearlyCsv(viewer, viewer.role === 'admin' ? admin : tActor, small));
		const big = build(15, 10);
		const b1 = prepared(() => repos.reports.yearly(viewer, big));
		const b2 = prepared(() => repos.reports.yearlyCsv(viewer, viewer.role === 'admin' ? admin : tActor, big));
		expect(b1).toBe(a1);
		expect(b2).toBe(a2);
		expect(a1).toBeLessThanOrEqual(6);
		expect(a2).toBeLessThanOrEqual(8);
	});
});

describe('access', () => {
	it('refuses an unassigned teacher with NotFoundError and writes nothing', () => {
		const { g } = group([['Anna', 'Adams']]);
		const before = audits().length;
		expect(() => repos.reports.yearly(OTHER, g.id)).toThrow(NotFoundError);
		expect(() => repos.reports.yearlyCsv(OTHER, { type: 'teacher', id: OTHER.email }, g.id)).toThrow(NotFoundError);
		expect(audits().length).toBe(before);
	});

	it('gives NotFoundError for an unknown group, even for an admin', () => {
		expect(() => repos.reports.yearly(A, 'nope')).toThrow(NotFoundError);
		expect(() => repos.reports.yearlyCsv(A, admin, 'nope')).toThrow(NotFoundError);
	});

	it('lets the assigned teacher and an admin in', () => {
		const { g } = group([['Anna', 'Adams']]);
		expect(yearly(g.id, T).group.id).toBe(g.id);
		expect(yearly(g.id, A).group.id).toBe(g.id);
	});
});

describe('audit', () => {
	it('records one export.csv row with IDs and counts only, and none for the page', () => {
		const { g, people: [a, b] } = group([['Anna', 'Adams'], ['Ben', 'Brown']]);
		save(g.id, MONDAYS[0], [[a.id, 'present'], [b.id, 'absent']]);
		const before = audits().length;
		yearly(g.id);
		expect(audits().length).toBe(before);
		const { filename } = repos.reports.yearlyCsv(T, tActor, g.id);
		const added = audits().slice(before);
		expect(added).toHaveLength(1);
		expect(added[0]).toMatchObject({ action: 'export.csv', entityType: 'group', entityId: g.id, groupId: g.id, actorId: tActor.id });
		expect(JSON.parse(added[0].changes!)).toEqual({ report: 'yearly', rows: 2, sessions: 1, year: 2026 });
		const text = JSON.stringify(added);
		for (const s of ['Anna', 'Adams', 'Ben', 'Brown', filename]) expect(text).not.toContain(s);
		expect(verifyChain(db).ok).toBe(true);
	});
});
