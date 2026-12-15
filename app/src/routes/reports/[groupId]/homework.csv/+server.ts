import { requireTeacher } from '$lib/server/auth/guards';
import { handleReportError } from '../../handle';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
	const actor = requireTeacher(locals);
	try {
		const { filename, body } = locals.repos.reports.homeworkCsv(locals.user!, actor, params.groupId);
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
