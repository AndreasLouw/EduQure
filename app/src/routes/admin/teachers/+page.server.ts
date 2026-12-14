import { fail } from '@sveltejs/kit';
import { RepoError } from '$lib/server/repo';
import { requireAdmin } from '$lib/server/auth/guards';
import type { Role } from '$lib/server/repo/teachers';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals);
	return { teachers: locals.repos.teachers.list() };
};

function role(value: FormDataEntryValue | null): Role | null {
	return value === 'admin' || value === 'teacher' ? value : null;
}

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		const r = role(form.get('role'));
		if (!r) return fail(400, { form: 'add', error: 'Choose a role.' });
		try {
			locals.repos.teachers.add(actor, {
				email: String(form.get('email') ?? ''),
				role: r,
				displayName: String(form.get('displayName') ?? '') || null
			});
			return { form: 'add', success: 'Teacher added. They can sign in now.' };
		} catch (e) {
			if (e instanceof RepoError) return fail(400, { form: 'add', error: e.message });
			throw e;
		}
	},

	update: async ({ request, locals }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		const email = String(form.get('email') ?? '');
		const r = role(form.get('role'));
		if (!r) return fail(400, { form: email, error: 'Choose a role.' });
		try {
			locals.repos.teachers.update(actor, email, {
				role: r,
				active: form.get('active') === 'on',
				displayName: String(form.get('displayName') ?? '') || null
			});
			return { form: email, success: 'Saved.' };
		} catch (e) {
			if (e instanceof RepoError) return fail(400, { form: email, error: e.message });
			throw e;
		}
	}
};
