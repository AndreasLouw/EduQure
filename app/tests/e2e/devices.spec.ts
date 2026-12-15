import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { uniqueSuffix } from './support/unique';

const scansUrl = '/api/device/scans';
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

test.describe('devices admin', () => {
	test.use({ role: 'admin' });

	test('create a device, see its token once, then revoke it', async ({ page, request }) => {
		const name = `E2E Reader ${uniqueSuffix()}`;
		await page.goto('/admin/devices');
		await page.getByLabel('Name').fill(name);
		await page.getByRole('button', { name: 'Create' }).click();
		await expect(page.getByText(`Token for ${name}`)).toBeVisible();
		const tokenBox = page.getByLabel('Device token');
		await expect(tokenBox).not.toHaveValue('');
		const token = await tokenBox.inputValue();

		const ok = await request.post(scansUrl, { headers: bearer(token), data: { scans: [] } });
		expect(ok.status()).toBe(200);

		await page.reload();
		await expect(page.getByLabel('Device token')).toHaveCount(0);
		const device = page.locator('form').filter({ hasText: name });
		await expect(device).toBeVisible();

		await device.getByRole('button', { name: 'Revoke' }).click();
		await expect(device.getByRole('status')).toHaveText('Tick the box to confirm.');
		await device.getByLabel('Confirm revoke').check();
		await device.getByRole('button', { name: 'Revoke' }).click();
		await expect(device.getByRole('status')).toHaveText('Revoked. This device can no longer upload.');
		await expect(device).toContainText(/revoked \d{4}-\d{2}-\d{2}/);

		const after = await request.post(scansUrl, { headers: bearer(token), data: { scans: [] } });
		expect(after.status()).toBe(401);
	});
});

test.describe('device scan endpoint over HTTP', () => {
	test('rejects missing or wrong credentials', async ({ request }) => {
		expect((await request.post(scansUrl, { data: { scans: [] } })).status()).toBe(401);
		expect(
			(await request.post(scansUrl, { headers: { Authorization: 'Basic x' }, data: { scans: [] } })).status()
		).toBe(401);
	});

	test('validates the body and the batch size', async ({ request, seed }) => {
		const headers = bearer(seed.device.token);
		expect((await request.post(scansUrl, { headers, data: {} })).status()).toBe(400);
		const scans = Array.from({ length: 201 }, () => ({ id: randomUUID(), tagUid: 'AABBCCDD', at: new Date().toISOString() }));
		expect((await request.post(scansUrl, { headers, data: { scans } })).status()).toBe(413);
	});

	test('rejects a scan from the future, accepts a valid one once', async ({ request, seed }) => {
		const headers = bearer(seed.device.token);
		const future = { id: randomUUID(), tagUid: seed.learners.scan.tagUid, at: new Date(Date.now() + 10 * 60_000).toISOString() };
		const res = await request.post(scansUrl, { headers, data: { scans: [future] } });
		expect(res.status()).toBe(200);
		expect((await res.json()).rejected).toEqual([{ id: future.id, reason: 'bad_timestamp' }]);

		const valid = { id: randomUUID(), tagUid: seed.learners.scan.tagUid, at: new Date(Date.now() - 1000).toISOString() };
		const first = await request.post(scansUrl, { headers, data: { scans: [valid] } });
		expect(first.status()).toBe(200);
		expect((await first.json()).accepted).toContain(valid.id);
		const again = await request.post(scansUrl, { headers, data: { scans: [valid] } });
		expect((await again.json()).duplicates).toContain(valid.id);
	});
});

// "Today" is SAST; a run in the minute around 00:00 SAST could map the scan to the
// other day. That is accepted.
test.describe('a scan on the register', () => {
	test.use({ role: 'teacher' });

	test('shows the learner as present with a tag time', async ({ page, request, seed }) => {
		const scan = { id: randomUUID(), tagUid: seed.learners.scan.tagUid, at: new Date(Date.now() - 1000).toISOString() };
		const res = await request.post(scansUrl, { headers: bearer(seed.device.token), data: { scans: [scan] } });
		expect(res.status()).toBe(200);

		await page.goto(`/register/${seed.groups.scan.id}`);
		const { name, surname } = seed.learners.scan;
		const row = page.getByRole('group', { name: new RegExp(`${surname}, ${name}`) });
		await expect(row.getByRole('radio', { name: 'Present' })).toBeChecked();
		await expect(row.locator('legend')).toContainText(/tag \d{2}:\d{2}/);
	});
});
