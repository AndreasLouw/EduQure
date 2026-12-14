#!/usr/bin/env node
// Refuse to deploy while the register is in use.
// Litestream allows one writer; during a Cloud Run deploy the old and new
// revisions briefly overlap and writes made in that gap can be lost.
// Override (e.g. an urgent fix after confirming nobody is using the app):
//   DEPLOY_GUARD_OVERRIDE=1

/** Usage windows in SAST. weekday: 1 = Monday ... 7 = Sunday */
export const USAGE_WINDOWS = [
	{ weekdays: [1, 2, 3, 4, 5], from: '06:30', to: '09:00', label: 'weekday morning register' },
	{ weekdays: [4], from: '16:00', to: '20:00', label: 'Thursday choir practice' }
];

/** Weekday (1-7) and "HH:MM" in Africa/Johannesburg for a given instant */
export function sastParts(date) {
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone: 'Africa/Johannesburg',
		weekday: 'short',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(date);
	const get = (t) => parts.find((p) => p.type === t).value;
	const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1;
	return { weekday, time: `${get('hour')}:${get('minute')}` };
}

/** The usage window active at `date`, or null when it is safe to deploy */
export function activeWindow(date, windows = USAGE_WINDOWS) {
	const { weekday, time } = sastParts(date);
	return windows.find((w) => w.weekdays.includes(weekday) && time >= w.from && time < w.to) ?? null;
}

const isMain = import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('deploy-guard.mjs');
if (isMain) {
	const w = activeWindow(new Date());
	if (w && process.env.DEPLOY_GUARD_OVERRIDE !== '1') {
		console.error(`Refusing to deploy during the ${w.label} (${w.from}-${w.to} SAST).`);
		console.error('Deploy outside usage windows, or set DEPLOY_GUARD_OVERRIDE=1 if nobody is using the app.');
		process.exit(1);
	}
	console.log(w ? `deploy-guard: overridden during ${w.label}` : 'deploy-guard: ok, outside usage windows');
}
