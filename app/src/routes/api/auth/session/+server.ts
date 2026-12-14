import { error, json, type RequestHandler } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { firebaseAuth } from '$lib/server/auth/firebase';
import { firebaseProjectId, SESSION_COOKIE, SESSION_MAX_AGE_MS } from '$lib/server/auth/config';

/** Firebase only issues session cookies for a sign-in made in the last 5 minutes */
const RECENT_SIGNIN_SECONDS = 5 * 60;

/** Exchange a fresh Firebase ID token for an httpOnly session cookie */
export const POST: RequestHandler = async ({ request, cookies, locals }) => {
	const { ip, requestId } = locals.request;
	const body = await request.json().catch(() => null);
	const idToken = typeof body?.idToken === 'string' ? body.idToken : null;
	if (!idToken) error(400, 'Missing token');

	const auth = firebaseAuth(firebaseProjectId());
	let decoded;
	try {
		decoded = await auth.verifyIdToken(idToken);
	} catch {
		locals.repos.audit.record({ type: 'system', id: 'auth', ip, requestId }, { action: 'auth.signin.failed' });
		error(401, 'Sign-in failed');
	}

	const email = decoded.email?.toLowerCase();
	const teacher = email && decoded.email_verified ? locals.repos.teachers.getActive(email) : undefined;
	if (!email || !teacher) {
		// Record the attempt so repeated probing is visible to admins
		locals.repos.audit.record(
			{ type: 'system', id: 'auth', ip, requestId },
			{ action: 'auth.signin.denied', entityType: 'teacher', entityId: email ?? null }
		);
		error(403, 'This account is not allowed to use EduQure. Ask an admin to add you.');
	}

	if (Date.now() / 1000 - decoded.auth_time > RECENT_SIGNIN_SECONDS) {
		error(401, 'Sign-in expired, please try again');
	}

	const sessionCookie = await auth.createSessionCookie(idToken, { expiresIn: SESSION_MAX_AGE_MS });
	cookies.set(SESSION_COOKIE, sessionCookie, {
		path: '/',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		maxAge: SESSION_MAX_AGE_MS / 1000
	});

	const provider = decoded.firebase?.sign_in_provider ?? null;
	locals.repos.audit.record(
		{ type: 'teacher', id: teacher.email, ip, requestId },
		{ action: 'auth.signin', entityType: 'teacher', entityId: teacher.email, changes: provider ? { provider } : null }
	);
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ cookies, locals }) => {
	if (locals.actor) {
		locals.repos.audit.record(locals.actor, { action: 'auth.signout', entityType: 'teacher', entityId: locals.actor.id });
	}
	cookies.delete(SESSION_COOKIE, { path: '/' });
	return json({ ok: true });
};
