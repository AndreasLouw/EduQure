import { describe, it, expect } from 'vitest';
import { parseRegisterForm, parseExtraTimes, statusField, hwField, HW_CHECKED_FIELD } from './register-form';

const fd = (o: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(o)) f.set(k, v);
	return f;
};

describe('parseRegisterForm', () => {
	it('reads only the given ids and skips empty status', () => {
		const f = fd({
			[statusField('a')]: 'present',
			[statusField('b')]: '',
			[statusField('evil')]: 'present',
			[hwField('evil')]: 'on',
			other: 'x'
		});
		const r = parseRegisterForm(f, ['a', 'b', 'c'], 'class');
		expect(r.entries).toEqual([{ personId: 'a', status: 'present', homeworkDone: null }]);
	});

	it('passes unknown statuses through for the repo to reject', () => {
		const r = parseRegisterForm(fd({ [statusField('a')]: 'late' }), ['a'], 'choir');
		expect(r.entries[0].status).toBe('late');
	});

	it('homeworkChecked is true only for class + on', () => {
		const on = fd({ [HW_CHECKED_FIELD]: 'on' });
		expect(parseRegisterForm(on, [], 'class').homeworkChecked).toBe(true);
		expect(parseRegisterForm(on, [], 'choir').homeworkChecked).toBe(false);
		expect(parseRegisterForm(fd({}), [], 'class').homeworkChecked).toBe(false);
	});

	it('switch off: a ticked box still gives null', () => {
		const f = fd({ [statusField('a')]: 'present', [hwField('a')]: 'on' });
		expect(parseRegisterForm(f, ['a'], 'class').entries[0].homeworkDone).toBeNull();
	});

	it('switch on: present ticked true, unticked false, others null', () => {
		const f = fd({
			[HW_CHECKED_FIELD]: 'on',
			[statusField('a')]: 'present',
			[hwField('a')]: 'on',
			[statusField('b')]: 'present',
			[statusField('c')]: 'excused',
			[hwField('c')]: 'on',
			[statusField('d')]: 'absent'
		});
		const r = parseRegisterForm(f, ['a', 'b', 'c', 'd'], 'class');
		expect(r.entries.map((e) => e.homeworkDone)).toEqual([true, false, null, null]);
	});

	it('ignores hw for choir', () => {
		const f = fd({ [HW_CHECKED_FIELD]: 'on', [statusField('a')]: 'present', [hwField('a')]: 'on' });
		expect(parseRegisterForm(f, ['a'], 'choir').entries[0].homeworkDone).toBeNull();
	});
});

describe('parseExtraTimes', () => {
	it('needs both values', () => {
		expect(parseExtraTimes(fd({ startsAt: '09:00', endsAt: '10:00' }))).toEqual({ startsAt: '09:00', endsAt: '10:00' });
		expect(parseExtraTimes(fd({ startsAt: '09:00' }))).toBeUndefined();
		expect(parseExtraTimes(fd({ startsAt: '09:00', endsAt: '' }))).toBeUndefined();
	});
});
