import { error, fail } from '@sveltejs/kit';
import { NotFoundError, RepoError } from '$lib/server/repo';
import { requireAdmin } from '$lib/server/auth/guards';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	requireAdmin(locals);
	const { groups, people, teachers } = locals.repos;
	const group = groups.get(params.id);
	if (!group) error(404, 'Group not found');
	const members = groups.members(params.id);
	const memberIds = new Set(members.map((m) => m.id));
	const assigned = groups.teachersFor(params.id);
	const assignedEmails = new Set(assigned.map((t) => t.email));
	return {
		group,
		members,
		// No tag UIDs: only what the picker needs
		candidates: people
			.list({ active: true })
			.filter((p) => !memberIds.has(p.id))
			.map((p) => ({ id: p.id, name: p.name, surname: p.surname, grade: p.grade })),
		teachers: assigned,
		teacherOptions: teachers
			.list()
			.filter((t) => t.active && !assignedEmails.has(t.email))
			.map((t) => ({ email: t.email, displayName: t.displayName })),
		schedules: groups.schedulesFor(params.id)
	};
};

/** NotFoundError -> 404 (checked before RepoError, its parent); RepoError -> 400 */
function handle(e: unknown, section: string) {
	if (e instanceof NotFoundError) error(404, 'Group not found');
	if (e instanceof RepoError) return fail(400, { form: section, error: e.message });
	throw e;
}

export const actions: Actions = {
	rename: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			locals.repos.groups.rename(actor, params.id, String(form.get('name') ?? ''));
			return { form: 'rename', success: 'Saved.' };
		} catch (e) {
			return handle(e, 'rename');
		}
	},

	addMembers: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			const { added } = locals.repos.groups.addMembers(actor, params.id, form.getAll('personId').map(String));
			return { form: 'members', success: `Added ${added}.` };
		} catch (e) {
			return handle(e, 'members');
		}
	},

	removeMember: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			locals.repos.groups.removeMember(actor, params.id, String(form.get('personId') ?? ''));
			return { form: 'members', success: 'Removed.' };
		} catch (e) {
			return handle(e, 'members');
		}
	},

	addTeacher: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			locals.repos.groups.assignTeacher(actor, params.id, String(form.get('email') ?? ''));
			return { form: 'teachers', success: 'Teacher added.' };
		} catch (e) {
			return handle(e, 'teachers');
		}
	},

	removeTeacher: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			locals.repos.groups.unassignTeacher(actor, params.id, String(form.get('email') ?? ''));
			return { form: 'teachers', success: 'Teacher removed.' };
		} catch (e) {
			return handle(e, 'teachers');
		}
	},

	addSchedule: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			locals.repos.groups.addSchedule(actor, params.id, {
				weekday: Number(form.get('weekday')),
				startsAt: String(form.get('startsAt') ?? ''),
				endsAt: String(form.get('endsAt') ?? '')
			});
			return { form: 'schedules', success: 'Schedule added.' };
		} catch (e) {
			return handle(e, 'schedules');
		}
	},

	removeSchedule: async ({ request, locals, params }) => {
		const actor = requireAdmin(locals);
		const form = await request.formData();
		try {
			locals.repos.groups.removeSchedule(actor, params.id, String(form.get('scheduleId') ?? ''));
			return { form: 'schedules', success: 'Schedule removed.' };
		} catch (e) {
			return handle(e, 'schedules');
		}
	}
};
