import { test, expect } from './support/fixtures';
import { uniqueSuffix, uniqueTagUid } from './support/unique';
import type { Page } from '@playwright/test';

test.use({ role: 'admin' });

/** Add a learner through the form; lands on the learner's page. Returns the unique names. */
async function addLearner(page: Page, grade: '11' | '12', tagUid?: string) {
	const s = uniqueSuffix();
	const learner = { first: `Lea${s}`, surname: `Sur${s}` };
	await page.goto('/admin/people');
	await page.getByLabel('First name').fill(learner.first);
	await page.getByLabel('Surname').fill(learner.surname);
	await page.getByLabel('Grade').selectOption(grade);
	if (tagUid) await page.getByLabel('Tag ID (optional)').fill(tagUid);
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page).toHaveURL(/\/admin\/people\/[^/?]+$/);
	await expect(page.getByRole('heading', { level: 1, name: `${learner.first} ${learner.surname}` })).toBeVisible();
	return learner;
}

test('add a learner; the grade list is limited to 8-12', async ({ page }) => {
	await page.goto('/admin/people');
	const options = await page.getByLabel('Grade').locator('option').allTextContents();
	expect(options).toEqual(['Choose…', '8', '9', '10', '11', '12']);

	const l = await addLearner(page, '11');
	await page.goto('/admin/people?q=' + encodeURIComponent(l.surname));
	const link = page.getByRole('link', { name: new RegExp(`${l.surname}, ${l.first}`) });
	await expect(link).toContainText('Grade 11');
	await expect(link).toContainText('Tag: no');
});

test('edit a learner and keep the change after a reload', async ({ page }) => {
	const l = await addLearner(page, '11');
	const newSurname = l.surname + 'x';
	await page.getByLabel('Surname').fill(newSurname);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status')).toHaveText('Saved.');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${l.first} ${newSurname}`);
	await page.reload();
	await expect(page.getByLabel('Surname')).toHaveValue(newSurname);
});

test('assign a tag; it is normalised', async ({ page }) => {
	await addLearner(page, '12');
	const uid = uniqueTagUid();
	const messy = uid.toLowerCase().match(/.{1,2}/g)!.join(':');
	await page.getByLabel('New tag ID').fill(messy);
	await page.getByRole('button', { name: 'Assign tag' }).click();
	await expect(page.getByRole('status')).toHaveText('Tag saved.');
	await expect(page.getByText('Current tag:')).toContainText(uid);
	await expect(page.locator('code')).toHaveText(uid);
});

test('moving a tag from another learner asks for confirmation', async ({ page }) => {
	const uid = uniqueTagUid();
	const a = await addLearner(page, '11', uid);
	const aPath = new URL(page.url()).pathname;
	const b = await addLearner(page, '12');

	await page.getByLabel('New tag ID').fill(uid);
	await page.getByRole('button', { name: 'Assign tag' }).click();
	await expect(page.getByRole('status')).toHaveText(
		`This tag belongs to ${a.first} ${a.surname}. Move it to ${b.first} ${b.surname}?`
	);
	await expect(page.getByText('Current tag:')).toContainText('none');
	await page.getByRole('button', { name: 'Move tag' }).click();
	await expect(page.getByRole('status')).toHaveText('Tag saved.');
	await expect(page.locator('code')).toHaveText(uid);

	await page.goto(aPath);
	await expect(page.getByText('Current tag:')).toContainText('none');
});

test('erase needs the exact word ERASE', async ({ page }) => {
	const l = await addLearner(page, '11');
	const path = new URL(page.url()).pathname;
	await page.getByLabel('Type ERASE to confirm').fill('erase');
	await page.getByRole('button', { name: 'Erase learner' }).click();
	await expect(page.getByRole('status')).toHaveText('Type ERASE to confirm.');
	expect(new URL(page.url()).pathname).toBe(path);

	await page.getByLabel('Type ERASE to confirm').fill('ERASE');
	await page.getByRole('button', { name: 'Erase learner' }).click();
	await expect(page).toHaveURL(/\/admin\/people\?erased=1$/);
	await expect(page.getByRole('status')).toHaveText('Learner erased.');

	await page.goto('/admin/people?q=' + encodeURIComponent(l.surname));
	await expect(page.getByText('No learners found.')).toBeVisible();
});

test('no values carry over between learners', async ({ page }) => {
	const a = await addLearner(page, '11');
	await page.goto('/admin/people');
	// B is added from the list page, then we go A -> list -> B client-side
	const s = uniqueSuffix();
	const b = { first: `Bea${s}`, surname: `Bur${s}` };
	await page.getByLabel('First name').fill(b.first);
	await page.getByLabel('Surname').fill(b.surname);
	await page.getByLabel('Grade').selectOption('12');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${b.first} ${b.surname}`);

	const open = async (who: { first: string; surname: string }) => {
		await page.getByRole('link', { name: '← All learners' }).click();
		await page.getByLabel('Search').fill(who.surname);
		await page.getByRole('button', { name: 'Search' }).click();
		await page.getByRole('link', { name: new RegExp(`${who.surname}, ${who.first}`) }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${who.first} ${who.surname}`);
	};
	const expectB = async () => {
		await expect(page.getByLabel('First name')).toHaveValue(b.first);
		await expect(page.getByLabel('Surname')).toHaveValue(b.surname);
		await expect(page.getByLabel('Grade')).toHaveValue('12');
	};

	// 1. Unsaved edit on A must not appear on B
	await open(a);
	await page.getByLabel('First name').fill('Unsaved typing');
	await open(b);
	await expectB();

	// 2. A saved edit on A must not appear on B
	await open(a);
	await page.getByLabel('First name').fill(a.first + 'z');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status')).toHaveText('Saved.');
	await open({ first: b.first, surname: b.surname });
	await expectB();
});
