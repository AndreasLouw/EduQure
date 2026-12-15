import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import { auditLog } from '$lib/server/db/schema';
import * as page from './+page.server';

const admin = { type: 'teacher', id: 'admin@school.test' } as const;

function setup() {
	const { db } = openTestDb();
	const repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
	const mine = repos.groups.create(admin, { type: 'class', name: 'Mine', year: 2026 });
	const theirs = repos.groups.create(admin, { type: 'choir', name: 'Theirs', year: 2026 });
	repos.groups.assignTeacher(admin, mine.id, 't@school.test');
	const kid = repos.people.add(admin, { name: 'Kid', surname: 'Mine', grade: 10 });
	const stranger = repos.people.add(admin, { name: 'Far', surname: 'Away', grade: 10 });
	repos.groups.addMembers(admin, mine.id, [kid.id]);
	repos.groups.addMembers(admin, theirs.id, [stranger.id]);
	const locals = (user: unknown) => ({ repos, user, actor: user ? { type: 'teacher', id: 't@school.test' } : null }) as unknown as App.Locals;
	return {
		db,
		mine,
		theirs,
		kid,
		stranger,
		teacher: locals({ email: 't@school.test', role: 'teacher', displayName: null }),
		anon: locals(null)
	};
}
const status = (fn: () => unknown) => {
	try {
		fn();
	} catch (e) {
		return (e as { status?: number }).status;
	}
};
const load = (locals: App.Locals, groupId: string) =>
	(page.load as (e: unknown) => { group: { id: string }; rows: unknown[] })({ locals, params: { groupId } });

describe('homework route', () => {
	it('401 signed out, 404 for another teacher\'s group, a choir and an unknown id', () => {
		const s = setup();
		expect(status(() => load(s.anon, s.mine.id))).toBe(401);
		expect(status(() => load(s.teacher, s.theirs.id))).toBe(404);
		expect(status(() => load(s.teacher, 'nope'))).toBe(404);
	});
	it('returns data for the assigned teacher\'s class', () => {
		const s = setup();
		expect(load(s.teacher, s.mine.id)).toMatchObject({ group: { id: s.mine.id }, rows: [{ personId: s.kid.id }] });
	});
});
