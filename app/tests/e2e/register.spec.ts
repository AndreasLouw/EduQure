import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { nthWeekday } from './support/dates';
import { attendanceFor } from './support/db';
import { addDays, sastDate, sastTime } from '../../src/lib/server/time';
import type { Page } from '@playwright/test';
import type { SeedManifest } from './seed';

test.use({ role: 'teacher' });

type Learner = SeedManifest['learners'][string];
type Label = 'Present' | 'Excused' | 'Absent';

const row = (page: Page, l: Learner) => page.getByRole('group', { name: new RegExp(`${l.surname}, ${l.name}`) });
const mark = (page: Page, l: Learner, label: Label) => row(page, l).getByText(label, { exact: true }).click();
/** Assert which radio is checked; null means none is. */
async function expectChecked(page: Page, l: Learner, label: Label | null) {
	for (const option of ['Present', 'Excused', 'Absent'] as const) {
		await expect(row(page, l).getByRole('radio', { name: option }), `${l.name} ${option}`).toBeChecked({
			checked: option === label
		});
	}
}
const openRegister = (page: Page, groupId: string, date?: string) =>
	page.goto(`/register/${groupId}` + (date ? `?date=${date}` : ''));
const header = (page: Page) => page.locator('p.window');
const status = (page: Page) => page.getByRole('status');
const save = (page: Page) => page.getByRole('button', { name: 'Save' }).click();

test('a teacher sees only their own groups', async ({ page, seed }) => {
	await page.goto('/register');
	for (const key of ['scan', 'class10a', 'choir']) {
		await expect(page.getByRole('link', { name: new RegExp(seed.groups[key].name) })).toBeVisible();
	}
	await expect(page.getByRole('heading', { name: 'Previous years' })).toBeVisible();
	await expect(page.getByRole('link', { name: new RegExp(seed.groups.other.name) })).toHaveCount(0);
	const res = await page.goto(`/register/${seed.groups.other.id}`);
	expect(res?.status()).toBe(404);
});

test('save keeps the choices and a second save has nothing to save', async ({ page, seed }, testInfo) => {
	const { ayanda, bongani, chantel } = seed.learners;
	const d = nthWeekday(seed.years.last, 2, 1, 1 + testInfo.retry);
	await openRegister(page, seed.groups.class10a.id, d);
	await expect(header(page)).toContainText('Scheduled 07:30–08:15');
	await mark(page, ayanda, 'Present');
	await mark(page, bongani, 'Excused');
	await mark(page, chantel, 'Absent');
	await expect(status(page)).toHaveText('3 unsaved');
	await save(page);
	await expect(status(page)).toHaveText('Saved 3 change(s).');
	await expectChecked(page, ayanda, 'Present');
	await expectChecked(page, bongani, 'Excused');
	await expectChecked(page, chantel, 'Absent');
	await expect(header(page)).toContainText('Session 07:30–08:15');
	await save(page);
	await expect(status(page)).toHaveText('No changes to save.');
});

test('changing date and coming back carries nothing over', async ({ page, seed }, testInfo) => {
	const { ayanda, bongani, chantel } = seed.learners;
	const d1 = nthWeekday(seed.years.last, 3, 1, 1 + testInfo.retry);
	const d2 = addDays(d1, 1);
	await openRegister(page, seed.groups.class10a.id, d1);
	await mark(page, ayanda, 'Present');
	await mark(page, bongani, 'Excused');
	await mark(page, chantel, 'Absent');
	await save(page);
	await expect(status(page)).toHaveText('Saved 3 change(s).');

	await page.getByLabel('Other date').fill(d2);
	await expect(page).toHaveURL(new RegExp(`date=${d2}$`));
	for (const l of [ayanda, bongani, chantel]) await expectChecked(page, l, null);
	await mark(page, ayanda, 'Absent'); // deliberately not saved

	await page.getByLabel('Recent').selectOption(d1);
	await expect(page).toHaveURL(new RegExp(`date=${d1}$`));
	await expectChecked(page, ayanda, 'Present');
	await expectChecked(page, bongani, 'Excused');
	await expectChecked(page, chantel, 'Absent');

	await page.reload();
	await expectChecked(page, ayanda, 'Present');
	await expectChecked(page, bongani, 'Excused');
	await expectChecked(page, chantel, 'Absent');

	await openRegister(page, seed.groups.class10a.id, d2);
	for (const l of [ayanda, bongani, chantel]) await expectChecked(page, l, null);
});

test('an ad-hoc date asks for its own times', async ({ page, seed }, testInfo) => {
	const { ayanda } = seed.learners;
	const s = nthWeekday(seed.years.last, 4, 6, 1 + testInfo.retry); // a Saturday; the class meets Mon-Fri
	await openRegister(page, seed.groups.class10a.id);
	await page.getByLabel('Other date').fill(s);
	await expect(page).toHaveURL(new RegExp(`date=${s}$`));
	await expect(header(page)).toContainText('Extra session');
	await page.getByLabel('Start', { exact: true }).fill('10:00');
	await page.getByLabel('End', { exact: true }).fill('11:00');
	await mark(page, ayanda, 'Present');
	await save(page);
	await expect(status(page)).toHaveText('Saved 1 change(s).');

	await page.reload();
	await expect(header(page)).toContainText('Session 10:00–11:00');
	await expect(page.getByLabel('Start', { exact: true })).toHaveCount(0);
	await expect(page.getByLabel('End', { exact: true })).toHaveCount(0);
	await expectChecked(page, ayanda, 'Present');
});

test('the homework switch stores nothing while it is off', async ({ page, seed }, testInfo) => {
	const { ayanda, bongani, chantel } = seed.learners;
	const d = nthWeekday(seed.years.last, 5, 3, 1 + testInfo.retry);
	const hwSwitch = page.getByRole('switch', { name: 'Homework checked today' });
	const hw = (l: Learner) => row(page, l).getByLabel('Homework done');

	await openRegister(page, seed.groups.class10a.id, d);
	await expect(hwSwitch).not.toBeChecked();
	await expect(page.getByLabel('Homework done')).toHaveCount(0);
	await mark(page, ayanda, 'Present');
	await mark(page, bongani, 'Present');
	await mark(page, chantel, 'Absent');
	await save(page);
	await expect(status(page)).toHaveText('Saved 3 change(s).');
	await page.reload();
	await expect(hwSwitch).not.toBeChecked();

	await hwSwitch.check();
	await expect(hw(ayanda)).toBeVisible();
	await expect(hw(bongani)).toBeVisible();
	await expect(hw(chantel)).toHaveCount(0);
	await hw(ayanda).check();
	await save(page);
	await expect(status(page)).toHaveText('Saved 2 change(s).');
	await page.reload();
	await expect(hwSwitch).toBeChecked();
	await expect(hw(ayanda)).toBeChecked();
	await expect(hw(bongani)).not.toBeChecked();
	await expect(hw(chantel)).toHaveCount(0);

	await hwSwitch.uncheck();
	await save(page);
	await expect(status(page)).toHaveText('Saved 2 change(s).');
	await page.reload();
	await expect(hwSwitch).not.toBeChecked();
	await expect(page.getByLabel('Homework done')).toHaveCount(0);
});

test('a choir register has no homework', async ({ page, seed }) => {
	await openRegister(page, seed.groups.choir.id, nthWeekday(seed.years.last, 6, 4, 1));
	await expect(header(page)).toContainText('Scheduled 16:00–17:30');
	await expect(page.getByRole('switch')).toHaveCount(0);
	await expect(page.getByLabel('Homework done')).toHaveCount(0);
});

// Scans must be recent and not in the future, so this uses "today" (SAST) in the
// current-year group. A run in the minute around 00:00 SAST could map the scan to
// the other day; that is accepted.
test('a late scan upgrades a manual absent and sets upgraded_at', async ({ page, request, seed }, testInfo) => {
	const { scan } = seed.learners;
	const project = testInfo.project.name;
	const today = sastDate(new Date());

	await openRegister(page, seed.groups.scan.id);
	await mark(page, scan, 'Absent');
	await save(page);
	await expect(status(page)).toHaveText(/^(Saved 1 change\(s\)\.|No changes to save\.)$/);
	await expectChecked(page, scan, 'Absent');

	const before = new Date().toISOString();
	const at = new Date(Date.now() - 1000).toISOString();
	const id = randomUUID();
	const res = await request.post('/api/device/scans', {
		headers: { Authorization: `Bearer ${seed.device.token}` },
		data: { scans: [{ id, tagUid: scan.tagUid, at }] }
	});
	expect(res.status()).toBe(200);
	expect((await res.json()).accepted).toContain(id);

	await page.reload();
	await expectChecked(page, scan, 'Present');
	await expect(row(page, scan).locator('legend')).toContainText(`tag ${sastTime(new Date(at))}`);

	const att = attendanceFor(project, seed.groups.scan.id, today, scan.id);
	expect(att).toMatchObject({
		status: 'present',
		source: 'tag',
		timeIn: new Date(at).toISOString(),
		updatedBy: seed.device.id
	});
	expect(att?.upgradedAt).toBeTruthy();
	expect(att!.upgradedAt! >= before).toBe(true);
});
