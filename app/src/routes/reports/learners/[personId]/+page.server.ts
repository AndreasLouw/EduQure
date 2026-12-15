import { requireTeacher } from '$lib/server/auth/guards';
import { handleReportError, parseYearParam } from '../../handle';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params, url }) => {
	const actor = requireTeacher(locals);
	try {
		return locals.repos.reports.learnerHistory(
			locals.user!,
			actor,
			params.personId,
			parseYearParam(url.searchParams.get('year'))
		);
	} catch (e) {
		return handleReportError(e);
	}
};
