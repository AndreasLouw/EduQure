import type { Role } from '../repo/teachers';

export interface SessionUser {
	email: string;
	role: Role;
	displayName: string | null;
}

export type AccessDecision =
	| { allow: true }
	| { allow: false; status: 401 | 403; redirectTo?: string };

/** Reachable without a teacher session */
const PUBLIC_PREFIXES = ['/login', '/api/auth/session', '/healthz'];
/** Device API authenticates with its own bearer token (Phase 4) */
const DEVICE_PREFIXES = ['/api/device'];
const ADMIN_PREFIXES = ['/admin'];

function matches(pathname: string, prefixes: string[]): boolean {
	return prefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

/**
 * Pure access rule used by hooks.server.ts, kept separate so it is tested
 * directly. Anything not explicitly public needs a signed-in teacher.
 */
export function decideAccess(pathname: string, user: SessionUser | null): AccessDecision {
	if (matches(pathname, PUBLIC_PREFIXES) || matches(pathname, DEVICE_PREFIXES)) return { allow: true };

	const isApi = pathname.startsWith('/api/');
	if (!user) {
		return isApi
			? { allow: false, status: 401 }
			: { allow: false, status: 401, redirectTo: `/login?next=${encodeURIComponent(pathname)}` };
	}
	if (matches(pathname, ADMIN_PREFIXES) && user.role !== 'admin') return { allow: false, status: 403 };
	return { allow: true };
}

/** Only allow same-site relative redirects after sign-in */
export function safeNext(next: string | null | undefined): string {
	if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
	return next;
}
