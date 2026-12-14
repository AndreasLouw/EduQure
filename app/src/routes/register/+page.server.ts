import { redirect } from '@sveltejs/kit';
import { requireTeacher } from '$lib/server/auth/guards';
import { sastYear } from '$lib/server/time';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireTeacher(locals);
	const groups = locals.repos.groups.listForViewer(locals.user!);
	if (groups.length === 1) redirect(303, `/register/${groups[0].id}`);
	return {
		groups: groups.map((g) => ({ id: g.id, name: g.name, type: g.type, year: g.year })),
		thisYear: sastYear(new Date())
	};
};
