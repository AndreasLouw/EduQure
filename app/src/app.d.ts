// See https://svelte.dev/docs/kit/types#app.d.ts
import type { Repos } from '$lib/server/repo';
import type { SessionUser } from '$lib/server/auth/access';
import type { AuditActor } from '$lib/server/audit';

declare global {
	namespace App {
		interface Locals {
			repos: Repos;
			user: SessionUser | null;
			/** The signed-in teacher, or on /api/device/* the authenticated device (set by requireDevice); null otherwise */
			actor: AuditActor | null;
			request: { ip: string | null; requestId: string };
		}
		interface PageData {
			user?: SessionUser | null;
		}
	}
}

export {};
