import { resolve } from 'node:path';
import { openDb } from './db';

/** Fresh in-memory database with all migrations (including audit triggers) applied */
export function openTestDb() {
	return openDb({ path: ':memory:', migrationsFolder: resolve(process.cwd(), 'drizzle') });
}
