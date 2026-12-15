import { describe, it, expect } from 'vitest';
import { requestIdFrom } from './request-id';

const TRACE = '105445aa7843bc8bf206b12000100000';

describe('requestIdFrom', () => {
	it('takes the trace id from a Cloud Run header', () => {
		expect(requestIdFrom(`${TRACE}/1;o=1`)).toBe(TRACE);
		expect(requestIdFrom(TRACE)).toBe(TRACE);
	});

	it('generates a UUID when the header is missing or empty', () => {
		expect(requestIdFrom(null)).toMatch(/^[0-9a-f-]{36}$/);
		expect(requestIdFrom('')).toMatch(/^[0-9a-f-]{36}$/);
	});

	it('never passes attacker text or long values into the audit log', () => {
		for (const h of ['x'.repeat(5000), `${'a'.repeat(65)}/1`, '<script>/1', 'abc def/1', `${'a'.repeat(5000)}/1;o=1`]) {
			const id = requestIdFrom(h);
			expect(id).toMatch(/^[0-9a-f-]{36}$/);
			expect(id).not.toContain('script');
		}
	});
});
