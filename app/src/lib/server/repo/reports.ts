import { asc, eq } from 'drizzle-orm';
import type { DB } from '../db';
import { attendance, sessions } from '../db/schema';
import { appendAudit, type AuditActor } from '../audit';
import { csvFilename, toCsv } from '../../csv';
import { YEARLY_SYMBOL, markOf, summarise, type Mark } from '../../reports';
import { NotFoundError } from './errors';
import type { GroupsRepo, Viewer } from './groups';

type Export = {
	report: string;
	entityType: string;
	entityId: string;
	groupId?: string;
	rows: number;
	sessions: number;
	year?: number;
};

/**
 * Read-only reports. Access is enforced here (other groups look like they
 * don't exist) and exports are audited here, so a route cannot skip either.
 */
export function reportsRepo(db: DB, groups: GroupsRepo) {
	function access(viewer: Viewer, groupId: string) {
		if (!groups.canAccess(viewer, groupId)) throw new NotFoundError('Group not found.');
		return groups.mustGet(groupId);
	}

	/** Exports are sensitive reads: IDs and counts only, never names or the filename. */
	function auditExport(actor: AuditActor, e: Export) {
		appendAudit(db, actor, {
			action: 'export.csv',
			entityType: e.entityType,
			entityId: e.entityId,
			groupId: e.groupId ?? null,
			changes: { report: e.report, rows: e.rows, sessions: e.sessions, ...(e.year ? { year: e.year } : {}) }
		});
	}

	function yearly(viewer: Viewer, groupId: string) {
		const group = access(viewer, groupId);
		const members = groups.members(groupId);
		const held = db
			.select({ id: sessions.id, date: sessions.date })
			.from(sessions)
			.where(eq(sessions.groupId, groupId))
			.orderBy(asc(sessions.date))
			.all();
		const marked = db
			.select({ sessionId: attendance.sessionId, personId: attendance.personId, status: attendance.status })
			.from(attendance)
			.innerJoin(sessions, eq(sessions.id, attendance.sessionId))
			.where(eq(sessions.groupId, groupId))
			.all();
		const byPerson = new Map<string, Map<string, Mark>>();
		for (const a of marked) {
			let m = byPerson.get(a.personId);
			if (!m) byPerson.set(a.personId, (m = new Map()));
			m.set(a.sessionId, a.status);
		}
		return {
			group: { id: group.id, name: group.name, type: group.type, year: group.year },
			dates: held.map((s) => s.date),
			rows: members.map((p) => {
				const m = byPerson.get(p.id);
				const marks = held.map((s) => markOf(m?.get(s.id) ?? null));
				return { personId: p.id, name: p.name, surname: p.surname, active: p.active, marks, ...summarise(marks) };
			})
		};
	}

	return {
		yearly,

		yearlyCsv(viewer: Viewer, actor: AuditActor, groupId: string): { filename: string; body: string } {
			const { group, dates, rows } = yearly(viewer, groupId);
			const body = toCsv([
				['Name', ...dates, 'Total', '%'],
				...rows.map((r) => [`${r.name} ${r.surname}`, ...r.marks.map((m) => YEARLY_SYMBOL[m]), r.present, r.pct])
			]);
			auditExport(actor, {
				report: 'yearly',
				entityType: 'group',
				entityId: groupId,
				groupId,
				rows: rows.length,
				sessions: dates.length,
				year: group.year
			});
			return { filename: csvFilename('attendance', group.year, group.name), body };
		}
	};
}

export type ReportsRepo = ReturnType<typeof reportsRepo>;
export type YearlyReport = ReturnType<ReportsRepo['yearly']>;
