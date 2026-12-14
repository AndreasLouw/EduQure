// Allowed grades for now (#18 decision). Widen here only; nothing else hard-codes the range.
export const GRADE_RANGE = { min: 8, max: 12 } as const;

export const GRADES: number[] = Array.from(
	{ length: GRADE_RANGE.max - GRADE_RANGE.min + 1 },
	(_, i) => GRADE_RANGE.min + i
);

export function isValidGrade(g: unknown): g is number {
	return Number.isInteger(g) && (g as number) >= GRADE_RANGE.min && (g as number) <= GRADE_RANGE.max;
}
