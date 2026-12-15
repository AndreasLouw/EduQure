import { describe, expect, it } from 'vitest';
import { nthWeekday } from './dates';

describe('nthWeekday', () => {
	it('finds the n-th weekday of a month', () => {
		expect(nthWeekday(2026, 2, 1, 1)).toBe('2026-02-02');
		expect(nthWeekday(2026, 2, 1, 4)).toBe('2026-02-23');
	});
	it('handles an offset of 0 (the 1st is the weekday)', () => {
		expect(nthWeekday(2026, 2, 7, 1)).toBe('2026-02-01');
	});
	it('handles a leap year', () => {
		expect(nthWeekday(2024, 2, 4, 5)).toBe('2024-02-29');
	});
	it('throws when the result falls outside the month', () => {
		expect(() => nthWeekday(2026, 2, 1, 5)).toThrow(RangeError);
		expect(() => nthWeekday(2026, 2, 7, 5)).toThrow(RangeError);
	});
	it('throws on invalid arguments', () => {
		expect(() => nthWeekday(2026, 2, 1, 0)).toThrow(RangeError);
		expect(() => nthWeekday(2026, 13, 1, 1)).toThrow(RangeError);
		expect(() => nthWeekday(2026, 2, 8, 1)).toThrow(RangeError);
	});
});
