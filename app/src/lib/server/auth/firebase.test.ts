import { describe, it, expect, afterEach, vi } from 'vitest';
import { assertNoEmulatorOnCloudRun } from './firebase';

const HOST = '127.0.0.1:9099';

describe('assertNoEmulatorOnCloudRun', () => {
	it('throws when the server emulator variable is set on Cloud Run', () => {
		expect(() => assertNoEmulatorOnCloudRun({ K_SERVICE: 'eduqure', FIREBASE_AUTH_EMULATOR_HOST: HOST })).toThrow(
			/FIREBASE_AUTH_EMULATOR_HOST/
		);
	});

	it('throws when the public emulator variable is set on Cloud Run', () => {
		expect(() =>
			assertNoEmulatorOnCloudRun({ K_SERVICE: 'eduqure', PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: HOST })
		).toThrow(/PUBLIC_FIREBASE_AUTH_EMULATOR_HOST/);
	});

	it('names both variables when both are set', () => {
		let message = '';
		try {
			assertNoEmulatorOnCloudRun({
				K_SERVICE: 'eduqure',
				FIREBASE_AUTH_EMULATOR_HOST: HOST,
				PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: HOST
			});
		} catch (e) {
			message = (e as Error).message;
		}
		expect(message).toMatch(/\bFIREBASE_AUTH_EMULATOR_HOST\b/);
		expect(message).toContain('PUBLIC_FIREBASE_AUTH_EMULATOR_HOST');
	});

	it('does not throw on Cloud Run without the emulator', () => {
		expect(() => assertNoEmulatorOnCloudRun({ K_SERVICE: 'eduqure' })).not.toThrow();
	});

	it('does not throw off Cloud Run (tests and local dev)', () => {
		expect(() => assertNoEmulatorOnCloudRun({ FIREBASE_AUTH_EMULATOR_HOST: HOST })).not.toThrow();
	});

	it('treats an empty value as unset', () => {
		expect(() => assertNoEmulatorOnCloudRun({ K_SERVICE: 'eduqure', FIREBASE_AUTH_EMULATOR_HOST: '' })).not.toThrow();
	});

	it('never prints the value', () => {
		let message = '';
		try {
			assertNoEmulatorOnCloudRun({ K_SERVICE: 'eduqure', FIREBASE_AUTH_EMULATOR_HOST: HOST });
		} catch (e) {
			message = (e as Error).message;
		}
		expect(message).not.toContain(HOST);
	});
});

describe('start-up wiring', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	it('the module refuses to load on Cloud Run with the emulator set', async () => {
		vi.stubEnv('K_SERVICE', 'eduqure');
		vi.stubEnv('FIREBASE_AUTH_EMULATOR_HOST', HOST);
		vi.resetModules();
		await expect(import('./firebase')).rejects.toThrow(/K_SERVICE/);
	});

	it('the module loads with only the emulator variable set', async () => {
		vi.stubEnv('K_SERVICE', '');
		vi.stubEnv('FIREBASE_AUTH_EMULATOR_HOST', HOST);
		vi.resetModules();
		await expect(import('./firebase')).resolves.toBeTruthy();
	});
});
