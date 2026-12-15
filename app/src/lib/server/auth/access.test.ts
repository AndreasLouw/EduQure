import { describe, it, expect } from 'vitest';
import { decideAccess, safeNext, type SessionUser } from './access';

const teacher: SessionUser = { email: 't@school.test', role: 'teacher', displayName: null };
const admin: SessionUser = { email: 'a@school.test', role: 'admin', displayName: null };

describe('decideAccess', () => {
	it('lets anyone reach sign-in, the session endpoint and the health check', () => {
		for (const p of ['/login', '/login/finish', '/api/auth/session', '/healthz']) {
			expect(decideAccess(p, null)).toEqual({ allow: true });
		}
	});

	it('does not treat look-alike paths as public', () => {
		expect(decideAccess('/loginx', null).allow).toBe(false);
		expect(decideAccess('/healthz-data', null).allow).toBe(false);
	});

	it('redirects signed-out page requests to sign-in, keeping the destination', () => {
		expect(decideAccess('/admin/audit', null)).toEqual({
			allow: false,
			status: 401,
			redirectTo: '/login?next=%2Fadmin%2Faudit'
		});
	});

	it('answers 401 (no redirect) for signed-out API calls', () => {
		expect(decideAccess('/api/anything', null)).toEqual({ allow: false, status: 401 });
	});

	it('keeps teachers out of admin pages', () => {
		expect(decideAccess('/admin/teachers', teacher)).toEqual({ allow: false, status: 403 });
		expect(decideAccess('/admin/teachers', admin)).toEqual({ allow: true });
		expect(decideAccess('/', teacher)).toEqual({ allow: true });
	});

	it('limits learner admin pages to admins', () => {
		for (const p of ['/admin/people', '/admin/people/abc']) {
			expect(decideAccess(p, teacher)).toEqual({ allow: false, status: 403 });
			expect(decideAccess(p, admin)).toEqual({ allow: true });
		}
		expect(decideAccess('/admin/people', null)).toEqual({
			allow: false,
			status: 401,
			redirectTo: '/login?next=%2Fadmin%2Fpeople'
		});
	});

	it('limits group admin pages to admins', () => {
		for (const p of ['/admin/groups', '/admin/groups/abc']) {
			expect(decideAccess(p, teacher)).toEqual({ allow: false, status: 403 });
			expect(decideAccess(p, admin)).toEqual({ allow: true });
		}
		expect(decideAccess('/admin/groups', null)).toEqual({
			allow: false,
			status: 401,
			redirectTo: '/login?next=%2Fadmin%2Fgroups'
		});
	});

	it('lets any signed-in user reach the register and redirects signed-out users', () => {
		for (const p of ['/register', '/register/abc']) {
			expect(decideAccess(p, teacher)).toEqual({ allow: true });
			expect(decideAccess(p, admin)).toEqual({ allow: true });
			expect(decideAccess(p, null)).toEqual({
				allow: false,
				status: 401,
				redirectTo: `/login?next=${encodeURIComponent(p)}`
			});
		}
	});

	it('lets any signed-in user reach reports and redirects signed-out users', () => {
		for (const p of [
			'/reports',
			'/reports/x/yearly.csv',
			'/reports/x/homework',
			'/reports/x/homework.csv',
			'/reports/learners/x',
			'/reports/learners/x/history.csv'
		]) {
			expect(decideAccess(p, teacher)).toEqual({ allow: true });
			expect(decideAccess(p, null)).toEqual({
				allow: false,
				status: 401,
				redirectTo: `/login?next=${encodeURIComponent(p)}`
			});
		}
	});
});

describe('safeNext', () => {
	it('only allows same-site paths', () => {
		expect(safeNext('/admin/audit')).toBe('/admin/audit');
		for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '', null]) {
			expect(safeNext(bad)).toBe('/');
		}
	});
});

describe('device routes', () => {
	it('lets /api/device/scans through hooks, since the route authenticates the device', () => {
		expect(decideAccess('/api/device/scans', null)).toEqual({ allow: true });
	});

	it('does not treat look-alike paths as device routes', () => {
		expect(decideAccess('/api/devicex', null)).toEqual({ allow: false, status: 401 });
	});

	it('limits the device admin page to admins', () => {
		expect(decideAccess('/admin/devices', teacher)).toEqual({ allow: false, status: 403 });
		expect(decideAccess('/admin/devices', admin)).toEqual({ allow: true });
	});
});
