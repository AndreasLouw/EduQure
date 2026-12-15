import { resolve } from 'node:path';

export const PROJECT_ID = 'demo-eduqure';
export const EMULATOR_HOST = '127.0.0.1:9099';
export const PORTS = { desktop: 4311, mobile: 4312 } as const;
export type ProjectName = keyof typeof PORTS;
export const PROJECT_NAMES = Object.keys(PORTS) as ProjectName[];
export type Role = 'admin' | 'teacher' | 'teacher2';

/** app/ (this file is app/tests/e2e/support/env.ts). Absolute so the cwd never matters. */
export const APP_DIR = resolve(import.meta.dirname, '../../..');
export const E2E_DIR = resolve(APP_DIR, '.e2e');

export function baseUrl(project: string): string {
	return `http://localhost:${PORTS[project as ProjectName]}`;
}
export function dbPath(project: string): string {
	return resolve(E2E_DIR, `${project}.db`);
}
export function manifestPath(project: string): string {
	return resolve(E2E_DIR, `${project}.json`);
}
export function statePath(project: string, role: string): string {
	return resolve(E2E_DIR, 'state', `${project}-${role}.json`);
}

/** Environment for `node build`. No BOOTSTRAP_ADMIN_EMAILS (the seed adds the admin) and no K_SERVICE. */
export function serverEnv(project: string): Record<string, string> {
	return {
		PORT: String(PORTS[project as ProjectName]),
		ORIGIN: baseUrl(project),
		DATABASE_PATH: dbPath(project),
		FIREBASE_PROJECT_ID: PROJECT_ID,
		PUBLIC_FIREBASE_PROJECT_ID: PROJECT_ID,
		PUBLIC_FIREBASE_API_KEY: 'fake-api-key',
		PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT_ID}.firebaseapp.com`,
		FIREBASE_AUTH_EMULATOR_HOST: EMULATOR_HOST,
		PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: EMULATOR_HOST
	};
}
