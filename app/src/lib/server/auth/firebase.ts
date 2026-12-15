import { initializeApp, getApps, applicationDefault, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

let app: App | undefined;

const EMULATOR_VARS = ['FIREBASE_AUTH_EMULATOR_HOST', 'PUBLIC_FIREBASE_AUTH_EMULATOR_HOST'] as const;

/**
 * The Auth emulator accepts unsigned tokens, so it must never be configured on
 * Cloud Run (K_SERVICE is set there). Lists variable names only, never values.
 * Empty strings count as unset, like firebase-admin does.
 */
export function assertNoEmulatorOnCloudRun(env: Record<string, string | undefined> = process.env): void {
	if (!env.K_SERVICE) return;
	const set = EMULATOR_VARS.filter((name) => !!env[name]);
	if (set.length) {
		throw new Error(
			`Firebase Auth emulator variables must never be set on Cloud Run: ${set.join(', ')} set while K_SERVICE is set. The emulator accepts unsigned tokens.`
		);
	}
}

// Refuse to start (this module loads with the server hooks) rather than serve with the emulator on
assertNoEmulatorOnCloudRun();

/**
 * Firebase Admin on Cloud Run uses the service's own identity
 * (Application Default Credentials); locally run
 * `gcloud auth application-default login`. Tests use the Auth emulator through
 * `FIREBASE_AUTH_EMULATOR_HOST`, which firebase-admin reads itself.
 */
export function firebaseAuth(projectId: string): Auth {
	assertNoEmulatorOnCloudRun();
	if (!app) {
		app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	}
	return getAuth(app);
}
