import { initializeApp, getApps, applicationDefault, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

let app: App | undefined;

/**
 * Firebase Admin on Cloud Run uses the service's own identity
 * (Application Default Credentials); locally run
 * `gcloud auth application-default login`.
 */
export function firebaseAuth(projectId: string): Auth {
	if (!app) {
		app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	}
	return getAuth(app);
}
