import { addDays, isoWeekday } from '../../../src/lib/server/time';

/** The n-th (1-based) given ISO weekday (Mon = 1 ... Sun = 7) of a month, as YYYY-MM-DD */
export function nthWeekday(year: number, month: number, weekday: number, n: number): string {
	const first = `${year}-${String(month).padStart(2, '0')}-01`;
	const offset = (weekday - isoWeekday(first) + 7) % 7;
	return addDays(first, offset + (n - 1) * 7);
}
