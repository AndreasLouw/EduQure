import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import { attendance, auditLog, sessions } from '$lib/server/db/schema';
import * as page from './+page.server';

const admin = { type: 'teacher', id: 'admin@school.test' } as const;

function setup(type: 'class' | 'choir' = 'class', assigned = true) {
	const { db } = openTestDb();
	const repos = createRepos(db);
	repos.teachers.add(admin, { email: 't@school.test', role: 'teacher' });
	const g = repos.groups.create(admin, { type, name: 'G', year: 2026 });
	repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
	if (assigned) repos.groups.assignTeacher(admin, g.id, 't@school.test');
	const member = repos.people.add(admin, { name: 'Anna', surname: 'Adams', grade: 8 });
	const outsider = repos.people.add(admin, { name: 'Zed', surname: 'Zulu', grade: 8 });
	repos.groups.addMembers(admin, g.id, [member.id]);
	const locals = (user: unknown) =>
		({
			repos,
			user,
			actor: user ? { type: 'teacher', id: 't@school.test' } : null
		}) as unknown as App.Locals;
	return {
		db,
		g,
		member,
		outsider,
		teacher: locals({ email: 't@school.test', role: 'teacher', displayName: null }),
		anon: locals(null)
	};
}

async function statusOf(fn: () => unknown): Promise<number | undefined> {
	try {
		await fn();
	} catch (e) {
		return (e as { status?: number }).status;
	}
}

const post = (fields: Record<string, string>) => {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	return new Request('http://x/', { method: 'POST', body });
};
const loadEvent = (locals: App.Locals, groupId: string, date = '2026-03-02') => ({
	locals,
	params: { groupId },
	url: new URL(`http://x/register/${groupId}?date=${date}`)
});
const save = (locals: App.Locals, groupId: string, fields: Record<string, string>) =>
	(page.actions.save as (e: unknown) => Promise<unknown>)({ locals, params: { groupId }, request: post(fields) });

describe('register group route', () => {
	it('answers 401 when signed out', async () => {
		const { anon, g } = setup();
		expect(await statusOf(() => (page.load as (e: unknown) => unknown)(loadEvent(anon, g.id)))).toBe(401);
		expect(await statusOf(() => save(anon, g.id, { date: '2026-03-02' }))).toBe(401);
	});

	it('gives an unassigned teacher 404 on load and save and writes nothing', async () => {
		const { db, teacher, g, member } = setup('class', false);
		expect(await statusOf(() => (page.load as (e: unknown) => unknown)(loadEvent(teacher, g.id)))).toBe(404);
		expect(await statusOf(() => save(teacher, g.id, { date: '2026-03-02', [`status:${member.id}`]: 'present' }))).toBe(404);
		expect(db.select().from(sessions).all()).toHaveLength(0);
		expect(db.select().from(attendance).all()).toHaveLength(0);
	});

	it('writes only members of the group', async () => {
		const { db, teacher, g, member, outsider } = setup();
		const r = (await save(teacher, g.id, {
			date: '2026-03-02',
			[`status:${member.id}`]: 'present',
			[`status:${outsider.id}`]: 'present',
			unrelated: 'x'
		})) as { success: string };
		expect(r.success).toBe('Saved 1 change(s).');
		const rows = db.select().from(attendance).all();
		expect(rows.map((x) => x.personId)).toEqual([member.id]);
	});

	it('stores homework only when the switch is on', async () => {
		const { db, teacher, g, member } = setup();
		const base = { date: '2026-03-02', [`status:${member.id}`]: 'present', [`hw:${member.id}`]: 'on' };
		await save(teacher, g.id, base);
		expect(db.select().from(attendance).get()!.homeworkDone).toBeNull();
		await save(teacher, g.id, { ...base, homeworkChecked: 'on' });
		expect(db.select().from(attendance).get()!.homeworkDone).toBe(true);
		expect(db.select().from(auditLog).all().length).toBeGreaterThan(0);
	});

	it('returns a 400 failure for repo errors', async () => {
		const { teacher, g, member } = setup();
		const r = (await save(teacher, g.id, { date: '2999-01-01', [`status:${member.id}`]: 'present' })) as { status: number };
		expect(r.status).toBe(400);
	});
});
