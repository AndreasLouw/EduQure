import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import * as page from './+page.server';

const admin = { type: 'teacher', id: 'admin@school.test' } as const;

function setup() {
	const { db } = openTestDb();
	const repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
	repos.teachers.add(admin, { email: 'admin@school.test', role: 'admin' });
	const mine = repos.groups.create(admin, { type: 'class', name: 'Mine', year: 2026 });
	const theirs = repos.groups.create(admin, { type: 'choir', name: 'Theirs', year: 2026 });
	repos.groups.assignTeacher(admin, mine.id, 't@school.test');
	const locals = (user: unknown, id: string) => ({ repos, user, actor: user ? { type: 'teacher', id } : null }) as unknown as App.Locals;
	return {
		mine,
		theirs,
		teacher: locals({ email: 't@school.test', role: 'teacher', displayName: null }, 't@school.test'),
		admin: locals({ email: 'admin@school.test', role: 'admin', displayName: null }, 'admin@school.test'),
		anon: locals(null, '')
	};
}
const load = (locals: App.Locals) => (page.load as (e: unknown) => { groups: { id: string }[] })({ locals });

describe('reports list route', () => {
	it('answers 401 when signed out', () => {
		expect(() => load(setup().anon)).toThrowError(expect.objectContaining({ status: 401 }));
	});
	it('lists only a teacher\'s own groups and all groups for an admin', () => {
		const s = setup();
		expect(load(s.teacher).groups.map((g) => g.id)).toEqual([s.mine.id]);
		expect(load(s.admin).groups.map((g) => g.id).sort()).toEqual([s.mine.id, s.theirs.id].sort());
	});
});
