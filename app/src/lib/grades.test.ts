import { describe, it, expect } from 'vitest';
import { GRADES, GRADE_RANGE, isValidGrade } from './grades';

describe('grades', () => {
	it('lists every grade in range', () => {
		expect(GRADES[0]).toBe(GRADE_RANGE.min);
		expect(GRADES.at(-1)).toBe(GRADE_RANGE.max);
		expect(GRADES).toHaveLength(GRADE_RANGE.max - GRADE_RANGE.min + 1);
	});
	it('validates', () => {
		for (const g of GRADES) expect(isValidGrade(g)).toBe(true);
		for (const bad of [GRADE_RANGE.min - 1, GRADE_RANGE.max + 1, null, '10', 10.5]) {
			expect(isValidGrade(bad)).toBe(false);
		}
	});
});
