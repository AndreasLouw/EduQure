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
const load = (locals: App.Locals, personId: string, query = '') =>
	(page.load as (e: unknown) => { year: number; person: { id: string } })({ locals, params: { personId }, url: new URL('http://x/?' + query) });
const views = (s: ReturnType<typeof setup>) => s.db.select().from(auditLog).all().filter((r) => r.action === 'learner.history.view').length;

describe('learner history route', () => {
	it('401 signed out, 404 for another teacher\'s learner and an unknown id, with no audit row', () => {
		const s = setup();
		expect(status(() => load(s.anon, s.kid.id))).toBe(401);
		expect(status(() => load(s.teacher, s.stranger.id))).toBe(404);
		expect(status(() => load(s.teacher, 'nope'))).toBe(404);
		expect(views(s)).toBe(0);
	});
	it('falls back to the newest year for a bad ?year and honours a good one', () => {
		const s = setup();
		expect(load(s.teacher, s.kid.id, 'year=abc').year).toBe(2026);
		expect(load(s.teacher, s.kid.id, 'year=1999').year).toBe(2026);
		expect(load(s.teacher, s.kid.id, 'year=2025').year).toBe(2025);
		expect(load(s.teacher, s.kid.id, 'year=2026').year).toBe(2026);
	});
	it('writes one view row per load', () => {
		const s = setup();
		load(s.teacher, s.kid.id);
		expect(views(s)).toBe(1);
		load(s.teacher, s.kid.id);
		expect(views(s)).toBe(2);
	});
});
