import type { DB } from '../db';
import { teachersRepo } from './teachers';
import { auditRepo } from './audit';
import { peopleRepo } from './people';
import { groupsRepo } from './groups';

/**
 * The only way routes reach the database. Routes get these via
 * `event.locals.repos`; importing `$lib/server/db` from a route is blocked by
 * scripts/check-db-access.mjs so no write can skip the audit log.
 */
export function createRepos(db: DB) {
	return {
		teachers: teachersRepo(db),
		people: peopleRepo(db),
		groups: groupsRepo(db),
		audit: auditRepo(db)
	};
}

export type Repos = ReturnType<typeof createRepos>;
export { RepoError, NotFoundError, TagInUseError } from './errors';
