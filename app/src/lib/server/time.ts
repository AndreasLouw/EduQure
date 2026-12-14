// SAST is a fixed UTC+02:00 with no daylight saving. Only UTC getters are used
// so results never depend on the host time zone.
const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;

/** SAST calendar date, YYYY-MM-DD */
export function sastDate(d: Date): string {
	return new Date(d.getTime() + SAST_OFFSET_MS).toISOString().slice(0, 10);
}

/** SAST calendar year */
export function sastYear(d: Date): number {
	return Number(sastDate(d).slice(0, 4));
}

/** SAST wall-clock time, HH:MM */
export function sastTime(d: Date): string {
	return new Date(d.getTime() + SAST_OFFSET_MS).toISOString().slice(11, 16);
}

export function isValidDate(s: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
	const [y, m, d] = s.split('-').map(Number);
	const t = new Date(Date.UTC(y, m - 1, d));
	return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** ISO weekday (Monday = 1 ... Sunday = 7) of a SAST calendar date */
export function isoWeekday(date: string): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
	if (!isValidDate(date)) throw new Error(`Invalid date: ${date}`);
	const w = new Date(date + 'T00:00:00Z').getUTCDay();
	return (w === 0 ? 7 : w) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

export function isValidHHMM(s: string): boolean {
	return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

/** Calendar date `n` days after (or before, if negative) `date`. UTC arithmetic, so no DST or host zone. */
export function addDays(date: string, n: number): string {
	if (!isValidDate(date)) throw new Error(`Invalid date: ${date}`);
	const t = new Date(date + 'T00:00:00Z');
	t.setUTCDate(t.getUTCDate() + n);
	return t.toISOString().slice(0, 10);
}
