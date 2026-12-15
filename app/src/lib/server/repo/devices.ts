import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { DB } from '../db';
import { devices } from '../db/schema';
import { NotFoundError, RepoError } from './errors';
import { withAudit, diffChanges, type AuditActor } from '../audit';

export type Device = typeof devices.$inferSelect;
/** What pages may see: never the token hash */
export type DeviceSummary = { id: string; name: string; createdAt: string; revokedAt: string | null };

const MIN_TOKEN_LENGTH = 20;
const MAX_TOKEN_LENGTH = 200;

export function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export function devicesRepo(db: DB) {
	return {
		list(): DeviceSummary[] {
			return db
				.select({ id: devices.id, name: devices.name, createdAt: devices.createdAt, revokedAt: devices.revokedAt })
				.from(devices)
				.orderBy(asc(devices.createdAt), asc(devices.id))
				.all();
		},

		/** Returns the plain token once. Only its sha256 is stored, and it is never audited. */
		create(actor: AuditActor, input: { name: string }): { device: DeviceSummary; token: string } {
			const name = (input.name ?? '').trim();
			if (!name || name.length > 100) throw new RepoError('Give the device a name of 1 to 100 characters.');
			const id = randomUUID();
			const token = randomBytes(32).toString('base64url');
			const row = withAudit(
				db,
				actor,
				{
					action: 'device.create',
					entityType: 'device',
					entityId: id,
					changes: diffChanges(null, { name })
				},
				(tx) => tx.insert(devices).values({ id, name, tokenHash: hashToken(token) }).returning().get()
			);
			return {
				device: { id: row.id, name: row.name, createdAt: row.createdAt, revokedAt: row.revokedAt },
				token
			};
		},

		revoke(actor: AuditActor, id: string): void {
			const current = db.select().from(devices).where(eq(devices.id, id)).get();
			if (!current) throw new NotFoundError('Device not found.');
			if (current.revokedAt) return;
			withAudit(
				db,
				actor,
				{ action: 'device.revoke', entityType: 'device', entityId: id },
				(tx) => tx.update(devices).set({ revokedAt: new Date().toISOString() }).where(eq(devices.id, id)).run()
			);
		},

		/** Read only. null for an unknown, malformed or revoked token. */
		authenticate(token: string): { id: string; name: string } | null {
			if (typeof token !== 'string' || token.length < MIN_TOKEN_LENGTH || token.length > MAX_TOKEN_LENGTH) return null;
			return (
				db
					.select({ id: devices.id, name: devices.name })
					.from(devices)
					.where(and(eq(devices.tokenHash, hashToken(token)), isNull(devices.revokedAt)))
					.get() ?? null
			);
		}
	};
}

export type DevicesRepo = ReturnType<typeof devicesRepo>;
