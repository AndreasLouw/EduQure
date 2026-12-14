import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as schema from './schema';

export type DB = BetterSQLite3Database<typeof schema>;

export interface OpenDbOptions {
	/** File path, or ':memory:' for tests */
	path: string;
	/** Folder of drizzle migrations; defaults to ./drizzle relative to the working directory */
	migrationsFolder?: string;
}

/**
 * Open the SQLite database and bring the schema up to date.
 *
 * WAL mode is required by Litestream, and Litestream also needs to be the
 * only process checkpointing; busy_timeout covers its brief locks.
 */
export function openDb({ path, migrationsFolder }: OpenDbOptions): { db: DB; sqlite: Database.Database } {
	if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });

	const sqlite = new Database(path);
	sqlite.pragma('journal_mode = WAL');
	sqlite.pragma('synchronous = NORMAL');
	sqlite.pragma('foreign_keys = ON');
	sqlite.pragma('busy_timeout = 5000');

	const db = drizzle(sqlite, { schema });
	migrate(db, { migrationsFolder: migrationsFolder ?? resolve(process.cwd(), 'drizzle') });
	return { db, sqlite };
}

export { schema };
