import { fail } from '@sveltejs/kit';
import { NotFoundError, RepoError } from '$lib/server/repo';
import { requireAdmin } from '$lib/server/auth/guards';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals);
	return { devices: locals.repos.devices.list() };
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			const { device, token } = locals.repos.devices.create(actor, { name: String(form.get('name') ?? '') });
			return { form: 'create', token, deviceId: device.id, deviceName: device.name };
		} catch (e) {
			if (e instanceof RepoError) return fail(400, { form: 'create', error: e.message });
			throw e;
		}
	},

	revoke: async ({ request, locals }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		if (form.get('confirm') !== 'on') return fail(400, { form: id, error: 'Tick the box to confirm.' });
		try {
			locals.repos.devices.revoke(actor, id);
			return { form: id, success: 'Revoked. This device can no longer upload.' };
		} catch (e) {
			if (e instanceof NotFoundError) return fail(404, { form: id, error: e.message });
			if (e instanceof RepoError) return fail(400, { form: id, error: e.message });
			throw e;
		}
	}
};
