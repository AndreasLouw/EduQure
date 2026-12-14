import { randomUUID } from 'node:crypto';
import { and, desc, eq, lte } from 'drizzle-orm';
import { groups, schedules, sessions } from '../db/schema';
import { appendAudit, diffChanges, type AuditActor, type Executor, type Tx } from '../audit';
import { addDays, isoWeekday, isValidDate, isValidHHMM } from '../time';
import { NotFoundError, RepoError } from './errors';

/**
 * Sessions are created on demand: a row exists only once something is written
 * for that group and date (a saved register, or a tag scan). Loading a page
 * never writes. These are plain module functions, not repo methods, so the
 * scan repo (#13) can call them inside its own transaction.
 */

export type Session = typeof sessions.$inferSelect;
/** "HH:MM" SAST */
export type SessionWindow = { startsAt: string; endsAt: string };

/**
 * The schedule row for isoWeekday(date). null if there is none, the group
 * doesn't exist, the date is invalid, or date's year != groups.year.
 */
export function scheduledWindow(ex: Executor, groupId: string, date: string): SessionWindow | null {
	if (!isValidDate(date)) return null;
	const row = ex
		.select({ startsAt: schedules.startsAt, endsAt: schedules.endsAt })
		.from(schedules)
		.innerJoin(groups, eq(groups.id, schedules.groupId))
		.where(
			and(
				eq(schedules.groupId, groupId),
				eq(schedules.weekday, isoWeekday(date)),
				eq(groups.year, Number(date.slice(0, 4)))
			)
		)
		.get();
	return row ?? null;
}

export function findSession(ex: Executor, groupId: string, date: string): Session | undefined {
	return ex
		.select()
		.from(sessions)
		.where(and(eq(sessions.groupId, groupId), eq(sessions.date, date)))
		.get();
}

/**
 * Return the session for (group, date), creating it if needed.
 *
 * - Never opens or commits a transaction: it runs inside the caller's `tx`.
 * - Appends its own `session.create` audit row to that transaction, and only
 *   when it actually inserts.
 * - Throws RepoError / NotFoundError only BEFORE writing anything, so a caller
 *   may catch the error and skip one item.
 * - An existing session wins: `times` is then ignored. Without a schedule,
 *   `times` creates an ad-hoc session. Devices never pass `times`.
 */
export function ensureSessionTx(
	tx: Tx,
	actor: AuditActor,
	groupId: string,
	date: string,
	times?: SessionWindow
): { session: Session; created: boolean } {
	if (!isValidDate(date)) throw new RepoError('Choose a valid date.');
	const group = tx.select().from(groups).where(eq(groups.id, groupId)).get();
	if (!group) throw new NotFoundError('Group not found.');
	if (Number(date.slice(0, 4)) !== group.year) {
		throw new RepoError(`That date is outside this group's year (${group.year}).`);
	}

	const existing = findSession(tx, groupId, date);
	if (existing) return { session: existing, created: false };

	let window = scheduledWindow(tx, groupId, date);
	let origin: 'schedule' | 'adhoc' = 'schedule';
	if (!window) {
		if (!times) {
			throw new RepoError(
				'No session is scheduled on that day. Enter a start and end time for an extra session.'
			);
		}
		if (!isValidHHMM(times.startsAt) || !isValidHHMM(times.endsAt)) {
			throw new RepoError('Times must be HH:MM.');
		}
		if (times.endsAt <= times.startsAt) throw new RepoError('The end time must be after the start time.');
		window = { startsAt: times.startsAt, endsAt: times.endsAt };
		origin = 'adhoc';
	}

	const id = randomUUID();
	const inserted = tx
		.insert(sessions)
		.values({ id, groupId, date, startsAt: window.startsAt, endsAt: window.endsAt })
		.onConflictDoNothing({ target: [sessions.groupId, sessions.date] })
		.returning()
		.get();
	if (!inserted) {
		return { session: findSession(tx, groupId, date)!, created: false };
	}

	appendAudit(tx, actor, {
		action: 'session.create',
		entityType: 'session',
		entityId: id,
		groupId,
		changes: diffChanges(null, { date, startsAt: window.startsAt, endsAt: window.endsAt, origin })
	});
	return { session: inserted, created: true };
}

/**
 * Dates for the register date picker, newest first, no duplicates: scheduled
 * weekdays in the `days` before `upTo`, plus the group's existing session
 * dates on or before `upTo` (at most 20). Only dates in the group's year.
 * Read only. The caller passes upTo = min(today, `${year}-12-31`).
 */
export function recentDates(ex: Executor, groupId: string, upTo: string, days = 28): string[] {
	const group = ex.select().from(groups).where(eq(groups.id, groupId)).get();
	if (!group || !isValidDate(upTo)) return [];
	const weekdays = new Set(
		ex.select({ w: schedules.weekday }).from(schedules).where(eq(schedules.groupId, groupId)).all().map((r) => r.w)
	);
	const out = new Set<string>();
	for (let i = 0; i <= days; i++) {
		const d = addDays(upTo, -i);
		if (weekdays.has(isoWeekday(d))) out.add(d);
	}
	const existing = ex
		.select({ date: sessions.date })
		.from(sessions)
		.where(and(eq(sessions.groupId, groupId), lte(sessions.date, upTo)))
		.orderBy(desc(sessions.date))
		.limit(20)
		.all();
	for (const r of existing) out.add(r.date);
	return [...out].filter((d) => Number(d.slice(0, 4)) === group.year).sort().reverse();
}
