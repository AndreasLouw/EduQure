import { addDays, isoWeekday } from '../../../src/lib/server/time';

/**
 * The n-th (1-based) given ISO weekday (Mon = 1 ... Sun = 7) of a month, as
 * YYYY-MM-DD. Throws if the month has no such day (e.g. a 5th Monday in
 * February) so a test never silently lands in the next month.
 */
export function nthWeekday(year: number, month: number, weekday: number, n: number): string {
	if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`Invalid month ${month}`);
	if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) throw new RangeError(`Invalid weekday ${weekday}`);
	if (!Number.isInteger(n) || n < 1) throw new RangeError(`Invalid n ${n}`);
	const ym = `${year}-${String(month).padStart(2, '0')}`;
	const first = `${ym}-01`;
	const offset = (weekday - isoWeekday(first) + 7) % 7;
	const result = addDays(first, offset + (n - 1) * 7);
	if (!result.startsWith(ym)) throw new RangeError(`There is no ${n}th weekday ${weekday} in ${ym}`);
	return result;
}
