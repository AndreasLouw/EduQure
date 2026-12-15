import { describe, it, expect } from 'vitest';
import { formatPct, markOf, summarise } from './reports';

describe('formatPct', () => {
	it.each([
		[1, 16, '6.2%'],
		[3, 16, '18.8%'],
		[23, 80, '28.7%'],
		[2, 3, '66.7%'],
		[0, 5, '0.0%'],
		[5, 5, '100.0%'],
		[1, 0, 'N/A'],
		[0, -1, 'N/A']
	])('%i of %i is %s', (p, w, out) => expect(formatPct(p, w)).toBe(out));
});

describe('markOf', () => {
	it('treats a missing row as absent', () => {
		expect(markOf(null)).toBe('absent');
		expect(markOf('excused')).toBe('excused');
	});
});

describe('summarise', () => {
	it('leaves excused out of the denominator', () => {
		expect(summarise(['present', 'excused', 'absent', 'present'])).toEqual({ present: 2, excused: 1, absent: 1, pct: '66.7%' });
	});
	it('gives N/A when everything is excused', () => {
		expect(summarise(['excused', 'excused']).pct).toBe('N/A');
		expect(summarise([]).pct).toBe('N/A');
	});
});
