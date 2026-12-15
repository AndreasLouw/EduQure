import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DB } from '../db';
import { attendance, people, sessions } from '../db/schema';
import { appendAudit, type AuditActor } from '../audit';
import { csvFilename, toCsv } from '../../csv';
import {
	YEARLY_SYMBOL,
	historyStatusLabel,
	homeworkLabel,
	homeworkSummary,
	markOf,
	summarise,
	type Mark
} from '../../reports';
import { sastTime, sastYear } from '../time';
import { normaliseEmail } from './teachers';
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

	function homework(viewer: Viewer, groupId: string) {
		const group = access(viewer, groupId);
		if (group.type !== 'class') throw new NotFoundError('Homework is only recorded for class groups.');
		const members = groups.members(groupId);
		const agg = db
			.select({
				personId: attendance.personId,
				done: sql<number>`coalesce(sum(case when ${attendance.homeworkDone} = 1 then 1 else 0 end), 0)`,
				checked: sql<number>`count(${attendance.homeworkDone})`
			})
			.from(attendance)
			.innerJoin(sessions, eq(sessions.id, attendance.sessionId))
			.where(eq(sessions.groupId, groupId))
			.groupBy(attendance.personId)
			.all();
		const counts = db
			.select({
				held: sql<number>`count(*)`,
				checked: sql<number>`(select count(distinct a.session_id) from attendance a join sessions s on s.id = a.session_id where s.group_id = ${groupId} and a.homework_done is not null)`
			})
			.from(sessions)
			.where(eq(sessions.groupId, groupId))
			.get();
		const byPerson = new Map(agg.map((a) => [a.personId, a]));
		return {
			group: { id: group.id, name: group.name, type: group.type, year: group.year },
			sessions: counts?.held ?? 0,
			checkedSessions: counts?.checked ?? 0,
			rows: members.map((p) => {
				const a = byPerson.get(p.id);
				const h = homeworkSummary(a?.done ?? 0, a?.checked ?? 0);
				return { personId: p.id, name: p.name, surname: p.surname, active: p.active, ...h };
			})
		};
	}

	/** Internal, no audit: callers audit what they return. */
	function history(viewer: Viewer, personId: string, year: number | null) {
		const person = db
			.select({ id: people.id, name: people.name, surname: people.surname, grade: people.grade })
			.from(people)
			.where(eq(people.id, personId))
			.get();
		if (!person) throw new NotFoundError('Learner not found.');
		const isAdmin = viewer.role === 'admin';
		const scope = db.all<{ id: string; name: string; type: 'choir' | 'class'; year: number; member: number }>(sql`
			select id, name, type, year,
				exists(select 1 from memberships m where m.group_id = groups.id and m.person_id = ${personId}) as member
			from groups
			where (id in (select group_id from memberships where person_id = ${personId})
				or id in (select s.group_id from attendance a join sessions s on s.id = a.session_id where a.person_id = ${personId}))
			${isAdmin ? sql`` : sql`and id in (select group_id from group_teachers where teacher_email = ${normaliseEmail(viewer.email)})`}
		`);
		if (scope.length === 0 && !isAdmin) throw new NotFoundError('Learner not found.');
		const years = [...new Set(scope.map((g) => g.year))].sort((a, b) => b - a);
		const chosen = year ?? years[0] ?? sastYear(new Date());
		const inYear = scope.filter((g) => g.year === chosen).sort((a, b) => a.name.localeCompare(b.name));
		const byId = new Map(inYear.map((g) => [g.id, g]));
		const raw = inYear.length
			? db
					.select({
						date: sessions.date,
						groupId: sessions.groupId,
						status: attendance.status,
						timeIn: attendance.timeIn,
						homeworkDone: attendance.homeworkDone
					})
					.from(sessions)
					.leftJoin(attendance, and(eq(attendance.sessionId, sessions.id), eq(attendance.personId, personId)))
					.where(
						inArray(
							sessions.groupId,
							inYear.map((g) => g.id)
						)
					)
					.all()
			: [];
		const rows = raw
			.filter((r) => byId.get(r.groupId)!.member || r.status !== null)
			.map((r) => {
				const g = byId.get(r.groupId)!;
				return {
					date: r.date,
					groupId: r.groupId,
					groupName: g.name,
					groupType: g.type,
					status: r.status as Mark | null,
					mark: markOf(r.status as Mark | null),
					timeIn: r.timeIn ? sastTime(new Date(r.timeIn)) : null,
					homeworkDone: r.homeworkDone
				};
			})
			.sort((a, b) => a.date.localeCompare(b.date) || a.groupName.localeCompare(b.groupName));
		const cards = inYear.map((g) => {
			const mine = rows.filter((r) => r.groupId === g.id);
			return {
				id: g.id,
				name: g.name,
				type: g.type,
				member: !!g.member,
				...summarise(mine.map((r) => r.mark)),
				homework:
					g.type === 'class'
						? homeworkSummary(
								mine.filter((r) => r.homeworkDone === true).length,
								mine.filter((r) => r.homeworkDone !== null).length
							)
						: null
			};
		});
		return { person, year: chosen, years, groups: cards, rows };
	}

	return {
		yearly,
		homework,

		homeworkCsv(viewer: Viewer, actor: AuditActor, groupId: string): { filename: string; body: string } {
			const { group, sessions: held, rows } = homework(viewer, groupId);
			const body = toCsv([
				['Name', 'Done', 'Checked', '%'],
				...rows.map((r) => [`${r.name} ${r.surname}`, r.done, r.checked, r.pct])
			]);
			auditExport(actor, {
				report: 'homework',
				entityType: 'group',
				entityId: groupId,
				groupId,
				rows: rows.length,
				sessions: held,
				year: group.year
			});
			return { filename: csvFilename('homework', group.year, group.name), body };
		},

		learnerHistory(viewer: Viewer, actor: AuditActor, personId: string, year: number | null) {
			const h = history(viewer, personId, year);
			appendAudit(db, actor, {
				action: 'learner.history.view',
				entityType: 'person',
				entityId: personId,
				groupId: null,
				changes: { year: h.year, groups: h.groups.length, sessions: h.rows.length }
			});
			return h;
		},

		learnerHistoryCsv(
			viewer: Viewer,
			actor: AuditActor,
			personId: string,
			year: number | null
		): { filename: string; body: string } {
			const h = history(viewer, personId, year);
			const body = toCsv([
				['Date', 'Group', 'Status', 'Time in', 'Homework'],
				...h.rows.map((r) => [
					r.date,
					r.groupName,
					historyStatusLabel(r.status),
					r.timeIn ?? '',
					homeworkLabel(r.groupType, r.homeworkDone)
				])
			]);
			auditExport(actor, {
				report: 'learner_history',
				entityType: 'person',
				entityId: personId,
				rows: h.rows.length,
				sessions: h.rows.length,
				year: h.year
			});
			return { filename: csvFilename('learner-history', h.year), body };
		},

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
export type HomeworkReport = ReturnType<ReportsRepo['homework']>;
export type LearnerHistory = ReturnType<ReportsRepo['learnerHistory']>;
