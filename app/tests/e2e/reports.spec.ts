import { readFileSync } from 'node:fs';
import { test, expect } from './support/fixtures';
import type { Locator, Page } from '@playwright/test';
import type { SeedManifest } from './seed';

test.use({ role: 'teacher' });

const row = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(name) });
const cells = (page: Page, name: string): Locator => row(page, name).getByRole('cell');

function choirLines(seed: SeedManifest) {
	return [
		`Name,${seed.reports.choirDates.join(',')},Total,%`,
		'Lerato Mokoena,✅,✅,📝,2,100.0%',
		'Pieter Smit,📝,✅,❌,1,50.0%',
		'Naledi Sithole,❌,❌,✅,1,33.3%'
	];
}
/** Strip the BOM and split into lines; row order follows the report (surname, then name) */
const linesOf = (text: string) => {
	expect(text.startsWith('﻿')).toBe(true);
	return text.slice(1).split('\r\n');
};
const sameLines = (actual: string[], seed: SeedManifest) => {
	const [head, ...rest] = choirLines(seed);
	expect(actual[0]).toBe(head);
	expect(actual.slice(1).sort()).toEqual(rest.sort());
};

test('the reports list shows only own groups', async ({ page, seed }) => {
	await page.goto('/');
	await page.getByRole('navigation').getByRole('link', { name: 'Reports' }).click();
	await expect(page).toHaveURL(/\/reports$/);
	await expect(page.getByRole('heading', { name: 'Previous years' })).toBeVisible();
	await expect(page.getByText('E2E Report Choir')).toBeVisible();
	await expect(page.getByText('E2E Report Class')).toBeVisible();
	await expect(page.getByText(seed.groups.other.name)).toHaveCount(0);
	await page.locator('.card', { hasText: 'E2E Report Choir' }).getByRole('link', { name: 'Attendance' }).click();
	await expect(page).toHaveURL(new RegExp(`/reports/${seed.groups.reportChoir.id}$`));
	const res = await page.goto(`/reports/${seed.groups.other.id}`);
	expect(res?.status()).toBe(404);
});

test('the yearly report matches the registers', async ({ page, seed }, testInfo) => {
	await page.goto(`/reports/${seed.groups.reportChoir.id}`);
	await expect(page.getByRole('heading', { name: `E2E Report Choir: attendance ${seed.years.last}` })).toBeVisible();
	await expect(page.getByRole('columnheader')).toHaveText(['Name', ...seed.reports.choirDates, 'Total', '%']);
	await expect(page.getByRole('columnheader', { name: seed.reports.notHeldDate })).toHaveCount(0);
	await expect(page.getByText('3 sessions held')).toBeVisible();
	await expect(cells(page, 'Lerato Mokoena')).toHaveText([/Present/, /Present/, /Excused/, '2', '100.0%']);
	await expect(cells(page, 'Pieter Smit')).toHaveText([/Excused/, /Present/, /Absent/, '1', '50.0%']);
	await expect(cells(page, 'Naledi Sithole')).toHaveText([/Absent/, /Absent/, /Present/, '1', '33.3%']);

	await page.goto(`/reports/${seed.groups.reportClass.id}`);
	await expect(cells(page, 'Lerato Mokoena')).toHaveText([/Present/, /Present/, /Present/, '3', '100.0%']);
	await expect(cells(page, 'Pieter Smit')).toHaveText([/Present/, /Present/, /Absent/, '2', '66.7%']);

	if (testInfo.project.name === 'mobile') {
		await page.goto(`/reports/${seed.groups.reportChoir.id}`);
		await cells(page, 'Lerato Mokoena').last().scrollIntoViewIfNeeded();
		await expect(row(page, 'Lerato Mokoena').getByRole('rowheader')).toBeInViewport();
	}
});

test.describe('desktop only', () => {
	test.skip(({ isMobile }) => isMobile, 'desktop only');

	test('the yearly CSV downloads in the v1 layout', async ({ page, seed }) => {
		await page.goto(`/reports/${seed.groups.reportChoir.id}`);
		const [download] = await Promise.all([
			page.waitForEvent('download'),
			page.getByRole('link', { name: 'Download CSV' }).click()
		]);
		expect(download.suggestedFilename()).toMatch(/^attendance-\d{4}-e2e-report-choir\.csv$/);
		sameLines(linesOf(readFileSync((await download.path())!, 'utf8')), seed);
	});

	test('the CSV endpoint is protected and well-formed', async ({ page, seed }) => {
		const url = `/reports/${seed.groups.reportChoir.id}/yearly.csv`;
		const res = await page.request.get(url);
		expect(res.status()).toBe(200);
		expect(res.headers()['content-type']).toBe('text/csv; charset=utf-8');
		expect(res.headers()['content-disposition']).toContain('attachment; filename="attendance-');
		expect(res.headers()['cache-control']).toBe('no-store');
		sameLines(linesOf(Buffer.from(await res.body()).toString('utf8')), seed);
		expect((await page.request.get(`/reports/${seed.groups.other.id}/yearly.csv`)).status()).toBe(404);
	});
});

test.describe('signed out', () => {
	test.use({ role: undefined });
	test.skip(({ isMobile }) => isMobile, 'desktop only');

	test('the CSV endpoint redirects to sign-in', async ({ request, seed }) => {
		const res = await request.get(`/reports/${seed.groups.reportChoir.id}/yearly.csv`, { maxRedirects: 0 });
		expect(res.status()).toBe(303);
		expect(res.headers()['location']).toMatch(/^\/login\?next=/);
	});
});

test.describe('another teacher', () => {
	test.use({ role: 'teacher2' });
	test.skip(({ isMobile }) => isMobile, 'desktop only');

	test("cannot read this teacher's group", async ({ page, seed }) => {
		expect((await page.goto(`/reports/${seed.groups.reportChoir.id}`))?.status()).toBe(404);
		expect((await page.request.get(`/reports/${seed.groups.reportChoir.id}/yearly.csv`)).status()).toBe(404);
		await page.goto('/reports');
		await expect(page.getByText('E2E Report Choir')).toHaveCount(0);
	});
});

test.describe('admin', () => {
	test.use({ role: 'admin' });
	test.skip(({ isMobile }) => isMobile, 'desktop only');

	test('a CSV export is in the audit log, without names', async ({ page, seed }) => {
		await page.goto('/reports');
		await expect(page.getByText(seed.groups.other.name)).toBeVisible();
		await page.goto(`/reports/${seed.groups.reportChoir.id}`);
		await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download CSV' }).click()]);
		await page.goto(`/admin/audit?action=export.csv&entity=${seed.groups.reportChoir.id}`);
		const first = page.locator('tbody tr').first();
		await expect(first).toContainText('export.csv');
		await expect(first).toContainText(seed.emails.admin);
		await expect(first).toContainText('"report":"yearly"');
		const text = (await page.locator('tbody').innerText()).toLowerCase();
		for (const s of ['lerato', 'mokoena', 'pieter', 'smit', 'naledi', 'sithole', 'attendance-']) expect(text).not.toContain(s);
	});
});
