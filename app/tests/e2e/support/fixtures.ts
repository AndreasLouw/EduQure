import { test as base, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import type { SeedManifest } from '../seed';
import { manifestPath, statePath, type Role } from './env';
import { signInWithEmailLink } from './auth';

type TestFixtures = {
	/**
	 * Sign in as this seeded teacher before each test. Test-scoped so it can be
	 * set per describe block; the signed-in state is created once per project
	 * (workers is 1 per project) and reused from disk.
	 */
	role: Role | undefined;
	authFile: string | undefined;
};
type WorkerFixtures = { seed: SeedManifest };

export const test = base.extend<TestFixtures, WorkerFixtures>({
	role: [undefined, { option: true }],
	seed: [
		async ({}, use, workerInfo) => {
			await use(JSON.parse(readFileSync(manifestPath(workerInfo.project.name), 'utf8')) as SeedManifest);
		},
		{ scope: 'worker' }
	],
	authFile: async ({ browser, role, seed }, use, workerInfo) => {
		if (!role) return use(undefined);
		const project = workerInfo.project.name;
		const path = statePath(project, role);
		if (!existsSync(path)) {
			mkdirSync(dirname(path), { recursive: true });
			const context = await browser.newContext({ baseURL: workerInfo.project.use.baseURL });
			const page = await context.newPage();
			await signInWithEmailLink(page, seed.emails[role]);
			await context.storageState({ path });
			await context.close();
		}
		await use(path);
	},
	storageState: async ({ authFile }, use) => {
		await use(authFile ?? { cookies: [], origins: [] });
	}
});

export { expect };
