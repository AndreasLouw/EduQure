import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS module without types
import { activeWindow, sastParts } from './deploy-guard.mjs';

// SAST is UTC+2 all year (no daylight saving)
const sast = (iso: string) => new Date(`${iso}+02:00`);

describe('deploy guard', () => {
	it('converts to SAST weekday and time', () => {
		expect(sastParts(sast('2026-11-26T07:15:00'))).toEqual({ weekday: 4, time: '07:15' });
	});

	it('blocks weekday mornings', () => {
		expect(activeWindow(sast('2026-11-23T06:30:00'))?.label).toMatch(/morning/); // Monday
		expect(activeWindow(sast('2026-11-27T08:59:00'))?.label).toMatch(/morning/); // Friday
	});

	it('blocks Thursday evening practice', () => {
		expect(activeWindow(sast('2026-11-26T17:30:00'))?.label).toMatch(/choir/);
	});

	it('allows other times', () => {
		expect(activeWindow(sast('2026-11-23T09:00:00'))).toBeNull(); // Monday, window just ended
		expect(activeWindow(sast('2026-11-25T17:30:00'))).toBeNull(); // Wednesday evening
		expect(activeWindow(sast('2026-11-28T07:00:00'))).toBeNull(); // Saturday morning
	});
});
