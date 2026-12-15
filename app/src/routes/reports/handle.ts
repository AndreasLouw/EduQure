import { error } from '@sveltejs/kit';
import { NotFoundError, RepoError } from '$lib/server/repo';

/** NotFoundError -> 404 (checked before RepoError, its parent); RepoError -> 400 */
export function handleReportError(e: unknown): never {
	if (e instanceof NotFoundError) error(404, 'Not found');
	if (e instanceof RepoError) error(400, e.message);
	throw e;
}
