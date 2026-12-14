import { describe, it, expect, beforeEach } from 'vitest';
import { openTestDb } from './test-db';
import { appendAudit, withAudit, verifyChain, diffChanges, GENESIS_HASH, type AuditActor } from './audit';
import { auditLog, teachers } from './db/schema';
import type { DB } from './db';
import type Database from 'better-sqlite3';

const actor: AuditActor = { type: 'teacher', id: 'admin@school.test', ip: '10.0.0.1', requestId: 'req-1' };

let db: DB;
let sqlite: Database.Database;

beforeEach(() => {
	({ db, sqlite } = openTestDb());
});

const count = (table: string) => (sqlite.prepare(`SELECT count(*) n FROM ${table}`).get() as { n: number }).n;

describe('withAudit', () => {
	it('commits the change and its audit row together', () => {
		withAudit(db, actor, { action: 'teacher.add', entityType: 'teacher', entityId: 'a@x.test' }, (tx) =>
			tx.insert(teachers).values({ email: 'a@x.test', role: 'teacher' }).run()
		);
		expect(count('teachers')).toBe(1);
		const row = db.select().from(auditLog).get()!;
		expect(row).toMatchObject({
			actorType: 'teacher',
			actorId: 'admin@school.test',
			action: 'teacher.add',
			entityId: 'a@x.test',
			ip: '10.0.0.1',
			requestId: 'req-1',
			prevHash: GENESIS_HASH
		});
	});

	it('rolls back the change when the callback throws, and writes no audit row', () => {
		expect(() =>
			withAudit(db, actor, { action: 'teacher.add' }, (tx) => {
				tx.insert(teachers).values({ email: 'a@x.test', role: 'teacher' }).run();
				throw new Error('boom');
			})
		).toThrow('boom');
		expect(count('teachers')).toBe(0);
		expect(count('audit_log')).toBe(0);
	});

	it('rolls back the change when the audit row cannot be written', () => {
		expect(() =>
			withAudit(
				db,
				// violates the actor_type CHECK constraint, so the audit insert fails
				{ type: 'nobody' as AuditActor['type'], id: 'x' },
				{ action: 'teacher.add' },
				(tx) => tx.insert(teachers).values({ email: 'a@x.test', role: 'teacher' }).run()
			)
		).toThrow();
		expect(count('teachers')).toBe(0);
		expect(count('audit_log')).toBe(0);
	});

	it('rejects async callbacks instead of committing half a change', () => {
		expect(() => withAudit(db, actor, { action: 'x' }, async () => 1)).toThrow(/synchronous/);
		expect(count('audit_log')).toBe(0);
	});

	it('can derive the event from the result', () => {
		withAudit(
			db,
			actor,
			(r: { email: string }) => ({ action: 'teacher.add', entityId: r.email }),
			(tx) => tx.insert(teachers).values({ email: 'b@x.test', role: 'teacher' }).returning().get()
		);
		expect(db.select().from(auditLog).get()!.entityId).toBe('b@x.test');
	});
});

describe('append-only protection (triggers)', () => {
	beforeEach(() => {
		appendAudit(db, actor, { action: 'one' });
	});

	it('blocks UPDATE', () => {
		expect(() => sqlite.prepare(`UPDATE audit_log SET action = 'edited'`).run()).toThrow(/append-only/);
	});

	it('blocks DELETE of rows inside the retention period', () => {
		expect(() => sqlite.prepare('DELETE FROM audit_log').run()).toThrow(/retention period not reached/);
		expect(count('audit_log')).toBe(1);
	});

	it('allows DELETE of rows older than 3 years (retention purge)', () => {
		const old = new Date();
		old.setUTCFullYear(old.getUTCFullYear() - 3);
		old.setUTCDate(old.getUTCDate() - 1);
		appendAudit(db, actor, { action: 'old' }, old);
		sqlite.prepare(`DELETE FROM audit_log WHERE action = 'old'`).run();
		expect(count('audit_log')).toBe(1);
	});
});

describe('hash chain', () => {
	it('links each row to the previous one and verifies', () => {
		const a = appendAudit(db, actor, { action: 'one' });
		appendAudit(db, actor, { action: 'two', changes: { role: ['teacher', 'admin'] } });
		const rows = db.select().from(auditLog).all();
		expect(rows[1].prevHash).toBe(a.hash);
		const result = verifyChain(db, GENESIS_HASH);
		expect(result).toMatchObject({ ok: true, rows: 2, headHash: rows[1].hash });
	});

	it('detects a row edited behind the trigger', () => {
		appendAudit(db, actor, { action: 'one' });
		appendAudit(db, actor, { action: 'two' });
		appendAudit(db, actor, { action: 'three' });
		sqlite.exec('DROP TRIGGER audit_log_no_update');
		sqlite.prepare(`UPDATE audit_log SET actor_id = 'someone-else' WHERE action = 'two'`).run();
		expect(verifyChain(db)).toMatchObject({ ok: false, brokenAtId: 2, reason: expect.stringMatching(/contents/) });
	});

	it('detects a row removed from the middle', () => {
		appendAudit(db, actor, { action: 'one' });
		appendAudit(db, actor, { action: 'two' });
		appendAudit(db, actor, { action: 'three' });
		sqlite.exec('DROP TRIGGER audit_log_no_early_delete');
		sqlite.prepare(`DELETE FROM audit_log WHERE action = 'two'`).run();
		expect(verifyChain(db)).toMatchObject({ ok: false, brokenAtId: 3, reason: expect.stringMatching(/link/) });
	});

	it('detects the start being cut off when the first hash is pinned', () => {
		appendAudit(db, actor, { action: 'one' });
		appendAudit(db, actor, { action: 'two' });
		sqlite.exec('DROP TRIGGER audit_log_no_early_delete');
		sqlite.prepare(`DELETE FROM audit_log WHERE action = 'one'`).run();
		expect(verifyChain(db).ok).toBe(true); // retention purge looks like this
		expect(verifyChain(db, GENESIS_HASH).ok).toBe(false); // but not if we pin the start
	});
});

describe('diffChanges', () => {
	it('records before/after for ordinary fields and only names for personal ones', () => {
		expect(
			diffChanges(
				{ role: 'teacher', surname: 'Smith', active: true },
				{ role: 'admin', surname: 'Jones', active: true },
				['surname']
			)
		).toEqual({ role: ['teacher', 'admin'], redacted: ['surname'] });
	});

	it('returns null when nothing changed', () => {
		expect(diffChanges({ role: 'admin' }, { role: 'admin' })).toBeNull();
	});
});
