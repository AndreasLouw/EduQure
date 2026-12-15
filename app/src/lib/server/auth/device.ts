import { error } from '@sveltejs/kit';
import type { AuditActor } from '../audit';

const BEARER_RE = /^Bearer ([A-Za-z0-9_\-.~+/=]+)$/;

/**
 * /api/device/* skips teacher auth in hooks, so every route there calls this
 * first. Missing, malformed, unknown and revoked tokens all get the same 401;
 * the failure is audited without the token (or its hash).
 */
export function requireDevice(request: Request, locals: App.Locals): AuditActor {
	const { ip, requestId } = locals.request;
	const header = request.headers.get('authorization');
	let reason: 'missing' | 'malformed' | 'unknown_or_revoked' = 'missing';
	if (header) {
		const m = BEARER_RE.exec(header);
		if (!m) reason = 'malformed';
		else {
			const device = locals.repos.devices.authenticate(m[1]);
			if (device) {
				const actor: AuditActor = { type: 'device', id: device.id, ip, requestId };
				locals.actor = actor;
				return actor;
			}
			reason = 'unknown_or_revoked';
		}
	}
	locals.repos.audit.record(
		{ type: 'system', id: 'device-auth', ip, requestId },
		{ action: 'device.auth.failed', changes: { reason } }
	);
	error(401, 'Unauthorized');
}
