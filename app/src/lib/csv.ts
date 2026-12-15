const BOM = '\uFEFF';

function cell(v: string | number): string {
	let s = String(v);
	// Formula guard: a spreadsheet would run a cell that starts like a formula.
	if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
	return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}

/** RFC 4180: CRLF line ends, quoted where needed, with a UTF-8 BOM so Excel reads the symbols. */
export function toCsv(rows: (string | number)[][]): string {
	return BOM + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

/** ASCII filename slug: lowercase, runs of anything else become a dash. */
export function csvFilename(...parts: (string | number)[]): string {
	const slug = parts
		.map(String)
		.join(' ')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return `${slug || 'export'}.csv`;
}
