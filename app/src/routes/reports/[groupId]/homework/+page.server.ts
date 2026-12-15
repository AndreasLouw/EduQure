import { requireTeacher } from '$lib/server/auth/guards';
import { handleReportError } from '../../handle';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	requireTeacher(locals);
	try {
		return locals.repos.reports.homework(locals.user!, params.groupId);
	} catch (e) {
		return handleReportError(e);
	}
};
