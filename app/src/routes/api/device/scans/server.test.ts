import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import { attendance, auditLog, scans, sessions } from '$lib/server/db/schema';
import { POST } from './+server';

const admin = { type: 'teacher', id: 'admin@school.test' } as const;

function setup() {
	const { db } = openTestDb();
	const repos = createRepos(db);
	const g = repos.groups.create(admin, { type: 'choir', name: 'C', year: 2026 });
	repos.groups.addSchedule(admin, g.id, { weekday: 1, startsAt: '16:00', endsAt: '18:00' });
	const p = repos.people.add(admin, { name: 'Anna', surname: 'Adams', grade: 8, tagUid: '04A1B2C3D4' });
	repos.groups.addMembers(admin, g.id, [p.id]);
	const { device, token } = repos.devices.create(admin, { name: 'R' });
	const locals = () =>
		({ repos, user: null, actor: null, request: { ip: '1.2.3.4', requestId: 'req-1' } }) as unknown as App.Locals;
	const call = async (headers: Record<string, string>, body: unknown, raw = false) => {
		const request = new Request('http://x/api/device/scans', {
			method: 'POST',
			headers: { 'content-type': 'application/json', ...headers },
			body: raw ? (body as string) : JSON.stringify(body)
		});
		const l = locals();
		try {
			const res = await (POST as (e: unknown) => Promise<Response>)({ request, locals: l });
			return { status: res.status, body: await res.json(), locals: l };
		} catch (e) {
			const err = e as { status?: number; body?: unknown };
			if (err.status === undefined) throw e;
			return { status: err.status, body: err.body, locals: l };
		}
	};
	return { db, repos, device, token, call };
}

const recent = () => new Date(Date.now() - 60_000).toISOString();
const body = () => ({ scans: [{ id: '00000000-0000-4000-8000-000000000001', tagUid: '04A1B2C3D4', at: recent() }] });
const dataCounts = (db: ReturnType<typeof setup>['db']) => [
	db.select().from(scans).all().length,
	db.select().from(sessions).all().length,
	db.select().from(attendance).all().length
];

describe('POST /api/device/scans authentication', () => {
	it('answers 401 with no Authorization header and writes only the failure audit row', async () => {
		const { db, call } = setup();
		const auditBefore = db.select().from(auditLog).all().length;
		const r = await call({}, body());
		expect(r.status).toBe(401);
		expect(dataCounts(db)).toEqual([0, 0, 0]);
		const rows = db.select().from(auditLog).all();
		expect(rows.length).toBe(auditBefore + 1);
		expect(rows.at(-1)).toMatchObject({ action: 'device.auth.failed', actorType: 'system', changes: '{"reason":"missing"}' });
	});

	it('answers identically for unknown tokens, revoked tokens and other schemes, without logging the token', async () => {
		const { db, repos, device, token, call } = setup();
		repos.devices.revoke(admin, device.id);
		const unknown = 'u'.repeat(43);
		const results = [
			await call({ authorization: `Bearer ${unknown}` }, body()),
			await call({ authorization: `Bearer ${token}` }, body()),
			await call({ authorization: `Basic ${token}` }, body()),
			await call({}, body())
		];
		for (const r of results) {
			expect(r.status).toBe(401);
			expect(r.body).toEqual(results[0].body);
		}
		expect(dataCounts(db)).toEqual([0, 0, 0]);
		const text = JSON.stringify(db.select().from(auditLog).all());
		expect(text).not.toContain(unknown);
		expect(text).not.toContain(token);
		expect(db.select().from(auditLog).all().filter((a) => a.action === 'device.auth.failed')).toHaveLength(4);
	});

	it('checks the token before the body', async () => {
		const { call } = setup();
		expect((await call({}, '{not json', true)).status).toBe(401);
	});
});

describe('POST /api/device/scans', () => {
	it('stores a valid batch for an authenticated device', async () => {
		const { token, device, call } = setup();
		const r = await call({ authorization: `Bearer ${token}` }, body());
		expect(r.status).toBe(200);
		expect(r.body.accepted).toEqual(['00000000-0000-4000-8000-000000000001']);
		expect(r.body.duplicates).toEqual([]);
		expect(r.body.rejected).toEqual([]);
		expect(r.locals.actor).toMatchObject({ type: 'device', id: device.id });
	});

	it('answers 400 for malformed bodies and 413 for oversized batches', async () => {
		const { db, token, call } = setup();
		const h = { authorization: `Bearer ${token}` };
		expect((await call(h, '{nope', true)).status).toBe(400);
		expect((await call(h, {})).status).toBe(400);
		expect((await call(h, { scans: 'x' })).status).toBe(400);
		const big = { scans: Array.from({ length: 201 }, (_, i) => ({ id: String(i), tagUid: 'x', at: 'y' })) };
		expect((await call(h, big)).status).toBe(413);
		expect(dataCounts(db)).toEqual([0, 0, 0]);
	});
});
