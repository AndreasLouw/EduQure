import { requireTeacher } from '$lib/server/auth/guards';
import { sastYear } from '$lib/server/time';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireTeacher(locals);
	return {
		groups: locals.repos.groups
			.listForViewer(locals.user!)
			.map((g) => ({ id: g.id, name: g.name, type: g.type, year: g.year })),
		thisYear: sastYear(new Date())
	};
};
