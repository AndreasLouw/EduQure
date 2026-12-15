import { defineConfig, devices } from '@playwright/test';
import { baseUrl, serverEnv } from './tests/e2e/support/env';

// Each project has its own production server (`node build`) and its own SQLite
// file; the Firebase Auth emulator is shared. Logic lives in support/env.ts
// because `npm run check` type-checks tests/ but not this file.
const server = (name: string) => ({
	command: 'node build',
	url: baseUrl(name) + '/healthz',
	reuseExistingServer: false,
	timeout: 60_000,
	env: serverEnv(name)
});

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.spec.ts',
	globalSetup: './tests/e2e/global-setup.ts',
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: 2,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
	webServer: {
		command: 'npx firebase emulators:start --only auth --project demo-eduqure',
		url: 'http://127.0.0.1:9099/',
		reuseExistingServer: !process.env.CI,
		timeout: 60_000
	},
	projects: [
		{
			name: 'desktop',
			workers: 1,
			use: { ...devices['Desktop Chrome'], baseURL: baseUrl('desktop') },
			webServer: server('desktop')
		},
		{
			name: 'mobile',
			workers: 1,
			testMatch: /(auth|register|reports)\.spec\.ts/,
			use: { ...devices['Pixel 7'], baseURL: baseUrl('mobile') },
			webServer: server('mobile')
		}
	]
});
