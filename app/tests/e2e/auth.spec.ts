import { test, expect } from './support/fixtures';
import { requestSignInLink, signInWithEmailLink, signInWithGooglePopup } from './support/auth';

const cookieNamed = async (context: import('@playwright/test').BrowserContext, name: string) =>
	(await context.cookies()).find((c) => c.name === name);

test('signed-out visitors are sent to the login page', async ({ page }) => {
	await page.goto('/register');
	await expect(page).toHaveURL(/\/login\?next=%2Fregister$/);
	await expect(page.getByRole('heading', { name: 'Sign in to EduQure' })).toBeVisible();
});

test('email-link sign-in as an allowlisted teacher', async ({ page, context, seed }) => {
	await page.goto('/register');
	await signInWithEmailLink(page, seed.emails.teacher, { next: '/register' });
	expect(new URL(page.url()).pathname).toBe('/register');

	await page.goto('/');
	await expect(page.getByRole('heading', { name: `Welcome, ${seed.displayNames.teacher}` })).toBeVisible();
	const nav = page.getByRole('navigation');
	await expect(nav.getByRole('link', { name: 'Register' })).toBeVisible();
	await expect(nav.getByRole('link', { name: 'Reports' })).toBeVisible();
	for (const name of ['People', 'Groups', 'Teachers', 'Devices', 'Audit log']) {
		await expect(nav.getByRole('link', { name })).toHaveCount(0);
	}

	const session = await cookieNamed(context, '__session');
	expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });
});

test('Google popup sign-in as admin', async ({ page, seed }) => {
	await signInWithGooglePopup(page, seed.emails.admin);
	const nav = page.getByRole('navigation');
	for (const name of ['People', 'Groups', 'Teachers', 'Devices', 'Audit log']) {
		await expect(nav.getByRole('link', { name })).toBeVisible();
	}
});

test('an account that is not on the allowlist is refused', async ({ page, context, seed }) => {
	const link = await requestSignInLink(page, seed.emails.stranger);
	await page.goto(link);
	await expect(page).toHaveURL(/\/login\/finish/);
	await expect(page.getByRole('alert')).toContainText(
		'This account is not allowed to use EduQure. Ask an admin to add you.'
	);
	await expect(page.getByRole('link', { name: 'Back to sign in' })).toBeVisible();
	expect(await cookieNamed(context, '__session')).toBeUndefined();
	await page.goto('/register');
	await expect(page).toHaveURL(/\/login/);
});

test('sign out ends the session', async ({ page, context, seed }) => {
	await signInWithEmailLink(page, seed.emails.teacher);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login$/);
	expect(await cookieNamed(context, '__session')).toBeUndefined();
	await page.goto('/register');
	await expect(page).toHaveURL(/\/login\?next=%2Fregister$/);
});

test.describe('a signed-in teacher', () => {
	test.use({ role: 'teacher' });

	test('can open the register but not the admin pages', async ({ page }) => {
		await page.goto('/register');
		await expect(page).toHaveURL(/\/register$/);
		for (const path of ['/admin/people', '/admin/groups', '/admin/teachers', '/admin/devices', '/admin/audit']) {
			const res = await page.goto(path);
			expect(res?.status(), path).toBe(403);
			await expect(page.getByText('Not allowed')).toBeVisible();
		}
	});
});

test('POST /api/auth/session rejects bad input', async ({ request }) => {
	expect((await request.post('/api/auth/session', { data: {} })).status()).toBe(400);
	expect((await request.post('/api/auth/session', { data: { idToken: 'garbage' } })).status()).toBe(401);
});
