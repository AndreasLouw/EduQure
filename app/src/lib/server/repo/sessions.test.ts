import { describe, it, expect, beforeEach } from 'vitest';
import { createRepos, NotFoundError, RepoError, type Repos } from '.';
import { auditLog, sessions } from '../db/schema';
import { verifyChain, type AuditActor } from '../audit';
import { openTestDb } from '../test-db';
import type { DB } from '../db';
import { ensureSessionTx, findSession, recentDates, scheduledWindow } from './sessions';

const admin: AuditActor = { type: 'teacher', id: 'admin@school.test' };
const device: AuditActor = { type: 'device', id: 'dev-1' };

let db: DB;
let repos: Repos;

beforeEach(() => {
	({ db } = openTestDb());
	repos = createRepos(db);
});

const audit = () => db.select().from(auditLog).all();
const ensure = (actor: AuditActor, groupId: string, date: string, times?: { startsAt: string; endsAt: string }) =>
	db.transaction((tx) => ensureSessionTx(tx, actor, groupId, date, times), { behavior: 'immediate' });

// 2026-03-02 is a Monday
function mkGroup(year = 2026) {
	const g = repos.groups.create(admin, { type: 'class', name: '10A', year });
	repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
	return g;
}

describe('scheduledWindow', () => {
	it('returns the window on the scheduled weekday and null otherwise', () => {
		const g = mkGroup();
		expect(scheduledWindow(db, g.id, '2026-03-02')).toEqual({ startsAt: '16:00', endsAt: '18:00' });
		expect(scheduledWindow(db, g.id, '2026-03-03')).toBeNull();
		expect(scheduledWindow(db, g.id, '2027-03-01')).toBeNull(); // Monday, wrong year
		expect(scheduledWindow(db, 'nope', '2026-03-02')).toBeNull();
		expect(scheduledWindow(db, g.id, '2026-02-30')).toBeNull();
	});
});

describe('ensureSessionTx', () => {
	it('is idempotent: one session, one session.create row', () => {
		const g = mkGroup();
		const base = audit().length;
		const a = ensure(admin, g.id, '2026-03-02');
		const b = ensure(admin, g.id, '2026-03-02');
		expect(a.created).toBe(true);
		expect(b.created).toBe(false);
		expect(b.session.id).toBe(a.session.id);
		expect(db.select().from(sessions).all()).toHaveLength(1);
		expect(audit().slice(base).map((r) => r.action)).toEqual(['session.create']);
		expect(verifyChain(db).ok).toBe(true);
	});

	it('never commits on its own', () => {
		const g = mkGroup();
		const base = audit().length;
		expect(() =>
			db.transaction(
				(tx) => {
					ensureSessionTx(tx, admin, g.id, '2026-03-02');
					throw new Error('boom');
				},
				{ behavior: 'immediate' }
			)
		).toThrow('boom');
		expect(db.select().from(sessions).all()).toHaveLength(0);
		expect(audit()).toHaveLength(base);
	});

	it('works for a device actor and records the origin', () => {
		const g = mkGroup();
		const base = audit().length;
		ensure(device, g.id, '2026-03-02');
		const row = audit()[base];
		expect(row.actorType).toBe('device');
		expect(row.actorId).toBe('dev-1');
		expect(JSON.parse(row.changes!)).toEqual({
			date: [null, '2026-03-02'],
			startsAt: [null, '16:00'],
			endsAt: [null, '18:00'],
			origin: [null, 'schedule']
		});
	});

	it('handles ad-hoc sessions', () => {
		const g = mkGroup();
		const base = audit().length;
		expect(() => ensure(admin, g.id, '2026-03-03')).toThrow(RepoError);
		expect(db.select().from(sessions).all()).toHaveLength(0);
		expect(audit()).toHaveLength(base);

		const { session } = ensure(admin, g.id, '2026-03-03', { startsAt: '09:00', endsAt: '10:30' });
		expect([session.startsAt, session.endsAt]).toEqual(['09:00', '10:30']);
		expect(JSON.parse(audit()[base].changes!).origin).toEqual([null, 'adhoc']);

		for (const times of [
			{ startsAt: '9:00', endsAt: '10:00' },
			{ startsAt: '10:00', endsAt: '10:00' },
			{ startsAt: '11:00', endsAt: '10:00' }
		]) {
			expect(() => ensure(admin, g.id, '2026-03-04', times)).toThrow(RepoError);
		}
		expect(db.select().from(sessions).all()).toHaveLength(1);
	});

	it('lets an existing session win over times', () => {
		const g = mkGroup();
		ensure(admin, g.id, '2026-03-02');
		const { session, created } = ensure(admin, g.id, '2026-03-02', { startsAt: '07:00', endsAt: '08:00' });
		expect(created).toBe(false);
		expect([session.startsAt, session.endsAt]).toEqual(['16:00', '18:00']);
	});

	it('does not rewrite history when the schedule changes', () => {
		const g = mkGroup();
		ensure(admin, g.id, '2026-03-02');
		const s = repos.groups.schedulesFor(g.id)[0];
		repos.groups.removeSchedule(admin, g.id, s.id);
		repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '14:00', endsAt: '15:00' });
		const found = findSession(db, g.id, '2026-03-02')!;
		expect([found.startsAt, found.endsAt]).toEqual(['16:00', '18:00']);
		expect(scheduledWindow(db, g.id, '2026-03-09')).toEqual({ startsAt: '14:00', endsAt: '15:00' });
	});

	it('rejects an unknown group and a date outside the group year', () => {
		const g = mkGroup();
		expect(() => ensure(admin, 'nope', '2026-03-02')).toThrow(NotFoundError);
		expect(() => ensure(admin, g.id, '2027-03-01')).toThrow(RepoError);
		expect(() => ensure(admin, g.id, 'garbage')).toThrow(RepoError);
		expect(db.select().from(sessions).all()).toHaveLength(0);
	});
});

describe('recentDates', () => {
	it('lists scheduled weekdays and earlier ad-hoc dates, newest first, no future or other years', () => {
		const g = mkGroup();
		ensure(admin, g.id, '2026-03-02');
		ensure(admin, g.id, '2026-01-14', { startsAt: '09:00', endsAt: '10:00' }); // before the 28-day window
		ensure(admin, g.id, '2026-03-25', { startsAt: '09:00', endsAt: '10:00' }); // after upTo
		const dates = recentDates(db, g.id, '2026-03-16');
		expect(dates).toEqual(['2026-03-16', '2026-03-09', '2026-03-02', '2026-02-23', '2026-02-16', '2026-01-14']);
		expect(new Set(dates).size).toBe(dates.length);
		expect(dates).not.toContain('2026-03-25');
	});

	it('drops dates from other years', () => {
		const g = mkGroup();
		expect(recentDates(db, g.id, '2027-01-04')).toEqual(['2026-12-28', '2026-12-21', '2026-12-14', '2026-12-07']);
		expect(recentDates(db, g.id, '2026-01-05')).toEqual(['2026-01-05']);
	});
});
