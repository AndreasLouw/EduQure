export type Mark = 'present' | 'excused' | 'absent';

/** No attendance row means absent (v1: no record is a cross). */
export function markOf(status: Mark | null): Mark {
	return status ?? 'absent';
}

export const YEARLY_SYMBOL: Record<Mark, string> = { present: '✅', excused: '📝', absent: '❌' };
export const MARK_LABEL: Record<Mark, string> = { present: 'Present', excused: 'Excused', absent: 'Absent' };

/** Same string as Python f"{part / whole * 100:.1f}%", or "N/A" */
export function formatPct(part: number, whole: number): string {
	if (whole <= 0) return 'N/A';
	const x = (part / whole) * 100; // same operation order as v1
	const f = x * 4; // exact ties at one decimal are exactly j/4 with j odd
	if (Number.isInteger(f) && f % 2 === 1) {
		let q = Math.floor(x * 10);
		if (q % 2 === 1) q++; // half to even, like Python
		return (q / 10).toFixed(1) + '%';
	}
	return x.toFixed(1) + '%';
}

/** Excused sessions are left out of the denominator. */
export function summarise(marks: Mark[]): { present: number; excused: number; absent: number; pct: string } {
	const present = marks.filter((m) => m === 'present').length;
	const excused = marks.filter((m) => m === 'excused').length;
	const absent = marks.length - present - excused;
	return { present, excused, absent, pct: formatPct(present, marks.length - excused) };
}

/** Homework: only sessions where it was checked count; `null` is never "not done". */
export function homeworkSummary(done: number, checked: number): { done: number; checked: number; pct: string } {
	return { done, checked, pct: formatPct(done, checked) };
}

/** History status: no attendance row in a current group reads as absent, but says so. */
export function historyStatusLabel(status: Mark | null): string {
	return status === null ? 'Absent (not marked)' : MARK_LABEL[status];
}

export function homeworkLabel(type: 'choir' | 'class', done: boolean | null): string {
	if (type === 'choir') return '';
	return done === null ? 'Not checked' : done ? 'Done' : 'Not done';
}
