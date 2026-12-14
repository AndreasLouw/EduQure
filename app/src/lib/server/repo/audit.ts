import { and, desc, eq, gte, like, lte, type SQL } from 'drizzle-orm';
import type { DB } from '../db';
import { auditLog } from '../db/schema';
import { appendAudit, verifyChain, type AuditActor, type AuditEvent } from '../audit';

export type AuditRow = typeof auditLog.$inferSelect;

export interface AuditFilter {
	actor?: string;
	/** prefix match, e.g. 'teacher.' */
	action?: string;
	entityId?: string;
	/** inclusive, "YYYY-MM-DD" (UTC) */
	from?: string;
	to?: string;
	limit?: number;
}

export function auditRepo(db: DB) {
	return {
		/** Record an event that is not a data change: sign-in, export, sensitive read */
		record(actor: AuditActor, event: AuditEvent) {
			return appendAudit(db, actor, event);
		},

		search(f: AuditFilter): AuditRow[] {
			const where: SQL[] = [];
			if (f.actor) where.push(eq(auditLog.actorId, f.actor.trim().toLowerCase()));
			if (f.action) where.push(like(auditLog.action, `${f.action.trim()}%`));
			if (f.entityId) where.push(eq(auditLog.entityId, f.entityId.trim()));
			if (f.from) where.push(gte(auditLog.at, `${f.from}T00:00:00.000Z`));
			if (f.to) where.push(lte(auditLog.at, `${f.to}T23:59:59.999Z`));
			return db
				.select()
				.from(auditLog)
				.where(where.length ? and(...where) : undefined)
				.orderBy(desc(auditLog.id))
				.limit(Math.min(f.limit ?? 200, 1000))
				.all();
		},

		verify() {
			return verifyChain(db);
		}
	};
}

export type AuditRepo = ReturnType<typeof auditRepo>;
