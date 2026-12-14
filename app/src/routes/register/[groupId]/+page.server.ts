import { error, fail, redirect } from '@sveltejs/kit';
import { NotFoundError, RepoError } from '$lib/server/repo';
import { requireTeacher } from '$lib/server/auth/guards';
import { isValidDate, sastDate } from '$lib/server/time';
import { parseExtraTimes, parseRegisterForm } from '$lib/register-form';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params, url }) => {
	requireTeacher(locals);
	const date = url.searchParams.get('date') ?? sastDate(new Date());
	if (!isValidDate(date)) redirect(303, `/register/${params.groupId}`);
	try {
		return locals.repos.register.load(locals.user!, params.groupId, date);
	} catch (e) {
		return handle(e);
	}
};

/** NotFoundError -> 404 (checked before RepoError, its parent); RepoError -> 400 */
function handle(e: unknown): never {
	if (e instanceof NotFoundError) error(404, 'Group not found');
	if (e instanceof RepoError) error(400, e.message);
	throw e;
}

export const actions: Actions = {
	save: async ({ request, locals, params }) => {
		const actor = requireTeacher(locals);
		const user = locals.user!;
		const { register } = locals.repos;
		const form = await request.formData();
		const date = String(form.get('date') ?? '');
		try {
			// Also checks access (404). The session is recomputed from group + date, never posted.
			const view = register.load(user, params.groupId, date);
			const { entries, homeworkChecked } = parseRegisterForm(
				form,
				view.rows.filter((r) => r.editable).map((r) => r.personId),
				view.group.type
			);
			const { changed } = register.save(user, actor, {
				groupId: params.groupId,
				date,
				entries,
				homeworkChecked,
				times: parseExtraTimes(form)
			});
			return { success: changed ? `Saved ${changed} change(s).` : 'No changes to save.' };
		} catch (e) {
			if (e instanceof NotFoundError) error(404, 'Group not found');
			if (e instanceof RepoError) return fail(400, { error: e.message });
			throw e;
		}
	}
};
