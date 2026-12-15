import { error } from '@sveltejs/kit';
import { NotFoundError, RepoError } from '$lib/server/repo';

/** NotFoundError -> 404 (checked before RepoError, its parent); RepoError -> 400 */
export function handleReportError(e: unknown): never {
	if (e instanceof NotFoundError) error(404, 'Not found');
	if (e instanceof RepoError) error(400, e.message);
	throw e;
}

/** `?year=` as a plain four-digit year in range, else null (the repo then picks the newest year with data). */
export function parseYearParam(raw: string | null): number | null {
	if (!raw || !/^\d{4}$/.test(raw)) return null;
	const y = Number(raw);
	return y >= 2020 && y <= 2100 ? y : null;
}
