import { randomUUID } from 'node:crypto';
import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import type { DB } from '../db';
import { attendance, memberships, people, scans } from '../db/schema';
import { withAudit, diffChanges, type AuditActor } from '../audit';
import { GRADE_RANGE, isValidGrade } from '../../grades';
import { normaliseTagUid } from '../tags';
import { NotFoundError, RepoError, TagInUseError } from './errors';

export type Person = typeof people.$inferSelect;

/** Fields whose values never go into the audit log, only their names. */
export const PERSONAL = ['name', 'surname', 'grade', 'tagUid'] as const;

const MAX_NAME = 100;

function validate(v: { name: string; surname: string; grade: unknown }): { name: string; surname: string; grade: number } {
	const name = (v.name ?? '').trim();
	const surname = (v.surname ?? '').trim();
	if (!name) throw new RepoError('Enter a first name.');
	if (!surname) throw new RepoError('Enter a surname.');
	if (name.length > MAX_NAME || surname.length > MAX_NAME) {
		throw new RepoError(`Names can be at most ${MAX_NAME} characters.`);
	}
	if (!isValidGrade(v.grade)) {
		throw new RepoError(`Choose a grade from ${GRADE_RANGE.min} to ${GRADE_RANGE.max}.`);
	}
	return { name, surname, grade: v.grade };
}

export function peopleRepo(db: DB) {
	function get(id: string): Person | undefined {
		return db.select().from(people).where(eq(people.id, id)).get();
	}

	function holderOf(ex: Pick<DB, 'select'>, tag: string): Person | undefined {
		return ex.select().from(people).where(eq(people.tagUid, tag)).get();
	}

	function mustGet(id: string): Person {
		const p = get(id);
		if (!p) throw new NotFoundError('Learner not found.');
		return p;
	}

	return {
		get,

		list({ active, q }: { active?: boolean; q?: string } = {}): Person[] {
			const conds: SQL[] = [];
			if (active !== undefined) conds.push(eq(people.active, active));
			const term = q?.trim().toLowerCase();
			if (term) {
				// % and _ typed by the user are matched literally
				const pat = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
				const m = (expr: SQL) => sql`lower(${expr}) like ${pat} escape '\\'`;
				conds.push(
					or(
						m(sql`${people.name}`),
						m(sql`${people.surname}`),
						m(sql`${people.name} || ' ' || ${people.surname}`)
					)!
				);
			}
			return db
				.select()
				.from(people)
				.where(conds.length ? and(...conds) : undefined)
				.orderBy(asc(people.surname), asc(people.name))
				.all();
		},

		add(actor: AuditActor, input: { name: string; surname: string; grade: number; tagUid?: string | null }): Person {
			const v = validate(input);
			const tagUid = normaliseTagUid(input.tagUid);
			if (tagUid) {
				const holder = holderOf(db, tagUid);
				if (holder) throw new TagInUseError(holder.id);
			}
			const id = randomUUID();
			return withAudit(
				db,
				actor,
				{
					action: 'person.add',
					entityType: 'person',
					entityId: id,
					changes: diffChanges(null, { ...v, tagUid, active: true }, PERSONAL)
				},
				(tx) => tx.insert(people).values({ id, ...v, tagUid }).returning().get()
			);
		},

		update(
			actor: AuditActor,
			id: string,
			patch: { name?: string; surname?: string; grade?: number; active?: boolean }
		): Person {
			const current = mustGet(id);
			const v = validate({
				name: patch.name ?? current.name,
				surname: patch.surname ?? current.surname,
				grade: patch.grade === undefined ? current.grade : patch.grade
			});
			const next = { ...v, active: patch.active ?? current.active };
			const changes = diffChanges(current, next, PERSONAL);
			if (!changes) return current;
			return withAudit(
				db,
				actor,
				{ action: 'person.update', entityType: 'person', entityId: id, changes },
				(tx) =>
					tx
						.update(people)
						.set({ ...next, updatedAt: new Date().toISOString() })
						.where(eq(people.id, id))
						.returning()
						.get()
			);
		},

		assignTag(actor: AuditActor, id: string, rawTag: string, { move = false }: { move?: boolean } = {}): Person {
			const current = mustGet(id);
			const tag = normaliseTagUid(rawTag);
			if (!tag) throw new RepoError('Enter a tag ID.');
			if (current.tagUid === tag) return current;

			return withAudit(
				db,
				actor,
				(r: { person: Person; fromPersonId: string | null }) =>
					r.fromPersonId
						? {
								action: 'person.tag.move',
								entityType: 'person',
								entityId: id,
								changes: { fromPersonId: r.fromPersonId, redacted: ['tagUid'] }
							}
						: {
								action: 'person.tag.assign',
								entityType: 'person',
								entityId: id,
								changes: { redacted: ['tagUid'] }
							},
				(tx) => {
					const now = new Date().toISOString();
					const holder = holderOf(tx, tag);
					if (holder && !move) throw new TagInUseError(holder.id);
					// The unique index needs the old holder cleared first
					if (holder) tx.update(people).set({ tagUid: null, updatedAt: now }).where(eq(people.id, holder.id)).run();
					const person = tx
						.update(people)
						.set({ tagUid: tag, updatedAt: now })
						.where(eq(people.id, id))
						.returning()
						.get();
					return { person, fromPersonId: holder?.id ?? null };
				}
			).person;
		},

		clearTag(actor: AuditActor, id: string): Person {
			const current = mustGet(id);
			if (!current.tagUid) return current;
			return withAudit(
				db,
				actor,
				{ action: 'person.tag.clear', entityType: 'person', entityId: id, changes: { redacted: ['tagUid'] } },
				(tx) =>
					tx
						.update(people)
						.set({ tagUid: null, updatedAt: new Date().toISOString() })
						.where(eq(people.id, id))
						.returning()
						.get()
			);
		},

		/**
		 * Permanently delete a learner with their memberships, attendance and
		 * linked scans. The audit log keeps counts and the person id only.
		 */
		erase(actor: AuditActor, id: string): { attendance: number; memberships: number; scans: number } {
			mustGet(id);
			return withAudit(
				db,
				actor,
				(r) => ({ action: 'person.erase', entityType: 'person', entityId: id, changes: { ...r } }),
				(tx) => {
					const count = (table: typeof attendance | typeof memberships) =>
						tx
							.select({ n: sql<number>`count(*)` })
							.from(table)
							.where(eq(table.personId, id))
							.get()?.n ?? 0;
					const att = count(attendance);
					const mem = count(memberships);
					// Before the person row goes: the scans FK is SET NULL and would orphan them
					const sc = tx.delete(scans).where(eq(scans.personId, id)).run().changes;
					tx.delete(people).where(eq(people.id, id)).run();
					return { attendance: att, memberships: mem, scans: sc };
				}
			);
		}
	};
}

export type PeopleRepo = ReturnType<typeof peopleRepo>;
