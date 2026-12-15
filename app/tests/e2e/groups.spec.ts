import { test, expect } from './support/fixtures';
import { uniqueSuffix } from './support/unique';
import type { Page } from '@playwright/test';

test.use({ role: 'admin' });

/** Fill the "Create a group" form and wait for the new group's page. */
async function createGroup(page: Page, type: 'Class' | 'Choir', name: string) {
	await page.goto('/admin/groups');
	await page.getByLabel('Type').selectOption({ label: type });
	await page.getByLabel('Name').fill(name);
	await page.getByRole('button', { name: 'Create' }).click();
	await page.waitForURL(/\/admin\/groups\/[^/?]+$/);
}

test('create a group; a duplicate is refused', async ({ page, seed }) => {
	const year = seed.years.current;
	const name = `E2E Made ${uniqueSuffix()}`;
	await createGroup(page, 'Class', name);
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
	await expect(page.getByText(`Class, ${year}`)).toBeVisible();

	await page.goto('/admin/groups');
	const link = page.getByRole('link', { name: new RegExp(name) });
	await expect(link).toContainText('0 members');
	await expect(page.getByRole('heading', { level: 2, name: String(year), exact: true })).toBeVisible();

	await page.getByLabel('Type').selectOption({ label: 'Class' });
	await page.getByLabel('Name').fill(name);
	await page.getByRole('button', { name: 'Create' }).click();
	await expect(page.getByRole('status')).toHaveText(`A class group called "${name}" already exists for ${year}.`);
});

test('batch add respects the grade filter', async ({ page }) => {
	await createGroup(page, 'Class', `E2E Batch ${uniqueSuffix()}`);
	// Choose the filter before ticking anything
	await page.locator('form').filter({ hasText: 'Select all shown' }).locator('select').selectOption('9');
	const boxes = page.getByRole('checkbox');
	const n = await boxes.count();
	expect(n).toBeGreaterThanOrEqual(3);
	for (const label of await page.locator('label.check').allTextContents()) {
		expect(label).toContain('(grade 9)');
	}
	await page.getByRole('button', { name: 'Select all shown' }).click();
	await page.getByRole('button', { name: 'Add selected' }).click();
	await expect(page.getByRole('status')).toHaveText(`Added ${n}.`);
	await expect(page.getByRole('heading', { level: 2, name: `Members (${n})` })).toBeVisible();
	const members = page.locator('.card.item').filter({ has: page.getByRole('button', { name: 'Remove' }) });
	await expect(members).toHaveCount(n);
	for (const text of await members.allTextContents()) expect(text).toContain('Grade 9');
});

test('assign a teacher', async ({ page, seed }) => {
	await createGroup(page, 'Choir', `E2E Teach ${uniqueSuffix()}`);
	// Never the main `teacher`: that would change their /register list
	await page.locator('select[name="email"]').selectOption({ label: seed.displayNames.teacher2 });
	await page.getByRole('button', { name: 'Assign' }).click();
	await expect(page.getByRole('status')).toHaveText('Teacher added.');
	const row = page.locator('.card.item').filter({ hasText: seed.emails.teacher2 });
	await expect(row).toContainText(seed.displayNames.teacher2);
});

test('add a schedule; a second one on the same day is refused', async ({ page }) => {
	await createGroup(page, 'Class', `E2E Sched ${uniqueSuffix()}`);
	const add = async (start: string, end: string) => {
		await page.getByLabel('Day').selectOption({ label: 'Tuesday' });
		await page.getByLabel('Starts').fill(start);
		await page.getByLabel('Ends').fill(end);
		await page.getByRole('button', { name: 'Add', exact: true }).click();
	};
	await add('07:30', '08:15');
	await expect(page.getByRole('status')).toHaveText('Schedule added.');
	const row = page.locator('.card.item').filter({ hasText: 'Tuesday' });
	await expect(row).toContainText('07:30–08:15');

	await add('09:00', '10:00');
	await expect(page.getByRole('status')).toHaveText(
		'This group already has a schedule on Tuesday. Remove it first.'
	);
});
