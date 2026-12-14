import { describe, it, expect } from 'vitest';
import { requireAdmin, requireTeacher } from './guards';

const actor = { type: 'teacher' as const, id: 'a@school.test' };
const loc = (role: 'admin' | 'teacher' | null) =>
	({
		user: role ? { email: 'a@school.test', role, displayName: null } : null,
		actor: role ? actor : null
	}) as unknown as App.Locals;

function status(fn: () => unknown): number | undefined {
	try {
		fn();
	} catch (e) {
		return (e as { status?: number }).status;
	}
}

describe('guards', () => {
	it('requireAdmin: 403 for teachers, 401 signed out, actor for admins', () => {
		expect(status(() => requireAdmin(loc('teacher')))).toBe(403);
		expect(status(() => requireAdmin(loc(null)))).toBe(401);
		expect(requireAdmin(loc('admin'))).toBe(actor);
	});

	it('requireTeacher: 401 signed out, actor for teachers', () => {
		expect(status(() => requireTeacher(loc(null)))).toBe(401);
		expect(requireTeacher(loc('teacher'))).toBe(actor);
	});
});
