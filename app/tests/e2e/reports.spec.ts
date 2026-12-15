import { readFileSync } from 'node:fs';
import { test, expect } from './support/fixtures';
import type { Locator, Page } from '@playwright/test';
import type { SeedManifest } from './seed';
import { auditCount } from './support/db';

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

type Hist = { date: string; group: string; status: string; time: string; homework: string; csvHw: string };
const CHOIR = 'E2E Report Choir';
const CLASS = 'E2E Report Class';
const byDateThenGroup = (a: Hist, b: Hist) => a.date.localeCompare(b.date) || a.group.localeCompare(b.group);
const choirRow = (date: string, status: string): Hist => ({ date, group: CHOIR, status, time: '—', homework: '', csvHw: '' });
const classRow = (date: string, status: string, hw: string): Hist => ({ date, group: CLASS, status, time: '—', homework: hw, csvHw: hw });
const leratoRows = (seed: SeedManifest): Hist[] =>
	[
		choirRow(seed.reports.choirDates[0], 'Present'),
		choirRow(seed.reports.choirDates[1], 'Present'),
		choirRow(seed.reports.choirDates[2], 'Excused'),
		classRow(seed.reports.classDates[0], 'Present', 'Done'),
		classRow(seed.reports.classDates[1], 'Present', 'Not checked'),
		classRow(seed.reports.classDates[2], 'Present', 'Done')
	].sort(byDateThenGroup);
const nalediRows = (seed: SeedManifest): Hist[] =>
	[
		choirRow(seed.reports.choirDates[0], 'Absent'),
		choirRow(seed.reports.choirDates[1], 'Absent (not marked)'),
		choirRow(seed.reports.choirDates[2], 'Present'),
		classRow(seed.reports.classDates[0], 'Present', 'Done')
	].sort(byDateThenGroup);
const tableRows = (page: Page) =>
	page
		.locator('tbody tr')
		.evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => (c.textContent ?? '').trim())));
const expected = (rows: Hist[]) => rows.map((r) => [r.date, r.group, r.status, r.time, r.homework]);
const historyCsvLines = (rows: Hist[]) => [
	'Date,Group,Status,Time in,Homework',
	...rows.map((r) => `${r.date},${r.group},${r.status},,${r.csvHw}`)
];
const HOMEWORK_LINES = ['Name,Done,Checked,%', 'Lerato Mokoena,2,2,100.0%', 'Pieter Smit,0,1,0.0%'];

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

test('the homework link is only on class groups', async ({ page, seed }) => {
	await page.goto('/reports');
	await expect(page.locator('.card', { hasText: CHOIR }).getByRole('link', { name: 'Homework' })).toHaveCount(0);
	await page.locator('.card', { hasText: CLASS }).getByRole('link', { name: 'Homework' }).click();
	await expect(page).toHaveURL(new RegExp(`/reports/${seed.groups.reportClass.id}/homework$`));
});

test('the homework summary counts only checked sessions', async ({ page, seed }) => {
	await page.goto(`/reports/${seed.groups.reportClass.id}/homework`);
	await expect(page.getByRole('heading', { name: `${CLASS}: homework ${seed.years.last}` })).toBeVisible();
	await expect(page.getByText('Homework was checked at 2 of 3 sessions')).toBeVisible();
	await expect(cells(page, 'Lerato Mokoena')).toHaveText(['2', '2', '100.0%']);
	await expect(cells(page, 'Pieter Smit')).toHaveText(['0', '1', '0.0%']);
	await expect(row(page, 'Naledi Sithole')).toHaveCount(0);
	expect((await page.goto(`/reports/${seed.groups.reportChoir.id}/homework`))?.status()).toBe(404);
});

test('learner history opens from the yearly report', async ({ page, seed }, testInfo) => {
	const id = seed.learners.lerato.id;
	await page.goto(`/reports/${seed.groups.reportChoir.id}`);
	const before = auditCount(testInfo.project.name, 'learner.history.view', id);
	await page.getByRole('link', { name: 'Lerato Mokoena' }).click();
	await expect(page).toHaveURL(new RegExp(`/reports/learners/${id}\\?year=${seed.years.last}$`));
	await expect(page.getByRole('heading', { name: 'Lerato Mokoena' })).toBeVisible();
	expect(await tableRows(page)).toEqual(expected(leratoRows(seed)));
	await expect(page.locator('.card', { hasText: CHOIR })).toContainText('Present 2 · Excused 1 · Absent 0 · 100.0%');
	await expect(page.locator('.card', { hasText: CLASS })).toContainText('Homework 2/2 (100.0%)');
	expect(auditCount(testInfo.project.name, 'learner.history.view', id)).toBe(before + 1);
});

test('former members still appear in history', async ({ page, seed }) => {
	await page.goto(`/reports/learners/${seed.learners.naledi.id}?year=${seed.years.last}`);
	expect(await tableRows(page)).toEqual(expected(nalediRows(seed)));
	await expect(page.locator('.card', { hasText: CLASS })).toContainText('Former member');
	await expect(page.locator('.card', { hasText: CLASS })).toContainText('Homework 1/1 (100.0%)');
	await expect(page.locator('.card', { hasText: CHOIR })).toContainText('33.3%');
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

	test('hovering a learner link writes no audit row', async ({ page, seed }, testInfo) => {
		const id = seed.learners.pieter.id;
		await page.goto(`/reports/${seed.groups.reportChoir.id}`);
		const before = auditCount(testInfo.project.name, 'learner.history.view', id);
		const seen: string[] = [];
		page.on('request', (r) => {
			if (r.url().includes('/reports/learners/')) seen.push(r.url());
		});
		await page.getByRole('link', { name: 'Pieter Smit' }).hover();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(500);
		expect(seen).toEqual([]);
		expect(auditCount(testInfo.project.name, 'learner.history.view', id)).toBe(before);
	});

	test('the history CSV downloads and is audited as an export only', async ({ page, seed }, testInfo) => {
		const id = seed.learners.lerato.id;
		await page.goto(`/reports/learners/${id}?year=${seed.years.last}`);
		const p = testInfo.project.name;
		const [exports, views] = [auditCount(p, 'export.csv', id), auditCount(p, 'learner.history.view', id)];
		const [download] = await Promise.all([
			page.waitForEvent('download'),
			page.getByRole('link', { name: 'Download CSV' }).click()
		]);
		const name = download.suggestedFilename();
		expect(name).toBe(`learner-history-${seed.years.last}.csv`);
		expect(name).not.toMatch(/lerato|mokoena/);
		expect(linesOf(readFileSync((await download.path())!, 'utf8'))).toEqual(historyCsvLines(leratoRows(seed)));
		expect(auditCount(p, 'export.csv', id)).toBe(exports + 1);
		expect(auditCount(p, 'learner.history.view', id)).toBe(views);
	});

	test('the homework CSV downloads', async ({ page, seed }) => {
		await page.goto(`/reports/${seed.groups.reportClass.id}/homework`);
		const [download] = await Promise.all([
			page.waitForEvent('download'),
			page.getByRole('link', { name: 'Download CSV' }).click()
		]);
		expect(download.suggestedFilename()).toMatch(/^homework-\d{4}-e2e-report-class\.csv$/);
		expect(linesOf(readFileSync((await download.path())!, 'utf8'))).toEqual(HOMEWORK_LINES);
	});

	test('the homework and history endpoints are protected and well-formed', async ({ page, seed }) => {
		const hw = await page.request.get(`/reports/${seed.groups.reportClass.id}/homework.csv`);
		const hist = await page.request.get(`/reports/learners/${seed.learners.lerato.id}/history.csv?year=${seed.years.last}`);
		for (const [res, prefix] of [
			[hw, 'attachment; filename="homework-'],
			[hist, 'attachment; filename="learner-history-']
		] as const) {
			expect(res.status()).toBe(200);
			expect(res.headers()['content-type']).toBe('text/csv; charset=utf-8');
			expect(res.headers()['content-disposition']).toContain(prefix);
			expect(res.headers()['cache-control']).toBe('no-store');
		}
		expect(linesOf(Buffer.from(await hw.body()).toString('utf8'))).toEqual(HOMEWORK_LINES);
		expect(linesOf(Buffer.from(await hist.body()).toString('utf8'))).toEqual(historyCsvLines(leratoRows(seed)));
		expect((await page.request.get(`/reports/${seed.groups.reportChoir.id}/homework.csv`)).status()).toBe(404);
		expect((await page.request.get(`/reports/learners/${seed.learners.farai.id}/history.csv`)).status()).toBe(404);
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
		for (const path of [
			`/reports/${seed.groups.reportClass.id}/homework.csv`,
			`/reports/learners/${seed.learners.lerato.id}/history.csv`
		]) {
			const r = await request.get(path, { maxRedirects: 0 });
			expect(r.status()).toBe(303);
			expect(r.headers()['location']).toMatch(/^\/login\?next=/);
		}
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
		expect((await page.goto(`/reports/learners/${seed.learners.lerato.id}`))?.status()).toBe(404);
		expect((await page.goto(`/reports/${seed.groups.reportClass.id}/homework`))?.status()).toBe(404);
		expect((await page.request.get(`/reports/learners/${seed.learners.lerato.id}/history.csv`)).status()).toBe(404);
		expect((await page.request.get(`/reports/${seed.groups.reportClass.id}/homework.csv`)).status()).toBe(404);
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

	test('learner history and exports are in the audit log, without names', async ({ page, seed }) => {
		const lerato = seed.learners.lerato.id;
		await page.goto(`/admin/people/${lerato}`);
		await page.getByRole('link', { name: 'Attendance history' }).click();
		await expect(page).toHaveURL(new RegExp(`/reports/learners/${lerato}$`));
		await expect(page.getByText(`Attendance ${seed.years.last}`)).toBeVisible();
		expect(await tableRows(page)).toHaveLength(6);
		await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download CSV' }).click()]);
		await page.goto(`/reports/${seed.groups.reportClass.id}/homework`);
		await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download CSV' }).click()]);
		expect((await page.goto(`/reports/learners/${seed.learners.farai.id}`))?.status()).toBe(200);

		const checks: [string, string, string][] = [
			[`action=learner.history.view&entity=${lerato}`, 'learner.history.view', `"year":${seed.years.last}`],
			[`action=export.csv&entity=${lerato}`, 'export.csv', '"report":"learner_history"'],
			[`action=export.csv&entity=${seed.groups.reportClass.id}`, 'export.csv', '"report":"homework"']
		];
		for (const [query, action, changes] of checks) {
			await page.goto(`/admin/audit?${query}`);
			const first = page.locator('tbody tr').first();
			await expect(first).toContainText(action);
			await expect(first).toContainText(seed.emails.admin);
			await expect(first).toContainText(changes);
			const text = (await page.locator('tbody').innerText()).toLowerCase();
			for (const s of ['lerato', 'mokoena', 'pieter', 'smit', 'learner-history-', 'homework-2']) expect(text).not.toContain(s);
		}
	});
});
