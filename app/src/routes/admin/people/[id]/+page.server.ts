import { error, fail, redirect } from '@sveltejs/kit';
import { NotFoundError, RepoError, TagInUseError } from '$lib/server/repo';
import { requireAdmin } from '$lib/server/auth/guards';
import { normaliseTagUid } from '$lib/server/tags';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	requireAdmin(locals);
	const person = locals.repos.people.get(params.id);
	if (!person) error(404, 'Learner not found');
	return { person, groups: locals.repos.groups.forPerson(params.id) };
};

/** NotFoundError -> 404 (checked before RepoError, its parent); RepoError -> 400 */
function handle(e: unknown, section: string) {
	if (e instanceof NotFoundError) error(404, 'Learner not found');
	if (e instanceof RepoError) return fail(400, { form: section, error: e.message });
	throw e;
}

export const actions: Actions = {
	update: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			locals.repos.people.update(actor, params.id, {
				name: String(form.get('name') ?? ''),
				surname: String(form.get('surname') ?? ''),
				grade: Number(form.get('grade')),
				active: form.get('active') === 'on'
			});
			return { form: 'update', success: 'Saved.' };
		} catch (e) {
			return handle(e, 'update');
		}
	},

	tag: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		const raw = String(form.get('tagUid') ?? '');
		try {
			locals.repos.people.assignTag(actor, params.id, raw, { move: form.get('move') === 'on' });
			return { form: 'tag', success: 'Tag saved.' };
		} catch (e) {
			if (e instanceof TagInUseError) {
				const holder = locals.repos.people.get(e.holderId);
				return fail(400, {
					form: 'tag',
					confirmMove: {
						tagUid: normaliseTagUid(raw),
						holderId: e.holderId,
						holderName: holder ? `${holder.name} ${holder.surname}` : 'another learner'
					}
				});
			}
			return handle(e, 'tag');
		}
	},

	clearTag: async ({ locals, params }) => {
		const actor = requireAdmin(locals);
		try {
			locals.repos.people.clearTag(actor, params.id);
			return { form: 'tag', success: 'Tag removed.' };
		} catch (e) {
			return handle(e, 'tag');
		}
	},

	erase: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		if (form.get('confirm') !== 'ERASE') {
			return fail(400, { form: 'erase', error: 'Type ERASE to confirm.' });
		}
		try {
			locals.repos.people.erase(actor, params.id);
		} catch (e) {
			return handle(e, 'erase');
		}
		redirect(303, '/admin/people?erased=1');
	}
};
