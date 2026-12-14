import { and, asc, eq, sql } from 'drizzle-orm';
import type { DB } from '../db';
import { teachers } from '../db/schema';
import { RepoError } from './errors';
import { withAudit, diffChanges, type AuditActor } from '../audit';

export type Role = 'admin' | 'teacher';
export type Teacher = typeof teachers.$inferSelect;

export { RepoError } from './errors';

export function normaliseEmail(email: string): string {
	return email.trim().toLowerCase();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function teachersRepo(db: DB) {
	function get(email: string): Teacher | undefined {
		return db.select().from(teachers).where(eq(teachers.email, normaliseEmail(email))).get();
	}

	function countActiveAdmins(): number {
		const row = db
			.select({ n: sql<number>`count(*)` })
			.from(teachers)
			.where(and(eq(teachers.role, 'admin'), eq(teachers.active, true)))
			.get();
		return row?.n ?? 0;
	}

	return {
		get,

		/** The signed-in teacher, or undefined if not on the allowlist / deactivated */
		getActive(email: string): Teacher | undefined {
			return db
				.select()
				.from(teachers)
				.where(and(eq(teachers.email, normaliseEmail(email)), eq(teachers.active, true)))
				.get();
		},

		list(): Teacher[] {
			return db.select().from(teachers).orderBy(asc(teachers.email)).all();
		},

		countActiveAdmins,

		add(actor: AuditActor, input: { email: string; role: Role; displayName?: string | null }): Teacher {
			const email = normaliseEmail(input.email);
			if (!EMAIL_RE.test(email)) throw new RepoError('Enter a valid email address.');
			if (get(email)) throw new RepoError('That email is already on the list.');

			return withAudit(
				db,
				actor,
				{
					action: 'teacher.add',
					entityType: 'teacher',
					entityId: email,
					changes: diffChanges(null, { role: input.role, displayName: input.displayName ?? null }, ['displayName'])
				},
				(tx) =>
					tx
						.insert(teachers)
						.values({ email, role: input.role, displayName: input.displayName?.trim() || null })
						.returning()
						.get()
			);
		},

		update(
			actor: AuditActor,
			email: string,
			patch: { role?: Role; active?: boolean; displayName?: string | null }
		): Teacher {
			const current = get(email);
			if (!current) throw new RepoError('Teacher not found.');

			const next = {
				role: patch.role ?? current.role,
				active: patch.active ?? current.active,
				displayName: patch.displayName === undefined ? current.displayName : patch.displayName?.trim() || null
			};

			// Never lock everyone out: keep at least one active admin
			const losesAdmin = current.role === 'admin' && current.active && (next.role !== 'admin' || !next.active);
			if (losesAdmin && countActiveAdmins() <= 1) {
				throw new RepoError('There must always be at least one active admin.');
			}

			const changes = diffChanges(current, next, ['displayName']);
			if (!changes) return current;

			return withAudit(
				db,
				actor,
				{ action: 'teacher.update', entityType: 'teacher', entityId: current.email, changes },
				(tx) =>
					tx
						.update(teachers)
						.set({ ...next, updatedAt: new Date().toISOString() })
						.where(eq(teachers.email, current.email))
						.returning()
						.get()
			);
		},

		/**
		 * First start only: if there is no admin yet, add the given emails as
		 * admins (BOOTSTRAP_ADMIN_EMAILS). Recorded as a system action.
		 */
		bootstrapAdmins(emails: string[]): number {
			if (countActiveAdmins() > 0) return 0;
			let added = 0;
			for (const raw of emails) {
				const email = normaliseEmail(raw);
				if (!email || !EMAIL_RE.test(email) || get(email)) continue;
				withAudit(
					db,
					{ type: 'system', id: 'bootstrap' },
					{ action: 'teacher.add', entityType: 'teacher', entityId: email, changes: { role: [null, 'admin'] } },
					(tx) => tx.insert(teachers).values({ email, role: 'admin' }).run()
				);
				added++;
			}
			return added;
		}
	};
}

export type TeachersRepo = ReturnType<typeof teachersRepo>;
