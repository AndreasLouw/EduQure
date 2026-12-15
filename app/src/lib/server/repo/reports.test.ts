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

const saveHw = (groupId: string, date: string, entries: [string, string, boolean | null][], homeworkChecked: boolean) =>
	repos.register.save(
		A,
		admin,
		{
			groupId,
			date,
			entries: entries.map(([personId, status, homeworkDone]) => ({ personId, status, homeworkDone })),
			homeworkChecked
		},
		{ today: TODAY }
	);
const hw = (groupId: string, viewer: { email: string; role: 'admin' | 'teacher' } = T) => repos.reports.homework(viewer, groupId);
const hwRow = (r: ReturnType<typeof hw>, personId: string) => r.rows.find((x) => x.personId === personId)!;
const tActorOf = (v: { role: 'admin' | 'teacher' }) => (v.role === 'admin' ? admin : tActor);

describe('homework', () => {
	it('counts only checked sessions and never treats null as not done', () => {
		const { g, people: [a, b, c, d] } = group(
			[['Anna', 'Adams'], ['Ben', 'Brown'], ['Cleo', 'Clark'], ['Dan', 'Dunn']],
			'class'
		);
		saveHw(g.id, MONDAYS[0], [[a.id, 'present', true], [b.id, 'present', false], [c.id, 'absent', null], [d.id, 'excused', null]], true);
		saveHw(g.id, MONDAYS[1], [[a.id, 'present', null], [b.id, 'present', null]], false);
		saveHw(g.id, MONDAYS[2], [[a.id, 'present', null]], false);
		const r = hw(g.id);
		expect(r.sessions).toBe(3);
		expect(r.checkedSessions).toBe(1);
		expect(hwRow(r, a.id)).toMatchObject({ done: 1, checked: 1, pct: '100.0%' });
		expect(hwRow(r, b.id)).toMatchObject({ done: 0, checked: 1, pct: '0.0%' });
		expect(hwRow(r, c.id)).toMatchObject({ done: 0, checked: 0, pct: 'N/A' });
		expect(hwRow(r, d.id)).toMatchObject({ done: 0, checked: 0, pct: 'N/A' });
	});

	it('has current members as rows, active or not, and counts checked sessions', () => {
		const { g, people: [a, gone, idle] } = group([['Anna', 'Adams'], ['Gone', 'Brown'], ['Idle', 'Clark']], 'class');
		saveHw(g.id, MONDAYS[0], [[a.id, 'present', true], [gone.id, 'present', true]], true);
		saveHw(g.id, MONDAYS[1], [[a.id, 'present', false]], true);
		saveHw(g.id, MONDAYS[2], [[a.id, 'present', null]], false);
		repos.groups.removeMember(admin, g.id, gone.id);
		repos.people.update(admin, idle.id, { active: false });
		const r = hw(g.id);
		expect(r.rows.map((x) => x.personId)).toEqual([a.id, idle.id]);
		expect(hwRow(r, idle.id).active).toBe(false);
		expect(r).toMatchObject({ sessions: 3, checkedSessions: 2 });
		expect(hwRow(r, a.id)).toMatchObject({ done: 1, checked: 2, pct: '50.0%' });
	});

	it('refuses a choir and an unassigned teacher without writing', () => {
		const choir = group([['Anna', 'Adams']]);
		const cls = group([['Ben', 'Brown']], 'class');
		const before = audits().length;
		expect(() => hw(choir.g.id)).toThrow(NotFoundError);
		expect(() => repos.reports.homeworkCsv(T, tActor, choir.g.id)).toThrow(NotFoundError);
		expect(() => hw(cls.g.id, OTHER)).toThrow(NotFoundError);
		expect(() => repos.reports.homeworkCsv(OTHER, { type: 'teacher', id: OTHER.email }, cls.g.id)).toThrow(NotFoundError);
		expect(audits().length).toBe(before);
	});

	it('writes the CSV and audits it with IDs and counts only', () => {
		const { g, people: [l, p] } = group([['Lerato', 'Mokoena'], ['Pieter', 'Smit']], 'class');
		saveHw(g.id, MONDAYS[0], [[l.id, 'present', true], [p.id, 'present', false]], true);
		saveHw(g.id, MONDAYS[1], [[l.id, 'present', true], [p.id, 'absent', null]], true);
		saveHw(g.id, MONDAYS[2], [[l.id, 'present', null]], false);
		const before = audits().length;
		const { filename, body } = repos.reports.homeworkCsv(T, tActor, g.id);
		expect(filename).toBe('homework-2026-report-choir.csv');
		expect(body.startsWith('﻿')).toBe(true);
		expect(body.slice(1).split('\r\n')).toEqual(['Name,Done,Checked,%', 'Lerato Mokoena,2,2,100.0%', 'Pieter Smit,0,1,0.0%']);
		const added = audits().slice(before);
		expect(added).toHaveLength(1);
		expect(added[0]).toMatchObject({ action: 'export.csv', entityType: 'group', entityId: g.id, groupId: g.id });
		expect(JSON.parse(added[0].changes!)).toEqual({ report: 'homework', rows: 2, sessions: 3, year: 2026 });
		const text = JSON.stringify(added);
		for (const x of ['Lerato', 'Mokoena', 'Pieter', 'Smit', filename]) expect(text).not.toContain(x);
		hw(g.id);
		expect(audits().length).toBe(before + 1);
	});
});

describe('learner history', () => {
	function world() {
		const a = group([['Lerato', 'Mokoena']], 'choir', 'Alpha Choir');
		const learner = a.people[0];
		const b = repos.groups.create(admin, { type: 'class', name: 'Beta Class', year: 2026 });
		repos.groups.addSchedule(admin, b.id, { weekday: 1, startsAt: '07:30', endsAt: '08:15' });
		repos.groups.assignTeacher(admin, b.id, 't@school.test');
		repos.groups.addMembers(admin, b.id, [learner.id]);
		return { A: a.g, B: b, learner };
	}
	const hist = (personId: string, year: number | null = null, viewer: { email: string; role: 'admin' | 'teacher' } = T) =>
		repos.reports.learnerHistory(viewer, tActorOf(viewer), personId, year);

	it('lists rows by date then group, with unmarked sessions in current groups as absent', () => {
		const { A: ga, B: gb, learner } = world();
		save(ga.id, MONDAYS[0], [[learner.id, 'present']]);
		saveHw(gb.id, MONDAYS[0], [[learner.id, 'present', true]], true);
		saveHw(gb.id, MONDAYS[1], [[learner.id, 'present', null]], false);
		const buddy = repos.people.add(admin, { name: 'Buddy', surname: 'Bee', grade: G });
		repos.groups.addMembers(admin, ga.id, [buddy.id]);
		save(ga.id, MONDAYS[1], [[buddy.id, 'present']]);
		const h = hist(learner.id);
		expect(h.rows.map((r) => [r.date, r.groupName, r.status, r.mark])).toEqual([
			[MONDAYS[0], 'Alpha Choir', 'present', 'present'],
			[MONDAYS[0], 'Beta Class', 'present', 'present'],
			[MONDAYS[1], 'Alpha Choir', null, 'absent'],
			[MONDAYS[1], 'Beta Class', 'present', 'present']
		]);
		const csv = repos.reports.learnerHistoryCsv(T, tActor, learner.id, null);
		expect(csv.body.slice(1).split('\r\n')).toEqual([
			'Date,Group,Status,Time in,Homework',
			`${MONDAYS[0]},Alpha Choir,Present,,`,
			`${MONDAYS[0]},Beta Class,Present,,Done`,
			`${MONDAYS[1]},Alpha Choir,Absent (not marked),,`,
			`${MONDAYS[1]},Beta Class,Present,,Not checked`
		]);
		expect(csv.filename).toBe('learner-history-2026.csv');
	});

	it('shows tag time in SAST', () => {
		const g = repos.groups.create(admin, { type: 'choir', name: 'Tags', year: 2026 });
		repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
		repos.groups.assignTeacher(admin, g.id, 't@school.test');
		const a = repos.people.add(admin, { name: 'Anna', surname: 'Adams', grade: G, tagUid: 'AAAAAAAA' });
		repos.groups.addMembers(admin, g.id, [a.id]);
		const { device } = repos.devices.create(admin, { name: 'Reader' });
		const at = new Date(Date.parse(`${MONDAYS[0]}T14:05:00Z`)).toISOString();
		repos.scans.ingest(
			{ type: 'device', id: device.id },
			[{ id: '00000000-0000-4000-8000-000000000001', tagUid: 'AAAAAAAA', at }] as never,
			{ now: new Date(`${MONDAYS[0]}T20:00:00Z`) }
		);
		expect(hist(a.id).rows[0]).toMatchObject({ status: 'present', timeIn: '16:05' });
		const csv = repos.reports.learnerHistoryCsv(T, tActor, a.id, null);
		expect(csv.body).toContain(`${MONDAYS[0]},Tags,Present,16:05,`);
	});

	it('keeps former groups, showing only sessions with a row, and still lets the teacher in', () => {
		const { A: ga, B: gb, learner } = world();
		saveHw(gb.id, MONDAYS[0], [[learner.id, 'present', true]], true);
		saveHw(gb.id, MONDAYS[1], [], false);
		save(ga.id, MONDAYS[0], [[learner.id, 'present']]);
		repos.groups.removeMember(admin, gb.id, learner.id);
		const h = hist(learner.id);
		const card = h.groups.find((x) => x.id === gb.id)!;
		expect(card).toMatchObject({ member: false, present: 1, homework: { done: 1, checked: 1 } });
		expect(h.rows.filter((r) => r.groupId === gb.id).map((r) => r.date)).toEqual([MONDAYS[0]]);
	});

	it('agrees with the yearly report for a current member', () => {
		const { A: ga, learner } = world();
		const other = repos.people.add(admin, { name: 'Zed', surname: 'Zulu', grade: G });
		repos.groups.addMembers(admin, ga.id, [other.id]);
		save(ga.id, MONDAYS[0], [[learner.id, 'present'], [other.id, 'present']]);
		save(ga.id, MONDAYS[1], [[other.id, 'present']]);
		save(ga.id, MONDAYS[2], [[learner.id, 'excused']]);
		const card = hist(learner.id).groups.find((x) => x.id === ga.id)!;
		const y = rowOf(yearly(ga.id), learner.id);
		expect({ present: card.present, excused: card.excused, absent: card.absent, pct: card.pct }).toEqual({
			present: y.present,
			excused: y.excused,
			absent: y.absent,
			pct: y.pct
		});
	});

	it('limits a teacher to their own groups and hides learners outside them', () => {
		const { learner } = world();
		const og = repos.groups.create(admin, { type: 'choir', name: 'Other Choir', year: 2025 });
		repos.groups.assignTeacher(admin, og.id, 'other@school.test');
		repos.groups.addMembers(admin, og.id, [learner.id]);
		const solo = repos.people.add(admin, { name: 'Solo', surname: 'Only', grade: G });
		repos.groups.addMembers(admin, og.id, [solo.id]);
		const before = audits().length;
		const h = hist(learner.id);
		expect(h.groups.map((x) => x.name)).toEqual(['Alpha Choir', 'Beta Class']);
		expect(h.years).toEqual([2026]);
		expect(() => hist(solo.id)).toThrow(NotFoundError);
		expect(() => repos.reports.learnerHistoryCsv(T, tActor, solo.id, null)).toThrow(NotFoundError);
		expect(() => hist('nope', null, A)).toThrow(NotFoundError);
		expect(audits().length).toBe(before + 1);
		expect(hist(solo.id, null, A).groups.map((x) => x.name)).toEqual(['Other Choir']);
	});

	it('gives an admin an empty history for a learner with no groups, and audits it', () => {
		const p = repos.people.add(admin, { name: 'Free', surname: 'Agent', grade: G });
		const before = audits().length;
		const h = hist(p.id, null, A);
		expect(h).toMatchObject({ groups: [], rows: [], years: [] });
		expect(audits().length).toBe(before + 1);
	});

	it('picks the newest year with data unless a year is asked for', () => {
		const { learner } = world();
		const old = repos.groups.create(admin, { type: 'choir', name: 'Old Choir', year: 2025 });
		repos.groups.assignTeacher(admin, old.id, 't@school.test');
		repos.groups.addMembers(admin, old.id, [learner.id]);
		repos.groups.addSchedule(admin, old.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
		repos.register.save(A, admin, { groupId: old.id, date: '2025-03-03', entries: [{ personId: learner.id, status: 'present', homeworkDone: null }] }, { today: TODAY });
		expect(hist(learner.id).year).toBe(2026);
		expect(hist(learner.id, 2025).rows.map((r) => r.groupName)).toEqual(['Old Choir']);
		const none = hist(learner.id, 2024);
		expect(none).toMatchObject({ rows: [], years: [2026, 2025], year: 2024 });
	});

	it('records one view row with IDs and counts only, and a CSV writes no view row', () => {
		const { A: ga, learner } = world();
		save(ga.id, MONDAYS[0], [[learner.id, 'present']]);
		const before = audits().length;
		const h = hist(learner.id);
		let added = audits().slice(before);
		expect(added).toHaveLength(1);
		expect(added[0]).toMatchObject({ action: 'learner.history.view', entityType: 'person', entityId: learner.id, groupId: null, actorId: tActor.id });
		expect(JSON.parse(added[0].changes!)).toEqual({ year: 2026, groups: 2, sessions: h.rows.length });
		const mid = audits().length;
		const { filename } = repos.reports.learnerHistoryCsv(T, tActor, learner.id, null);
		added = audits().slice(mid);
		expect(added).toHaveLength(1);
		expect(added[0]).toMatchObject({ action: 'export.csv', entityType: 'person', entityId: learner.id });
		expect(JSON.parse(added[0].changes!)).toEqual({ report: 'learner_history', rows: h.rows.length, sessions: h.rows.length, year: 2026 });
		const text = JSON.stringify(audits().slice(before));
		for (const x of ['Lerato', 'Mokoena', 'Alpha', 'Beta', filename]) expect(text).not.toContain(x);
		expect(verifyChain(db).ok).toBe(true);
	});
});

describe('fixed query count for homework and history', () => {
	const prepared = (fn: () => unknown) => {
		const spy = vi.spyOn(sqlite, 'prepare');
		spy.mockClear();
		fn();
		const n = spy.mock.calls.length;
		spy.mockRestore();
		return n;
	};
	function classWorld(sessionsN: number, membersN: number) {
		const { g, people } = group(Array.from({ length: membersN }, (_, i) => [`N${i}`, `S${i}`] as [string, string]), 'class');
		for (let i = 0; i < sessionsN; i++) {
			const d = new Date(Date.parse(MONDAYS[0] + 'T00:00:00Z') + i * 7 * 86_400_000).toISOString().slice(0, 10);
			saveHw(g.id, d, people.map((p) => [p.id, 'present', true] as [string, string, boolean]), true);
		}
		return g.id;
	}
	function personWorld(groupsN: number, sessionsN: number) {
		const p = repos.people.add(admin, { name: 'Multi', surname: `P${groupsN}`, grade: G });
		for (let k = 0; k < groupsN; k++) {
			const g = repos.groups.create(admin, { type: k % 2 ? 'class' : 'choir', name: `W${groupsN}-${k}`, year: 2026 });
			repos.groups.assignTeacher(admin, g.id, 't@school.test');
			repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
			repos.groups.addMembers(admin, g.id, [p.id]);
			for (let i = 0; i < sessionsN; i++) {
				const d = new Date(Date.parse(MONDAYS[0] + 'T00:00:00Z') + i * 7 * 86_400_000).toISOString().slice(0, 10);
				repos.register.save(A, admin, { groupId: g.id, date: d, entries: [{ personId: p.id, status: 'present', homeworkDone: null }] }, { today: TODAY });
			}
		}
		return p.id;
	}

	it.each([
		['teacher', T],
		['admin', A]
	])('does not grow with sessions, members or groups (%s)', (_n, viewer) => {
		const actor = tActorOf(viewer);
		const s = classWorld(2, 2);
		const a1 = prepared(() => repos.reports.homework(viewer, s));
		const a2 = prepared(() => repos.reports.homeworkCsv(viewer, actor, s));
		const b = classWorld(15, 10);
		expect(prepared(() => repos.reports.homework(viewer, b))).toBe(a1);
		expect(prepared(() => repos.reports.homeworkCsv(viewer, actor, b))).toBe(a2);
		expect(a1).toBeLessThanOrEqual(6);
		expect(a2).toBeLessThanOrEqual(8);

		const small = personWorld(1, 2);
		const c1 = prepared(() => repos.reports.learnerHistory(viewer, actor, small, 2026));
		const c2 = prepared(() => repos.reports.learnerHistoryCsv(viewer, actor, small, 2026));
		const big = personWorld(3, 15);
		expect(prepared(() => repos.reports.learnerHistory(viewer, actor, big, 2026))).toBe(c1);
		expect(prepared(() => repos.reports.learnerHistoryCsv(viewer, actor, big, 2026))).toBe(c2);
		expect(c1).toBeLessThanOrEqual(5);
		expect(c2).toBeLessThanOrEqual(7);
	});
});
