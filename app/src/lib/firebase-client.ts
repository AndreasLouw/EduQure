import { env } from '$env/dynamic/public';
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, inMemoryPersistence, setPersistence, type Auth } from 'firebase/auth';

/**
 * Browser-side Firebase, used only to sign in. The app's real session is the
 * server's httpOnly cookie; the Firebase client session is kept in memory
 * only and dropped right after the cookie is issued.
 */
let app: FirebaseApp | undefined;
let emulatorConnected = false;

export async function clientAuth(): Promise<Auth> {
	if (!app) {
		app =
			getApps()[0] ??
			initializeApp({
				apiKey: env.PUBLIC_FIREBASE_API_KEY,
				authDomain: env.PUBLIC_FIREBASE_AUTH_DOMAIN,
				projectId: env.PUBLIC_FIREBASE_PROJECT_ID
			});
	}
	const auth = getAuth(app);
	// Tests only (browser end-to-end). If this variable ever reached production
	// the real Admin SDK would reject the emulator's unsigned tokens, so it fails
	// closed; the server refuses to start on Cloud Run if the emulator is set.
	// The SDK's warning banner is hidden because it covers the Save bar on mobile.
	if (env.PUBLIC_FIREBASE_AUTH_EMULATOR_HOST && !emulatorConnected) {
		connectAuthEmulator(auth, 'http://' + env.PUBLIC_FIREBASE_AUTH_EMULATOR_HOST, { disableWarnings: true });
		emulatorConnected = true;
	}
	await setPersistence(auth, inMemoryPersistence);
	return auth;
}

/** Hand the Firebase ID token to the server, then forget the client session */
export async function exchangeForSession(auth: Auth): Promise<void> {
	const user = auth.currentUser;
	if (!user) throw new Error('Not signed in');
	const idToken = await user.getIdToken(true);
	const res = await fetch('/api/auth/session', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ idToken })
	});
	await auth.signOut();
	if (!res.ok) {
		const msg = await res.json().catch(() => null);
		throw new Error(msg?.message ?? 'Sign-in failed');
	}
}

const EMAIL_KEY = 'eduqure.signinEmail';

/** Remember the email between "send link" and "open link" on the same device */
export function rememberEmail(email: string | null): void {
	try {
		if (email) localStorage.setItem(EMAIL_KEY, email);
		else localStorage.removeItem(EMAIL_KEY);
	} catch {
		/* storage unavailable: the finish page asks for the email instead */
	}
}

export function recalledEmail(): string | null {
	try {
		return localStorage.getItem(EMAIL_KEY);
	} catch {
		return null;
	}
}
