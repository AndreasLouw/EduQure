import { requireAdmin } from '$lib/server/auth/guards';
import type { PageServerLoad } from './$types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const load: PageServerLoad = ({ locals, url }) => {
	const actor = requireAdmin(locals);
	const p = url.searchParams;
	const filter = {
		actor: p.get('actor') || undefined,
		action: p.get('action') || undefined,
		entityId: p.get('entity') || undefined,
		from: DATE_RE.test(p.get('from') ?? '') ? p.get('from')! : undefined,
		to: DATE_RE.test(p.get('to') ?? '') ? p.get('to')! : undefined
	};

	// Looking at the audit log is itself a sensitive read
	locals.repos.audit.record(actor, {
		action: 'audit.view',
		changes: Object.fromEntries(Object.entries(filter).filter(([, v]) => v))
	});

	return {
		filter,
		rows: locals.repos.audit.search({ ...filter, limit: 200 }),
		chain: locals.repos.audit.verify()
	};
};
