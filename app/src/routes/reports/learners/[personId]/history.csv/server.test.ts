import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import { auditLog } from '$lib/server/db/schema';
import * as route from './+server';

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
const get = async (locals: App.Locals, params: Record<string, string>, query = '') => {
	try {
		return await (route.GET as (e: unknown) => Response | Promise<Response>)({ locals, params, url: new URL('http://x/?' + query) });
	} catch (e) {
		return { status: (e as { status: number }).status } as Response;
	}
};

describe('history.csv route', () => {
	it('refuses signed-out and other teachers\' learners, writing no audit row', async () => {
		const s = setup();
		const before = s.db.select().from(auditLog).all().length;
		expect((await get(s.anon, { personId: s.kid.id })).status).toBe(401);
		expect((await get(s.teacher, { personId: s.stranger.id })).status).toBe(404);
		expect(s.db.select().from(auditLog).all().length).toBe(before);
	});
	it('serves the file with the right headers', async () => {
		const s = setup();
		const res = await get(s.teacher, { personId: s.kid.id });
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
		expect(res.headers.get('content-disposition')).toBe('attachment; filename="learner-history-2026.csv"');
		expect([...new Uint8Array(await res.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	});
});
