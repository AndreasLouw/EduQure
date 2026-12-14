import { createHash } from 'node:crypto';
import { asc, desc } from 'drizzle-orm';
import type { DB } from './db';
import { auditLog } from './db/schema';

/**
 * Audit log (POPIA s19 safeguards / s8 accountability).
 *
 * Rules:
 * - Every data change goes through `withAudit`, so the change and its audit
 *   row commit in one transaction: neither exists without the other.
 * - Rows are hash-chained: hash = sha256(prev_hash + canonical row). Editing,
 *   deleting or reordering a row breaks `verifyChain`.
 * - DB triggers block UPDATE, and DELETE of rows younger than the retention
 *   period (drizzle/0001_audit_log_protection.sql).
 * - Never put personal values in `changes`: use IDs, and record only the
 *   *names* of personal fields that changed (see `diffChanges`).
 */

export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
export type Executor = DB | Tx;

export interface AuditActor {
	type: 'teacher' | 'device' | 'system';
	/** Teacher email, device id, or job name */
	id: string;
	ip?: string | null;
	requestId?: string | null;
}

export interface AuditEvent {
	/** dotted verb, e.g. 'teacher.add', 'auth.signin', 'export.csv' */
	action: string;
	entityType?: string | null;
	entityId?: string | null;
	groupId?: string | null;
	changes?: Record<string, unknown> | null;
}

export const GENESIS_HASH = '0'.repeat(64);

interface HashedFields {
	at: string;
	actorType: AuditActor['type'];
	actorId: string;
	action: string;
	entityType: string | null;
	entityId: string | null;
	groupId: string | null;
	changes: string | null;
	ip: string | null;
	requestId: string | null;
}

/** Fixed field order: changing it invalidates every existing hash. */
function canonical(f: HashedFields): string {
	return JSON.stringify([
		f.at,
		f.actorType,
		f.actorId,
		f.action,
		f.entityType,
		f.entityId,
		f.groupId,
		f.changes,
		f.ip,
		f.requestId
	]);
}

export function computeHash(prevHash: string, fields: HashedFields): string {
	return createHash('sha256').update(prevHash).update(canonical(fields)).digest('hex');
}

/**
 * Append one audit row. Call inside the same transaction as the change it
 * records (use `withAudit`), or on its own for reads, sign-ins and exports.
 */
export function appendAudit(
	ex: Executor,
	actor: AuditActor,
	event: AuditEvent,
	now: Date = new Date()
): { id: number; hash: string } {
	const last = ex
		.select({ hash: auditLog.hash })
		.from(auditLog)
		.orderBy(desc(auditLog.id))
		.limit(1)
		.get();
	const prevHash = last?.hash ?? GENESIS_HASH;

	const fields: HashedFields = {
		at: now.toISOString(),
		actorType: actor.type,
		actorId: actor.id,
		action: event.action,
		entityType: event.entityType ?? null,
		entityId: event.entityId ?? null,
		groupId: event.groupId ?? null,
		changes: event.changes ? JSON.stringify(event.changes) : null,
		ip: actor.ip ?? null,
		requestId: actor.requestId ?? null
	};
	const hash = computeHash(prevHash, fields);

	const row = ex
		.insert(auditLog)
		.values({ ...fields, prevHash, hash })
		.returning({ id: auditLog.id })
		.get();
	return { id: row.id, hash };
}

/**
 * Run a data change and its audit row in one IMMEDIATE transaction.
 * If `fn` throws, or writing the audit row fails, nothing is committed.
 * `fn` must be synchronous (better-sqlite3 transactions are).
 */
export function withAudit<T>(
	db: DB,
	actor: AuditActor,
	event: AuditEvent | ((result: T) => AuditEvent),
	fn: (tx: Tx) => T
): T {
	return db.transaction(
		(tx) => {
			const result = fn(tx);
			if (result instanceof Promise) {
				throw new Error('withAudit callback must be synchronous');
			}
			appendAudit(tx, actor, typeof event === 'function' ? event(result) : event);
			return result;
		},
		{ behavior: 'immediate' }
	);
}

/**
 * Describe a change for the audit log without leaking personal values.
 * Non-personal fields record [before, after]; fields listed in
 * `personalFields` are recorded by name only under `redacted`.
 */
export function diffChanges<T extends Record<string, unknown>>(
	before: Partial<T> | null,
	after: Partial<T>,
	personalFields: readonly (keyof T)[] = []
): Record<string, unknown> | null {
	const changes: Record<string, unknown> = {};
	const redacted: string[] = [];
	for (const key of Object.keys(after) as (keyof T & string)[]) {
		const was = before?.[key] ?? null;
		const now = after[key] ?? null;
		if (was === now) continue;
		if (personalFields.includes(key)) redacted.push(key);
		else changes[key] = [was, now];
	}
	if (redacted.length) changes.redacted = redacted;
	return Object.keys(changes).length ? changes : null;
}

export interface ChainResult {
	ok: boolean;
	rows: number;
	/** hash of the newest row: anchor this outside the database */
	headHash: string | null;
	brokenAtId?: number;
	reason?: string;
}

/**
 * Recompute the whole chain. The oldest remaining row's prev_hash is taken
 * as the starting point (rows older than retention may have been purged);
 * pass `expectedFirstPrevHash` to also pin that start.
 */
export function verifyChain(ex: Executor, expectedFirstPrevHash?: string): ChainResult {
	const rows = ex.select().from(auditLog).orderBy(asc(auditLog.id)).all();
	if (rows.length === 0) return { ok: true, rows: 0, headHash: null };

	let prev = rows[0].prevHash;
	if (expectedFirstPrevHash !== undefined && prev !== expectedFirstPrevHash) {
		return { ok: false, rows: rows.length, headHash: null, brokenAtId: rows[0].id, reason: 'first prev_hash mismatch' };
	}

	for (const r of rows) {
		if (r.prevHash !== prev) {
			return { ok: false, rows: rows.length, headHash: null, brokenAtId: r.id, reason: 'prev_hash does not link to previous row' };
		}
		const expected = computeHash(r.prevHash, r);
		if (r.hash !== expected) {
			return { ok: false, rows: rows.length, headHash: null, brokenAtId: r.id, reason: 'row contents do not match hash' };
		}
		prev = r.hash;
	}
	return { ok: true, rows: rows.length, headHash: prev };
}
