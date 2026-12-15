import { and, eq } from 'drizzle-orm';
import type { DB } from '../db';
import { attendance, groups, memberships, people, scans } from '../db/schema';
import { appendAudit, withAudit, type AuditActor, type Tx } from '../audit';
import { RepoError } from './errors';
import { ensureSessionTx, findSession, scheduledWindow, type Session, type SessionWindow } from './sessions';
import { sastDate, sastTime } from '../time';
import { normaliseTagUid } from '../tags';

export const MAX_BATCH = 200;
const MAX_FUTURE_MS = 5 * 60_000;
const MAX_AGE_DAYS = 30;
/** A scan counts from this long before the start ... */
export const GRACE_BEFORE_MIN = 60;
/** ... to this long after the end of a session (SAST) */
export const GRACE_AFTER_MIN = 30;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export type ScanInput = { id: unknown; tagUid: unknown; at: unknown };
export type RejectReason = 'bad_id' | 'bad_tag' | 'bad_timestamp';
export type IngestResult = {
	accepted: string[];
	duplicates: string[];
	rejected: { id: string | null; reason: RejectReason }[];
};

/** `id` is the lower-cased key stored and de-duplicated on; `echo` is the id exactly as the device sent it */
type Valid = { id: string; echo: string; tagUid: string; at: string };
const MAX_ECHO = 64;
type Op = 'insert' | 'time_in' | 'upgrade' | 'skipped_manual' | 'unchanged';

/** Thrown inside the transaction when nothing new was stored, so it rolls back with no audit row */
class NoChanges extends Error {}

function validate(item: ScanInput, now: Date): Valid | { id: string | null; reason: RejectReason } {
	const raw = item && typeof item === 'object' ? item : ({} as ScanInput);
	if (typeof raw.id !== 'string') return { id: null, reason: 'bad_id' };
	// Echo a malformed string id (capped) so the device can match and drop it from its queue
	if (!UUID_RE.test(raw.id)) return { id: raw.id.length <= MAX_ECHO ? raw.id : null, reason: 'bad_id' };
	const echo = raw.id;
	const id = raw.id.toLowerCase();
	let tagUid: string | null = null;
	if (typeof raw.tagUid === 'string') {
		try {
			tagUid = normaliseTagUid(raw.tagUid);
		} catch (e) {
			if (!(e instanceof RepoError)) throw e;
		}
	}
	if (!tagUid) return { id: echo, reason: 'bad_tag' };
	if (typeof raw.at !== 'string' || !AT_RE.test(raw.at)) return { id: echo, reason: 'bad_timestamp' };
	const t = new Date(raw.at);
	const ms = t.getTime();
	if (Number.isNaN(ms) || ms > now.getTime() + MAX_FUTURE_MS || ms < now.getTime() - MAX_AGE_DAYS * 86_400_000) {
		return { id: echo, reason: 'bad_timestamp' };
	}
	// Reject dates V8 rolls forward (2026-02-30, T24:00:00Z): the stored time must be what was sent
	const iso = t.toISOString();
	if (iso.slice(0, 19) !== raw.at.slice(0, 19)) return { id: echo, reason: 'bad_timestamp' };
	return { id, echo, tagUid, at: iso };
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** One scan maps to at most one session: see README "Device API" for the rule */
function matchSession(tx: Tx, personId: string, at: Date): { groupId: string; date: string } | null {
	const date = sastDate(at);
	const minute = toMin(sastTime(at));
	const candidates = tx
		.select({ id: groups.id, type: groups.type, name: groups.name })
		.from(memberships)
		.innerJoin(groups, eq(groups.id, memberships.groupId))
		.where(and(eq(memberships.personId, personId), eq(groups.year, Number(date.slice(0, 4)))))
		.all();

	const scored: { groupId: string; strict: boolean; distance: number; type: string; name: string }[] = [];
	for (const g of candidates) {
		const w: SessionWindow | null = findSession(tx, g.id, date) ?? scheduledWindow(tx, g.id, date);
		if (!w) continue;
		const start = toMin(w.startsAt);
		const end = toMin(w.endsAt);
		if (minute < start - GRACE_BEFORE_MIN || minute > end + GRACE_AFTER_MIN) continue;
		const strict = minute >= start && minute < end;
		const distance = strict ? Math.abs(minute - start) : minute < start ? start - minute : minute - end;
		scored.push({ groupId: g.id, strict, distance, type: g.type, name: g.name });
	}
	if (!scored.length) return null;
	scored.sort(
		(a, b) =>
			Number(b.strict) - Number(a.strict) ||
			a.distance - b.distance ||
			Number(b.type === 'choir') - Number(a.type === 'choir') ||
			a.name.localeCompare(b.name) ||
			a.groupId.localeCompare(b.groupId)
	);
	return { groupId: scored[0].groupId, date };
}

/** Same write rule as register.save: manual rows are never overwritten, except that a manual absent is upgraded */
function applyScan(tx: Tx, actor: AuditActor, session: Session, personId: string, at: string, now: Date): Op {
	const nowIso = now.toISOString();
	const key = and(eq(attendance.sessionId, session.id), eq(attendance.personId, personId));
	const row = tx.select().from(attendance).where(key).get();

	if (!row) {
		tx.insert(attendance)
			.values({
				sessionId: session.id,
				personId,
				status: 'present',
				source: 'tag',
				timeIn: at,
				homeworkDone: null,
				updatedBy: actor.id,
				updatedAt: nowIso
			})
			.run();
		return 'insert';
	}

	if (row.source === 'tag') {
		// Compare as dates: stored values may or may not carry milliseconds
		if (row.timeIn && Date.parse(at) >= Date.parse(row.timeIn)) return 'unchanged';
		tx.update(attendance).set({ timeIn: at, updatedBy: actor.id, updatedAt: nowIso }).where(key).run();
		return 'time_in';
	}

	if (row.status === 'absent') {
		tx.update(attendance)
			.set({
				status: 'present',
				source: 'tag',
				timeIn: at,
				homeworkDone: null,
				upgradedAt: nowIso,
				updatedBy: actor.id,
				updatedAt: nowIso
			})
			.where(key)
			.run();
		appendAudit(
			tx,
			actor,
			{
				action: 'attendance.upgrade',
				entityType: 'session',
				entityId: session.id,
				groupId: session.groupId,
				changes: {
					personId,
					status: ['absent', 'present'],
					source: ['manual', 'tag'],
					previousUpdatedBy: row.updatedBy
				}
			},
			now
		);
		return 'upgrade';
	}
	return 'skipped_manual';
}

export function scansRepo(db: DB) {
	return {
		/**
		 * Store a batch of device scans and map them to attendance, all in one
		 * transaction. Idempotent per scan id. No tag UID, name or scan time is
		 * ever written to the audit log.
		 */
		ingest(actor: AuditActor, items: ScanInput[], opts: { now?: Date } = {}): IngestResult {
			const now = opts.now ?? new Date();
			if (!Array.isArray(items)) throw new RepoError('Malformed batch.');
			if (items.length > MAX_BATCH) throw new RepoError(`At most ${MAX_BATCH} scans per batch.`);

			const result: IngestResult = { accepted: [], duplicates: [], rejected: [] };
			const valid: Valid[] = [];
			const seen = new Set<string>();
			for (const item of items) {
				const v = validate(item, now);
				if ('reason' in v) result.rejected.push(v);
				else if (seen.has(v.id)) result.duplicates.push(v.echo);
				else {
					seen.add(v.id);
					valid.push(v);
				}
			}
			const rejectedTally: Record<string, number> = {};
			for (const r of result.rejected) rejectedTally[r.reason] = (rejectedTally[r.reason] ?? 0) + 1;

			const recordRejected = () => {
				if (result.rejected.length) {
					appendAudit(db, actor, {
						action: 'device.scans.rejected',
						entityType: 'device',
						entityId: actor.id,
						changes: { rejected: result.rejected.length, reasons: rejectedTally }
					});
				}
			};
			if (!valid.length) {
				recordRejected();
				return result;
			}

			valid.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
			const counts = { unknownTag: 0, noSession: 0, skippedManual: 0, upgraded: 0 };
			const attendanceOps: { sessionId: string; personId: string; op: Op }[] = [];
			const accepted: string[] = [];
			const dupes: string[] = [];

			try {
				withAudit(
					db,
					actor,
					() => ({
						action: 'device.scans',
						entityType: 'device',
						entityId: actor.id,
						changes: {
							accepted: accepted.length,
							duplicates: result.duplicates.length + dupes.length,
							rejected: result.rejected.length,
							...(result.rejected.length ? { reasons: rejectedTally } : {}),
							...counts,
							attendance: attendanceOps
						}
					}),
					(tx) => {
						for (const s of valid) {
							const person = tx
								.select({ id: people.id })
								.from(people)
								.where(and(eq(people.tagUid, s.tagUid), eq(people.active, true)))
								.get();
							const stored = tx
								.insert(scans)
								.values({ id: s.id, tagUid: s.tagUid, deviceId: actor.id, at: s.at, personId: person?.id ?? null })
								.onConflictDoNothing()
								.returning({ id: scans.id })
								.get();
							if (!stored) {
								dupes.push(s.echo);
								continue;
							}
							accepted.push(s.echo);
							if (!person) {
								counts.unknownTag++;
								continue;
							}
							const match = matchSession(tx, person.id, new Date(s.at));
							let session: Session | null = null;
							if (match) {
								try {
									session = ensureSessionTx(tx, actor, match.groupId, match.date).session;
								} catch (e) {
									if (!(e instanceof RepoError)) throw e;
								}
							}
							if (!session) {
								counts.noSession++;
								continue;
							}
							const op = applyScan(tx, actor, session, person.id, s.at, now);
							if (op === 'skipped_manual') counts.skippedManual++;
							else if (op !== 'unchanged') {
								if (op === 'upgrade') counts.upgraded++;
								attendanceOps.push({ sessionId: session.id, personId: person.id, op });
							}
						}
						if (!accepted.length) throw new NoChanges();
					}
				);
			} catch (e) {
				if (!(e instanceof NoChanges)) throw e;
				accepted.length = 0;
			}

			result.accepted = accepted;
			result.duplicates.push(...dupes);
			if (!accepted.length) recordRejected();
			return result;
		}
	};
}

export type ScansRepo = ReturnType<typeof scansRepo>;
