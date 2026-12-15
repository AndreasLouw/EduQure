import { describe, it, expect } from 'vitest';
import { csvFilename, toCsv } from './csv';

describe('toCsv', () => {
	it('starts with a BOM and uses CRLF line ends', () => {
		expect(toCsv([['a', 'b'], [1, 2]])).toBe('\uFEFFa,b\r\n1,2');
	});
	it('quotes commas, quotes and newlines', () => {
		expect(toCsv([['a,b', 'say "hi"', 'x\ny']])).toBe('\uFEFF"a,b","say ""hi""","x\ny"');
	});
	it('guards formula starts', () => {
		for (const s of ['=1+1', '+x', '-x', '@x']) expect(toCsv([[s]])).toBe(`\uFEFF'${s}`);
	});
	it('leaves ordinary cells alone', () => {
		expect(toCsv([['2026-03-05', '85.7%', 'N/A', '✅', -3, 4]])).toBe('\uFEFF2026-03-05,85.7%,N/A,✅,-3,4');
	});
});

describe('csvFilename', () => {
	it('builds an ASCII slug', () => {
		expect(csvFilename('attendance', 2025, 'Grade 10/A Choir')).toBe('attendance-2025-grade-10-a-choir.csv');
	});
});
