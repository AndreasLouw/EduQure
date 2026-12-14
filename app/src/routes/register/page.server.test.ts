import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import * as page from './+page.server';

const admin = { type: 'teacher', id: 'admin@school.test' } as const;

function setup(n: number) {
	const { db } = openTestDb();
	const repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
	const ids = Array.from({ length: n }, (_, i) => {
		const g = repos.groups.create(admin, { type: 'class', name: `G${i}`, year: 2026 });
		repos.groups.assignTeacher(admin, g.id, 't@school.test');
		return g.id;
	});
	const locals = {
		repos,
		user: { email: 't@school.test', role: 'teacher', displayName: null },
		actor: { type: 'teacher', id: 't@school.test' }
	} as unknown as App.Locals;
	return { ids, locals };
}

describe('register index route', () => {
	it('redirects with 303 when there is exactly one group', () => {
		const { ids, locals } = setup(1);
		try {
			(page.load as (e: unknown) => unknown)({ locals });
			expect.unreachable();
		} catch (e) {
			expect(e).toMatchObject({ status: 303, location: `/register/${ids[0]}` });
		}
	});

	it('lists the groups when there are two', () => {
		const { ids, locals } = setup(2);
		const r = (page.load as (e: unknown) => { groups: { id: string }[] })({ locals });
		expect(r.groups.map((g) => g.id).sort()).toEqual([...ids].sort());
	});
});
