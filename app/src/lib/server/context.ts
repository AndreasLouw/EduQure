import { env } from '$env/dynamic/private';
import { openDb, type DB } from './db';
import { createRepos, type Repos } from './repo';

/**
 * One SQLite connection per process. Cloud Run runs a single instance
 * (max-instances=1) because Litestream supports exactly one writer.
 */
let state: { db: DB; repos: Repos } | undefined;

export function getRepos(): Repos {
	if (!state) {
		const { db } = openDb({
			path: env.DATABASE_PATH || './data/eduqure.db',
			migrationsFolder: env.MIGRATIONS_DIR || undefined
		});
		const repos = createRepos(db);
		const bootstrap = (env.BOOTSTRAP_ADMIN_EMAILS ?? '')
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		if (bootstrap.length) repos.teachers.bootstrapAdmins(bootstrap);
		state = { db, repos };
	}
	return state.repos;
}
