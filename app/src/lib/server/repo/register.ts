import { and, eq, sql } from 'drizzle-orm';
import type { DB } from '../db';
import { attendance, memberships, people } from '../db/schema';
import { withAudit, diffChanges, type AuditActor, type Executor } from '../audit';
import { isValidDate, sastDate, sastTime } from '../time';
import { STATUSES } from '../../register-form';
import { NotFoundError, RepoError } from './errors';
import type { GroupsRepo, Viewer } from './groups';
import { ensureSessionTx, findSession, recentDates, scheduledWindow, type Session, type SessionWindow } from './sessions';

export type RegisterRow = {
	personId: string;
	name: string;
	surname: string;
	grade: number | null;
	active: boolean;
	/** false for people who left the group but still have a row: shown read-only */
	editable: boolean;
	status: 'present' | 'excused' | 'absent' | null;
	source: 'tag' | 'manual' | null;
	homeworkDone: boolean | null;
	/** SAST HH:MM of the tag scan, if any */
	timeIn: string | null;
};

export type SaveEntry = { personId: string; status: string; homeworkDone: boolean | null };

type Cell = { status: 'present' | 'excused' | 'absent'; homeworkDone: boolean | null; source: 'tag' | 'manual' };
type Planned = { personId: string; before: Cell | null; after: Cell };

const UNMARKED_HW = null;

export function registerRepo(db: DB, groups: GroupsRepo) {
	/** Access is enforced here, not only in the route: other groups look like they don't exist. */
	function access(viewer: Viewer, groupId: string) {
		if (!groups.canAccess(viewer, groupId)) throw new NotFoundError('Group not found.');
		return groups.mustGet(groupId);
	}

	/** Members (active, or inactive with a row) joined to this session's rows. */
	function memberRows(ex: Executor, groupId: string, session: Session | undefined) {
		const base = {
			personId: people.id,
			name: people.name,
			surname: people.surname,
			grade: people.grade,
			active: people.active,
			status: attendance.status,
			source: attendance.source,
			homeworkDone: attendance.homeworkDone,
			timeIn: attendance.timeIn
		};
		const q = ex
			.select(base)
			.from(memberships)
			.innerJoin(people, eq(people.id, memberships.personId))
			.leftJoin(
				attendance,
				and(eq(attendance.personId, people.id), eq(attendance.sessionId, session?.id ?? ''))
			)
			.where(eq(memberships.groupId, groupId))
			.all();
		return q.filter((r) => r.active || r.status !== null);
	}

	function formerMemberRows(ex: Executor, groupId: string, session: Session) {
		return ex
			.select({
				personId: people.id,
				name: people.name,
				surname: people.surname,
				grade: people.grade,
				active: people.active,
				status: attendance.status,
				source: attendance.source,
				homeworkDone: attendance.homeworkDone,
				timeIn: attendance.timeIn
			})
			.from(attendance)
			.innerJoin(people, eq(people.id, attendance.personId))
			.where(
				and(
					eq(attendance.sessionId, session.id),
					sql`${attendance.personId} not in (select person_id from memberships where group_id = ${groupId})`
				)
			)
			.all();
	}

	function toRow(r: ReturnType<typeof memberRows>[number], editable: boolean): RegisterRow {
		return {
			personId: r.personId,
			name: r.name,
			surname: r.surname,
			grade: r.grade,
			active: r.active,
			editable,
			status: r.status,
			source: r.source,
			homeworkDone: r.homeworkDone,
			timeIn: r.timeIn ? sastTime(new Date(r.timeIn)) : null
		};
	}

	function checkDate(date: string, year: number, today: string) {
		if (!isValidDate(date)) throw new RepoError('Choose a valid date.');
		if (date > today) throw new RepoError("You can't take a register for a future date.");
		if (Number(date.slice(0, 4)) !== year) {
			throw new RepoError(`That date is outside this group's year (${year}).`);
		}
	}

	return {
		load(
			viewer: Viewer,
			groupId: string,
			date: string,
			{ today = sastDate(new Date()) }: { today?: string } = {}
		) {
			const group = access(viewer, groupId);
			if (!isValidDate(date)) throw new RepoError('Choose a valid date.');

			const session = findSession(db, groupId, date) ?? null;
			const rows: RegisterRow[] = memberRows(db, groupId, session ?? undefined).map((r) => toRow(r, true));
			if (session) rows.push(...formerMemberRows(db, groupId, session).map((r) => toRow(r, false)));
			rows.sort((a, b) => a.surname.localeCompare(b.surname) || a.name.localeCompare(b.name));

			const window: SessionWindow | null = session
				? { startsAt: session.startsAt, endsAt: session.endsAt }
				: scheduledWindow(db, groupId, date);
			const blocked: null | 'future' | 'outside_year' =
				date > today ? 'future' : Number(date.slice(0, 4)) !== group.year ? 'outside_year' : null;
			const upTo = today < `${group.year}-12-31` ? today : `${group.year}-12-31`;

			return {
				group: { id: group.id, name: group.name, type: group.type, year: group.year },
				date,
				today,
				session,
				window,
				blocked,
				// Only rows editable in a save count: a former member's value can't be cleared here
				homeworkChecked:
					group.type === 'class' && rows.some((r) => r.editable && r.homeworkDone !== null),
				rows,
				recentDates: recentDates(db, groupId, upTo)
			};
		},

		save(
			viewer: Viewer,
			actor: AuditActor,
			input: {
				groupId: string;
				date: string;
				entries: SaveEntry[];
				homeworkChecked?: boolean;
				times?: SessionWindow;
			},
			{ today = sastDate(new Date()) }: { today?: string } = {}
		): { changed: number; sessionId: string | null } {
			const { groupId, date, times } = input;
			const homeworkChecked = input.homeworkChecked ?? false;
			const group = access(viewer, groupId);
			checkDate(date, group.year, today);

			const seen = new Set<string>();
			for (const e of input.entries) {
				if (seen.has(e.personId)) throw new RepoError('A learner appears twice.');
				seen.add(e.personId);
				if (!(STATUSES as readonly string[]).includes(e.status)) throw new RepoError('Choose present, excused or absent.');
				if (e.homeworkDone !== null && typeof e.homeworkDone !== 'boolean') {
					throw new RepoError('Homework must be done, not done or not checked.');
				}
			}

			// Homework rules live here so they hold whatever the form sends
			if (group.type === 'choir') {
				if (homeworkChecked || input.entries.some((e) => e.homeworkDone !== null)) {
					throw new RepoError('Homework is only recorded for class groups.');
				}
			}
			const entries = input.entries.map((e) => ({
				personId: e.personId,
				status: e.status as Cell['status'],
				homeworkDone:
					group.type === 'class' && homeworkChecked && e.status === 'present'
						? e.homeworkDone === true
						: UNMARKED_HW
			}));

			const plan = (ex: Executor): Planned[] => {
				const session = findSession(ex, groupId, date);
				const rows = memberRows(ex, groupId, session);
				const byPerson = new Map(rows.map((r) => [r.personId, r]));
				const out: Planned[] = [];
				for (const e of entries) {
					const cur = byPerson.get(e.personId);
					if (!cur) throw new RepoError('Learner is not in this group.');
					if (cur.status !== null && cur.status === e.status && cur.homeworkDone === e.homeworkDone) continue;
					out.push({
						personId: e.personId,
						before: cur.status
							? { status: cur.status, homeworkDone: cur.homeworkDone, source: cur.source! }
							: null,
						after: { status: e.status, homeworkDone: e.homeworkDone, source: 'manual' }
					});
				}
				return out;
			};

			// Nothing to write: no transaction, no empty session, no audit row
			if (plan(db).length === 0) {
				return { changed: 0, sessionId: findSession(db, groupId, date)?.id ?? null };
			}

			class NoChanges extends Error {}
			let result: { sessionId: string; changes: Planned[] };
			try {
				result = withAudit(
				db,
				actor,
				(r: { sessionId: string; changes: Planned[] }) => ({
					action: 'register.save',
					entityType: 'session',
					entityId: r.sessionId,
					groupId,
					changes: {
						date,
						homeworkChecked: group.type === 'class' && homeworkChecked,
						rows: Object.fromEntries(
							r.changes.map((c) => [
								c.personId,
								diffChanges<Record<string, unknown>>(c.before, c.after)
							])
						)
					}
				}),
				(tx) => {
					const changes = plan(tx);
					// Someone saved the same thing meanwhile: roll back, no audit row
					if (changes.length === 0) throw new NoChanges();
					const { session } = ensureSessionTx(tx, actor, groupId, date, times);
					const updatedAt = new Date().toISOString();
					for (const c of changes) {
						const { status, homeworkDone } = c.after;
						tx
							.insert(attendance)
							.values({
								sessionId: session.id,
								personId: c.personId,
								status,
								source: 'manual',
								homeworkDone,
								timeIn: null,
								updatedBy: actor.id,
								updatedAt
							})
							.onConflictDoUpdate({
								target: [attendance.sessionId, attendance.personId],
								set: { status, source: 'manual', homeworkDone, updatedBy: actor.id, updatedAt }
							})
							.run();
					}
					return { sessionId: session.id, changes };
				}
			);
			} catch (e) {
				if (e instanceof NoChanges) {
					return { changed: 0, sessionId: findSession(db, groupId, date)?.id ?? null };
				}
				throw e;
			}
			return { changed: result.changes.length, sessionId: result.sessionId };
		}
	};
}

export type RegisterRepo = ReturnType<typeof registerRepo>;
export type RegisterView = ReturnType<RegisterRepo['load']>;
