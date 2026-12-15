import { requireTeacher } from '$lib/server/auth/guards';
import { handleReportError, parseYearParam } from '../../../handle';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, url }) => {
	const actor = requireTeacher(locals);
	try {
		const { filename, body } = locals.repos.reports.learnerHistoryCsv(
			locals.user!,
			actor,
			params.personId,
			parseYearParam(url.searchParams.get('year'))
		);
		return new Response(body, {
			headers: {
				'content-type': 'text/csv; charset=utf-8',
				'content-disposition': `attachment; filename="${filename}"`,
				'cache-control': 'no-store'
			}
		});
	} catch (e) {
		return handleReportError(e);
	}
};
