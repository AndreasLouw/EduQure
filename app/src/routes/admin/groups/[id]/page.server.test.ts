import { describe, it, expect } from 'vitest';
import { openTestDb } from '$lib/server/test-db';
import { createRepos } from '$lib/server/repo';
import { auditLog, groups } from '$lib/server/db/schema';
import * as listPage from '../+page.server';
import * as detailPage from './+page.server';

function teacherLocals() {
	const { db } = openTestDb();
	const locals = {
		repos: createRepos(db),
		user: { email: 't@school.test', role: 'teacher', displayName: null },
		actor: { type: 'teacher', id: 't@school.test' }
	} as unknown as App.Locals;
	return { db, locals };
}

async function statusOf(fn: () => unknown): Promise<number | undefined> {
	try {
		await fn();
	} catch (e) {
		return (e as { status?: number }).status;
	}
}

describe('admin group routes are admin only', () => {
	const cases: [string, Record<string, unknown>][] = [
		['list', listPage as never],
		['detail', detailPage as never]
	];
	for (const [name, mod] of cases) {
		it(`${name}: load and every action reject a teacher with 403 and write nothing`, async () => {
			const { db, locals } = teacherLocals();
			const event = {
				locals,
				params: { id: 'x' },
				request: new Request('http://x/', { method: 'POST', body: new FormData() })
			};
			expect(await statusOf(() => (mod.load as (e: unknown) => unknown)(event))).toBe(403);
			const actions = Object.entries(mod.actions as Record<string, (e: unknown) => unknown>);
			expect(actions.length).toBeGreaterThan(0);
			for (const [, action] of actions) {
				expect(await statusOf(() => action(event))).toBe(403);
			}
			expect(db.select().from(groups).all()).toHaveLength(0);
			expect(db.select().from(auditLog).all()).toHaveLength(0);
		});
	}
});
