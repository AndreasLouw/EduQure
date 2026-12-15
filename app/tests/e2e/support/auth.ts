import { expect, type Page } from '@playwright/test';
import { snapshotCodes, waitForNewSignInLink } from './emulator';

/** Ask for a sign-in link on the login page and return it from the emulator, without opening it */
export async function requestSignInLink(page: Page, email: string, { next = '/' } = {}): Promise<string> {
	const before = await snapshotCodes();
	if (!new URL(page.url(), 'http://x').pathname.startsWith('/login')) {
		await page.goto('/login?next=' + encodeURIComponent(next));
	}
	await page.getByLabel('School email').fill(email);
	await page.getByRole('button', { name: 'Email me a link' }).click();
	await expect(page.getByRole('status')).toContainText('We sent a sign-in link');
	return waitForNewSignInLink(email, before);
}

/** Real sign-in through the emulator: request the link, open it in the same context */
export async function signInWithEmailLink(page: Page, email: string, { next = '/' } = {}): Promise<void> {
	const link = await requestSignInLink(page, email, { next });
	await page.goto(link);
	await page.waitForURL((url) => url.pathname === next);
}

/** Sign in through the emulator's fake Google identity provider popup */
export async function signInWithGooglePopup(page: Page, email: string): Promise<void> {
	await page.goto('/login');
	const popupPromise = page.waitForEvent('popup');
	await page.getByRole('button', { name: 'Sign in with Google' }).click();
	const popup = await popupPromise;
	await popup.getByText('Add new account').click();
	await popup.locator('#email-input').fill(email);
	await popup.locator('#sign-in').click();
	await page.waitForURL((url) => url.pathname === '/');
}
