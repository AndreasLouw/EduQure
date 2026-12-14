// ISO weekday numbering (Monday = 1 ... Sunday = 7), as in schedules.weekday and isoWeekday().
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export const WEEKDAY_NAMES = [
	'Monday',
	'Tuesday',
	'Wednesday',
	'Thursday',
	'Friday',
	'Saturday',
	'Sunday'
] as const;

export function weekdayName(w: number): string {
	return WEEKDAY_NAMES[w - 1];
}

export function isValidWeekday(w: unknown): w is number {
	return Number.isInteger(w) && (w as number) >= 1 && (w as number) <= 7;
}
