import { error, json, type RequestHandler } from '@sveltejs/kit';
import { requireDevice } from '$lib/server/auth/device';
import { MAX_BATCH } from '$lib/server/repo';

/** Firmware uploads queued tag scans. See "Device API" in app/README.md. */
export const POST: RequestHandler = async ({ request, locals }) => {
	const actor = requireDevice(request, locals);
	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object' || !Array.isArray(body.scans)) error(400, 'Malformed body');
	if (body.scans.length > MAX_BATCH) error(413, 'Batch too large');
	return json(locals.repos.scans.ingest(actor, body.scans));
};
