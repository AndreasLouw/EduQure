import { fail, redirect } from '@sveltejs/kit';
import { RepoError } from '$lib/server/repo';
import { requireAdmin } from '$lib/server/auth/guards';
import { sastDate } from '$lib/server/time';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals);
	return {
		groups: locals.repos.groups.list(),
		thisYear: Number(sastDate(new Date()).slice(0, 4))
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		let id: string;
		try {
			id = locals.repos.groups.create(actor, {
				type: String(form.get('type') ?? ''),
				name: String(form.get('name') ?? ''),
				year: Number(form.get('year'))
			}).id;
		} catch (e) {
			if (e instanceof RepoError) return fail(400, { form: 'create', error: e.message });
			throw e;
		}
		redirect(303, '/admin/groups/' + id);
	}
};
