import { error, redirect, type Handle } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { getRepos } from '$lib/server/context';
import { SESSION_COOKIE, firebaseProjectId } from '$lib/server/auth/config';
import { firebaseAuth } from '$lib/server/auth/firebase';
import { decideAccess, type SessionUser } from '$lib/server/auth/access';

async function resolveUser(cookie: string | undefined): Promise<SessionUser | null> {
	const repos = getRepos();

	// Local development only: act as an allowlisted teacher without Firebase.
	// `dev` is false in every production build, so this can't be enabled there.
	if (dev && env.DEV_AUTH_EMAIL) {
		const t = repos.teachers.getActive(env.DEV_AUTH_EMAIL);
		return t ? { email: t.email, role: t.role, displayName: t.displayName } : null;
	}

	if (!cookie) return null;
	try {
		const decoded = await firebaseAuth(firebaseProjectId()).verifySessionCookie(cookie);
		if (!decoded.email || !decoded.email_verified) return null;
		// Re-checked on every request: deactivating a teacher locks them out at once
		const t = repos.teachers.getActive(decoded.email);
		return t ? { email: t.email, role: t.role, displayName: t.displayName } : null;
	} catch {
		return null;
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	const repos = getRepos();
	const trace = event.request.headers.get('x-cloud-trace-context');
	const requestId = trace ? trace.split('/')[0] : randomUUID();
	let ip: string | null = null;
	try {
		ip = event.getClientAddress();
	} catch {
		ip = null;
	}

	const user = await resolveUser(event.cookies.get(SESSION_COOKIE));
	event.locals.repos = repos;
	event.locals.user = user;
	event.locals.request = { ip, requestId };
	event.locals.actor = user ? { type: 'teacher', id: user.email, ip, requestId } : null;

	const decision = decideAccess(event.url.pathname, user);
	if (!decision.allow) {
		if (decision.redirectTo) redirect(303, decision.redirectTo);
		error(decision.status, decision.status === 401 ? 'Sign in required' : 'Not allowed');
	}

	const response = await resolve(event);

	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'same-origin');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
	if (!dev) response.headers.set('Strict-Transport-Security', 'max-age=31536000');
	// Pages and API responses carry learner data: never cache them
	if (!event.url.pathname.startsWith('/_app/')) {
		response.headers.set('Cache-Control', 'no-store');
	}
	return response;
};
