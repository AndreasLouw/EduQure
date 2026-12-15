// READ-ONLY database access for assertions the UI cannot show (for example
// `upgraded_at`). Specs never write to the database: every write goes through
// the app (UI or device API). This opens the file read-only and closes it
// again on every call.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { and, eq } from 'drizzle-orm';
import * as schema from '../../../src/lib/server/db/schema';
import { dbPath } from './env';

export function attendanceFor(project: string, groupId: string, date: string, personId: string) {
	const sqlite = new Database(dbPath(project), { readonly: true, fileMustExist: true });
	try {
		const db = drizzle(sqlite, { schema });
		return db
			.select({
				status: schema.attendance.status,
				source: schema.attendance.source,
				timeIn: schema.attendance.timeIn,
				upgradedAt: schema.attendance.upgradedAt,
				updatedBy: schema.attendance.updatedBy
			})
			.from(schema.attendance)
			.innerJoin(schema.sessions, eq(schema.attendance.sessionId, schema.sessions.id))
			.where(
				and(
					eq(schema.sessions.groupId, groupId),
					eq(schema.sessions.date, date),
					eq(schema.attendance.personId, personId)
				)
			)
			.get();
	} finally {
		sqlite.close();
	}
}

export function auditCount(project: string, action: string, entityId: string): number {
	const sqlite = new Database(dbPath(project), { readonly: true, fileMustExist: true });
	try {
		const row = sqlite
			.prepare('select count(*) as n from audit_log where action = ? and entity_id = ?')
			.get(action, entityId) as { n: number };
		return row.n;
	} finally {
		sqlite.close();
	}
}
