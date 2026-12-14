#!/usr/bin/env node
// Fails if code outside the data layer touches the database directly.
// Routes must go through event.locals.repos, whose writes all use withAudit,
// so no change can skip the audit log (POPIA s19).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'src');

// Paths (relative to src/, forward slashes) allowed to import the DB layer
const ALLOWED = [
	'lib/server/db/',
	'lib/server/repo/',
	'lib/server/audit.ts',
	'lib/server/context.ts',
	'lib/server/test-db.ts',
	'hooks.server.ts'
];

const FORBIDDEN = [
	/from\s+['"]better-sqlite3['"]/,
	/from\s+['"]drizzle-orm(\/[^'"]*)?['"]/,
	/from\s+['"]\$lib\/server\/db(\/[^'"]*)?['"]/,
	/from\s+['"]\$lib\/server\/context['"]/,
	/from\s+['"][./]+(lib\/server\/)?db(\/[^'"]*)?['"]/
];

function walk(dir) {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

const problems = [];
for (const file of walk(src)) {
	if (!/\.(ts|js|svelte)$/.test(file)) continue;
	const rel = relative(src, file).split(sep).join('/');
	if (rel.endsWith('.test.ts')) continue;
	if (ALLOWED.some((a) => rel === a || rel.startsWith(a))) continue;

	const lines = readFileSync(file, 'utf8').split('\n');
	lines.forEach((line, i) => {
		if (FORBIDDEN.some((re) => re.test(line))) problems.push(`src/${rel}:${i + 1}: ${line.trim()}`);
	});
}

if (problems.length) {
	console.error('Direct database access outside the data layer (use locals.repos instead):');
	for (const p of problems) console.error('  ' + p);
	process.exit(1);
}
console.log('check-db-access: ok');
