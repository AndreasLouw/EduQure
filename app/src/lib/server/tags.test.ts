import { describe, it, expect } from 'vitest';
import { normaliseTagUid } from './tags';
import { RepoError } from './repo/errors';

describe('normaliseTagUid', () => {
	it('normalises separators and case', () => {
		expect(normaliseTagUid(' 04:a1-b2 c3:d4:e5:f6 ')).toBe('04A1B2C3D4E5F6');
	});
	it('treats empty as no tag', () => {
		for (const v of ['', '   ', null, undefined]) expect(normaliseTagUid(v)).toBeNull();
	});
	it('rejects bad tags', () => {
		for (const bad of ['XYZ12345', 'A'.repeat(7), 'A'.repeat(21)]) {
			expect(() => normaliseTagUid(bad)).toThrow(RepoError);
		}
	});
});
