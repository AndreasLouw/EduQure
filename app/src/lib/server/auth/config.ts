import { env } from '$env/dynamic/private';

export const SESSION_COOKIE = '__session';
/** Teachers sign in again after 12 hours */
export const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function firebaseProjectId(): string {
	const id = env.FIREBASE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT;
	if (!id) throw new Error('FIREBASE_PROJECT_ID is not set');
	return id;
}
