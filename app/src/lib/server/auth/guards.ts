import { error } from '@sveltejs/kit';
import type { AuditActor } from '../audit';

/**
 * Second line of defence behind hooks.server.ts: every admin action calls
 * this, so a mistake in the route-prefix rules can't open an admin write.
 */
export function requireAdmin(locals: App.Locals): AuditActor {
	if (!locals.user || !locals.actor) error(401, 'Sign in required');
	if (locals.user.role !== 'admin') error(403, 'Not allowed');
	return locals.actor;
}

export function requireTeacher(locals: App.Locals): AuditActor {
	if (!locals.user || !locals.actor) error(401, 'Sign in required');
	return locals.actor;
}
