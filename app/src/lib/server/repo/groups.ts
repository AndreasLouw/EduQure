import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DB } from '../db';
import { groups, groupTeachers, memberships, people, schedules, teachers } from '../db/schema';
import { withAudit, diffChanges, type AuditActor } from '../audit';
import { isValidHHMM } from '../time';
import { isValidWeekday, weekdayName } from '../../weekdays';
import { NotFoundError, RepoError } from './errors';
import { normaliseEmail, type Role } from './teachers';

export type Group = typeof groups.$inferSelect;
export type GroupType = Group['type'];
export type GroupSummary = Group & { memberCount: number };
export type Schedule = typeof schedules.$inferSelect;
/** No tag UID, so it can go to a page */
export type Member = { id: string; name: string; surname: string; grade: number | null; active: boolean };
/** `SessionUser` satisfies this */
export type Viewer = { email: string; role: Role };

const MAX_NAME = 100;
const YEAR_MIN = 2020;
const YEAR_MAX = 2100;

function validateGroup(v: { type: unknown; name: unknown; year: unknown }): {
	type: GroupType;
	name: string;
	year: number;
} {
	if (v.type !== 'choir' && v.type !== 'class') throw new RepoError('Choose choir or class.');
	const name = validName(v.name);
	if (!Number.isInteger(v.year) || (v.year as number) < YEAR_MIN || (v.year as number) > YEAR_MAX) {
		throw new RepoError(`Enter a year from ${YEAR_MIN} to ${YEAR_MAX}.`);
	}
	return { type: v.type, name, year: v.year as number };
}

function validName(raw: unknown): string {
	const name = typeof raw === 'string' ? raw.trim() : '';
	if (!name) throw new RepoError('Enter a group name.');
	if (name.length > MAX_NAME) throw new RepoError(`The name can be at most ${MAX_NAME} characters.`);
	return name;
}

export function groupsRepo(db: DB) {
	type Ex = Pick<DB, 'select'>;

	function get(id: string): Group | undefined {
		return db.select().from(groups).where(eq(groups.id, id)).get();
	}

	function mustGet(id: string): Group {
		const g = get(id);
		if (!g) throw new NotFoundError('Group not found.');
		return g;
	}

	const summaryCols = {
		id: groups.id,
		type: groups.type,
		name: groups.name,
		year: groups.year,
		createdAt: groups.createdAt,
		memberCount: sql<number>`(select count(*) from memberships m where m.group_id = ${groups.id})`
	};
	const order = [desc(groups.year), asc(groups.type), asc(groups.name)] as const;

	function duplicate(ex: Ex, v: { type: GroupType; name: string; year: number }, exceptId?: string) {
		const found = ex
			.select({ id: groups.id })
			.from(groups)
			.where(and(eq(groups.type, v.type), eq(groups.name, v.name), eq(groups.year, v.year)))
			.all()
			.some((r) => r.id !== exceptId);
		if (found) {
			throw new RepoError(`A ${v.type} group called "${v.name}" already exists for ${v.year}.`);
		}
	}

	function isMember(ex: Ex, groupId: string, personId: string): boolean {
		return !!ex
			.select({ p: memberships.personId })
			.from(memberships)
			.where(and(eq(memberships.groupId, groupId), eq(memberships.personId, personId)))
			.get();
	}

	function isAssigned(ex: Ex, groupId: string, email: string): boolean {
		return !!ex
			.select({ e: groupTeachers.teacherEmail })
			.from(groupTeachers)
			.where(and(eq(groupTeachers.groupId, groupId), eq(groupTeachers.teacherEmail, email)))
			.get();
	}

	function list(): GroupSummary[] {
		return db
			.select(summaryCols)
			.from(groups)
			.orderBy(...order)
			.all();
	}

	return {
		get,
		mustGet,
		list,

		listForViewer(viewer: Viewer): GroupSummary[] {
			if (viewer.role === 'admin') return list();
			return db
				.select(summaryCols)
				.from(groups)
				.innerJoin(
					groupTeachers,
					and(
						eq(groupTeachers.groupId, groups.id),
						eq(groupTeachers.teacherEmail, normaliseEmail(viewer.email))
					)
				)
				.orderBy(...order)
				.all();
		},

		canAccess(viewer: Viewer, groupId: string): boolean {
			if (viewer.role === 'admin') return !!get(groupId);
			return isAssigned(db, groupId, normaliseEmail(viewer.email));
		},

		forPerson(personId: string): Group[] {
			return db
				.select({
					id: groups.id,
					type: groups.type,
					name: groups.name,
					year: groups.year,
					createdAt: groups.createdAt
				})
				.from(groups)
				.innerJoin(memberships, eq(memberships.groupId, groups.id))
				.where(eq(memberships.personId, personId))
				.orderBy(...order)
				.all();
		},

		create(actor: AuditActor, input: { type: unknown; name: unknown; year: unknown }): Group {
			const v = validateGroup(input);
			const id = randomUUID();
			return withAudit(
				db,
				actor,
				{
					action: 'group.create',
					entityType: 'group',
					entityId: id,
					groupId: id,
					changes: diffChanges(null, v)
				},
				(tx) => {
					duplicate(tx, v);
					return tx.insert(groups).values({ id, ...v }).returning().get();
				}
			);
		},

		rename(actor: AuditActor, id: string, rawName: string): Group {
			const current = mustGet(id);
			const name = validName(rawName);
			if (name === current.name) return current;
			return withAudit(
				db,
				actor,
				{
					action: 'group.rename',
					entityType: 'group',
					entityId: id,
					groupId: id,
					changes: diffChanges({ name: current.name }, { name })
				},
				(tx) => {
					duplicate(tx, { type: current.type, name, year: current.year }, id);
					return tx.update(groups).set({ name }).where(eq(groups.id, id)).returning().get();
				}
			);
		},

		// Memberships

		members(groupId: string, { activeOnly = false }: { activeOnly?: boolean } = {}): Member[] {
			return db
				.select({
					id: people.id,
					name: people.name,
					surname: people.surname,
					grade: people.grade,
					active: people.active
				})
				.from(memberships)
				.innerJoin(people, eq(people.id, memberships.personId))
				.where(activeOnly ? and(eq(memberships.groupId, groupId), eq(people.active, true)) : eq(memberships.groupId, groupId))
				.orderBy(asc(people.surname), asc(people.name))
				.all();
		},

		addMembers(actor: AuditActor, groupId: string, personIds: string[]): { added: number } {
			mustGet(groupId);
			const ids = [...new Set(personIds)];
			if (ids.length === 0) throw new RepoError('Choose at least one learner.');

			const check = (ex: Ex): string[] => {
				const found = ex.select().from(people).where(inArray(people.id, ids)).all();
				if (found.length !== ids.length) throw new RepoError('Learner not found.');
				if (found.some((p) => !p.active)) {
					throw new RepoError('Only active learners can be added to a group.');
				}
				return ids.filter((id) => !isMember(ex, groupId, id));
			};
			// Nothing to write: skip the transaction so no empty audit row appears
			if (check(db).length === 0) return { added: 0 };

			const { added } = withAudit(
				db,
				actor,
				(r: { added: string[] }) => ({
					action: 'membership.add',
					entityType: 'group',
					entityId: groupId,
					groupId,
					changes: { personIds: r.added }
				}),
				(tx) => {
					const toAdd = check(tx);
					for (const personId of toAdd) tx.insert(memberships).values({ groupId, personId }).run();
					return { added: toAdd };
				}
			);
			return { added: added.length };
		},

		removeMember(actor: AuditActor, groupId: string, personId: string): void {
			mustGet(groupId);
			if (!isMember(db, groupId, personId)) return;
			// Attendance stays: it has no link to memberships
			withAudit(
				db,
				actor,
				{
					action: 'membership.remove',
					entityType: 'group',
					entityId: groupId,
					groupId,
					changes: { personId }
				},
				(tx) => {
					tx
						.delete(memberships)
						.where(and(eq(memberships.groupId, groupId), eq(memberships.personId, personId)))
						.run();
				}
			);
		},

		// Group teachers

		teachersFor(groupId: string): { email: string; displayName: string | null; active: boolean }[] {
			return db
				.select({ email: teachers.email, displayName: teachers.displayName, active: teachers.active })
				.from(groupTeachers)
				.innerJoin(teachers, eq(teachers.email, groupTeachers.teacherEmail))
				.where(eq(groupTeachers.groupId, groupId))
				.orderBy(asc(teachers.email))
				.all();
		},

		assignTeacher(actor: AuditActor, groupId: string, rawEmail: string): void {
			mustGet(groupId);
			const email = normaliseEmail(rawEmail);
			const t = db.select().from(teachers).where(eq(teachers.email, email)).get();
			if (!t || !t.active) throw new RepoError('Choose an active teacher.');
			if (isAssigned(db, groupId, email)) return;
			withAudit(
				db,
				actor,
				{
					action: 'group.teacher.add',
					entityType: 'group',
					entityId: groupId,
					groupId,
					changes: { teacherEmail: email }
				},
				(tx) => {
					tx.insert(groupTeachers).values({ groupId, teacherEmail: email }).run();
				}
			);
		},

		unassignTeacher(actor: AuditActor, groupId: string, rawEmail: string): void {
			const email = normaliseEmail(rawEmail);
			if (!isAssigned(db, groupId, email)) return;
			withAudit(
				db,
				actor,
				{
					action: 'group.teacher.remove',
					entityType: 'group',
					entityId: groupId,
					groupId,
					changes: { teacherEmail: email }
				},
				(tx) => {
					tx
						.delete(groupTeachers)
						.where(and(eq(groupTeachers.groupId, groupId), eq(groupTeachers.teacherEmail, email)))
						.run();
				}
			);
		},

		// Schedules

		schedulesFor(groupId: string): Schedule[] {
			return db.select().from(schedules).where(eq(schedules.groupId, groupId)).orderBy(asc(schedules.weekday)).all();
		},

		addSchedule(
			actor: AuditActor,
			groupId: string,
			input: { weekday: unknown; startsAt: string; endsAt: string }
		): Schedule {
			mustGet(groupId);
			const { weekday, startsAt, endsAt } = input;
			if (!isValidWeekday(weekday)) throw new RepoError('Choose a weekday.');
			if (!isValidHHMM(startsAt) || !isValidHHMM(endsAt)) throw new RepoError('Times must be HH:MM.');
			if (endsAt <= startsAt) throw new RepoError('The end time must be after the start time.');
			const id = randomUUID();
			return withAudit(
				db,
				actor,
				{
					action: 'schedule.add',
					entityType: 'schedule',
					entityId: id,
					groupId,
					changes: diffChanges(null, { weekday, startsAt, endsAt })
				},
				(tx) => {
					const existing = tx
						.select({ id: schedules.id })
						.from(schedules)
						.where(and(eq(schedules.groupId, groupId), eq(schedules.weekday, weekday)))
						.get();
					if (existing) {
						throw new RepoError(`This group already has a schedule on ${weekdayName(weekday)}. Remove it first.`);
					}
					return tx.insert(schedules).values({ id, groupId, weekday, startsAt, endsAt }).returning().get();
				}
			);
		},

		removeSchedule(actor: AuditActor, groupId: string, scheduleId: string): void {
			const s = db
				.select()
				.from(schedules)
				.where(and(eq(schedules.id, scheduleId), eq(schedules.groupId, groupId)))
				.get();
			if (!s) throw new NotFoundError('Schedule not found.');
			withAudit(
				db,
				actor,
				{
					action: 'schedule.remove',
					entityType: 'schedule',
					entityId: scheduleId,
					groupId,
					changes: diffChanges<Record<string, unknown>>(
						{ weekday: s.weekday, startsAt: s.startsAt, endsAt: s.endsAt },
						{ weekday: null, startsAt: null, endsAt: null }
					)
				},
				(tx) => {
					tx.delete(schedules).where(eq(schedules.id, scheduleId)).run();
				}
			);
		}
	};
}

export type GroupsRepo = ReturnType<typeof groupsRepo>;
