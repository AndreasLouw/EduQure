import { fail, redirect } from '@sveltejs/kit';
import { RepoError, TagInUseError } from '$lib/server/repo';
import { requireAdmin } from '$lib/server/auth/guards';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	requireAdmin(locals);
	const q = url.searchParams.get('q') ?? '';
	const raw = url.searchParams.get('show');
	const show = raw === 'inactive' || raw === 'all' ? raw : 'active';
	const rows = locals.repos.people.list({
		active: show === 'all' ? undefined : show === 'active',
		q
	});
	return {
		// Tag UIDs stay on the server; the list only needs to know if there is one
		people: rows.map((p) => ({
			id: p.id,
			name: p.name,
			surname: p.surname,
			grade: p.grade,
			active: p.active,
			hasTag: p.tagUid !== null
		})),
		q,
		show,
		erased: url.searchParams.get('erased') === '1'
	};
};

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		let id: string;
		try {
			id = locals.repos.people.add(actor, {
				name: String(form.get('name') ?? ''),
				surname: String(form.get('surname') ?? ''),
				grade: Number(form.get('grade')),
				tagUid: String(form.get('tagUid') ?? '')
			}).id;
		} catch (e) {
			if (e instanceof TagInUseError) {
				return fail(400, {
					form: 'add',
					error: 'That tag belongs to another learner. Add this learner without a tag, then assign the tag from their page.'
				});
			}
			if (e instanceof RepoError) return fail(400, { form: 'add', error: e.message });
			throw e;
		}
		redirect(303, '/admin/people/' + id);
	}
};
