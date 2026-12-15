import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import * as page from './+page.server';

const admin = { type: 'teacher', id: 'admin@school.test' } as const;

function setup() {
	const { db } = openTestDb();
	const repos = createRepos(db);
	const locals = (role: 'admin' | 'teacher' | null) =>
		({
			repos,
			user: role ? { email: 'a@school.test', role, displayName: null } : null,
			actor: role ? { type: 'teacher', id: 'a@school.test' } : null
		}) as unknown as App.Locals;
	return { repos, admin: locals('admin'), teacher: locals('teacher') };
}
const form = (fields: Record<string, string>) => {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	return new Request('http://x/', { method: 'POST', body });
};
const act = (name: 'create' | 'revoke', locals: App.Locals, fields: Record<string, string>) =>
	(page.actions[name] as (e: unknown) => Promise<unknown>)({ locals, request: form(fields) });
async function statusOf(fn: () => unknown) {
	try {
		await fn();
	} catch (e) {
		return (e as { status?: number }).status;
	}
}

describe('admin devices route', () => {
	it('is closed to teachers', async () => {
		const { teacher } = setup();
		expect(await statusOf(() => (page.load as (e: unknown) => unknown)({ locals: teacher }))).toBe(403);
		expect(await statusOf(() => act('create', teacher, { name: 'x' }))).toBe(403);
		expect(await statusOf(() => act('revoke', teacher, { id: 'x', confirm: 'on' }))).toBe(403);
	});

	it('creates once with the token shown only in the action result, then revokes', async () => {
		const { admin: a, repos } = setup();
		const r = (await act('create', a, { name: 'Hall' })) as { token: string; deviceId: string };
		expect(r.token).toBeTruthy();
		const data = (page.load as (e: unknown) => { devices: unknown[] })({ locals: a });
		expect(JSON.stringify(data)).not.toContain(r.token);
		expect(data.devices).toHaveLength(1);
		expect(repos.devices.authenticate(r.token)).not.toBeNull();
		const needsConfirm = (await act('revoke', a, { id: r.deviceId })) as { status: number };
		expect(needsConfirm.status).toBe(400);
		await act('revoke', a, { id: r.deviceId, confirm: 'on' });
		expect(repos.devices.authenticate(r.token)).toBeNull();
		void admin;
	});
});
