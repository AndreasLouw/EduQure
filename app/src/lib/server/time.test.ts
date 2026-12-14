import { describe, it, expect } from 'vitest';
import { sastDate, sastTime, isValidDate, isoWeekday, isValidHHMM, addDays, sastYear } from './time';

describe('time helpers', () => {
	it('converts to SAST date and time', () => {
		expect(sastDate(new Date('2026-03-01T22:30:00Z'))).toBe('2026-03-02');
		expect(sastTime(new Date('2026-03-01T14:05:00Z'))).toBe('16:05');
		expect(sastTime(new Date('2026-03-01T21:59:00Z'))).toBe('23:59');
		expect(sastTime(new Date('2026-03-01T22:00:00Z'))).toBe('00:00');
		expect(sastDate(new Date('2026-03-01T22:00:00Z'))).toBe('2026-03-02');
	});
	it('gives the ISO weekday', () => {
		expect(isoWeekday('2026-03-02')).toBe(1);
		expect(isoWeekday('2026-03-08')).toBe(7);
		expect(() => isoWeekday('2026-02-30')).toThrow();
	});
	it('validates dates', () => {
		expect(isValidDate('2026-03-02')).toBe(true);
		for (const bad of ['2026-02-30', '2026-2-3', '']) expect(isValidDate(bad)).toBe(false);
	});
	it('validates HH:MM', () => {
		for (const ok of ['00:00', '23:59']) expect(isValidHHMM(ok)).toBe(true);
		for (const bad of ['24:00', '7:30', '12:60']) expect(isValidHHMM(bad)).toBe(false);
	});
});

describe('addDays', () => {
	it('crosses month, year and leap-day boundaries', () => {
		expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
		expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
		expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
		expect(addDays('2026-03-10', -28)).toBe('2026-02-10');
	});
	it('throws on an invalid date', () => {
		expect(() => addDays('2026-02-30', 1)).toThrow();
	});
});

describe('sastYear', () => {
	it('rolls over at SAST midnight, not UTC', () => {
		expect(sastYear(new Date('2026-12-31T21:59:59Z'))).toBe(2026);
		expect(sastYear(new Date('2026-12-31T22:00:00Z'))).toBe(2027);
	});
});
