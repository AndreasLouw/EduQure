import { resolve } from 'node:path';
import { openDb } from '../../src/lib/server/db';
import { createRepos } from '../../src/lib/server/repo';
import { sastYear } from '../../src/lib/server/time';
import { APP_DIR } from './support/env';
import { nthWeekday } from './support/dates';

export interface SeedManifest {
	project: string;
	emails: { admin: string; teacher: string; teacher2: string; stranger: string };
	displayNames: { admin: string; teacher: string; teacher2: string };
	learners: Record<string, { id: string; name: string; surname: string; grade: number; tagUid: string | null }>;
	groups: Record<string, { id: string; name: string; year: number }>;
	device: { id: string; name: string; token: string };
	years: { current: number; last: number };
	/** Registers for the report groups: `choirDates` and `classDates` are the three held sessions; `notHeldDate` is scheduled with no session */
	reports: { choirDates: string[]; notHeldDate: string; classDates: string[] };
}

const actor = { type: 'system' as const, id: 'e2e-seed' };

/** Migrate and fill one project's database, only through repo functions (so every write is audited). */
export function seed(dbPath: string, project: string): SeedManifest {
	const { db, sqlite } = openDb({ path: dbPath, migrationsFolder: resolve(APP_DIR, 'drizzle') });
	try {
		const repos = createRepos(db);
		const current = sastYear(new Date());
		const last = current - 1;
		const emails = {
			admin: `admin.${project}@example.test`,
			teacher: `teacher.${project}@example.test`,
			teacher2: `teacher2.${project}@example.test`,
			stranger: `stranger.${project}@example.test`
		};
		const displayNames = { admin: 'Ada Admin', teacher: 'Thandi Teacher', teacher2: 'Tebogo Teacher' };

		repos.teachers.add(actor, { email: emails.admin, role: 'admin', displayName: displayNames.admin });
		repos.teachers.add(actor, { email: emails.teacher, role: 'teacher', displayName: displayNames.teacher });
		repos.teachers.add(actor, { email: emails.teacher2, role: 'teacher', displayName: displayNames.teacher2 });

		const learnerData: Record<string, { name: string; surname: string; grade: number; tagUid?: string }> = {
			ayanda: { name: 'Ayanda', surname: 'Dlamini', grade: 10, tagUid: '04A1B2C3D401' },
			bongani: { name: 'Bongani', surname: 'Khumalo', grade: 10 },
			chantel: { name: 'Chantel', surname: 'Botha', grade: 10 },
			deon: { name: 'Deon', surname: 'Pretorius', grade: 11 },
			elize: { name: 'Elize', surname: 'Naidoo', grade: 12 },
			farai: { name: 'Farai', surname: 'Moyo', grade: 8 },
			scan: { name: 'Sipho', surname: 'Scanner', grade: 11, tagUid: '04A1B2C3D4FF' },
			free1: { name: 'Gugu', surname: 'Zulu', grade: 9 },
			free2: { name: 'Henk', surname: 'Venter', grade: 9 },
			free3: { name: 'Imani', surname: 'Okoye', grade: 9 },
			lerato: { name: 'Lerato', surname: 'Mokoena', grade: 11 },
			pieter: { name: 'Pieter', surname: 'Smit', grade: 12 },
			naledi: { name: 'Naledi', surname: 'Sithole', grade: 11 }
		};
		const learners: SeedManifest['learners'] = {};
		for (const [key, l] of Object.entries(learnerData)) {
			const p = repos.people.add(actor, l);
			learners[key] = { id: p.id, name: l.name, surname: l.surname, grade: l.grade, tagUid: l.tagUid ?? null };
		}

		const groups: SeedManifest['groups'] = {};
		const makeGroup = (
			key: string,
			type: 'class' | 'choir',
			name: string,
			year: number,
			members: string[],
			teacher: string,
			weekdays: number[],
			startsAt: string,
			endsAt: string
		) => {
			const g = repos.groups.create(actor, { type, name, year });
			groups[key] = { id: g.id, name, year };
			if (members.length) repos.groups.addMembers(actor, g.id, members.map((m) => learners[m].id));
			repos.groups.assignTeacher(actor, g.id, teacher);
			for (const weekday of weekdays) repos.groups.addSchedule(actor, g.id, { weekday, startsAt, endsAt });
		};
		makeGroup('class10a', 'class', 'E2E Class 10A', last, ['ayanda', 'bongani', 'chantel'], emails.teacher, [1, 2, 3, 4, 5], '07:30', '08:15');
		makeGroup('choir', 'choir', 'E2E Senior Choir', last, ['ayanda', 'deon', 'elize'], emails.teacher, [4], '16:00', '17:30');
		makeGroup('other', 'class', 'E2E Other Class', last, ['farai'], emails.teacher2, [1, 2, 3, 4, 5], '07:30', '08:15');
		makeGroup('scan', 'choir', 'E2E Scan Choir', current, ['scan'], emails.teacher, [1, 2, 3, 4, 5, 6, 7], '00:00', '23:59');

		makeGroup('reportChoir', 'choir', 'E2E Report Choir', last, ['lerato', 'pieter', 'naledi'], emails.teacher, [4], '16:00', '17:30');
		makeGroup('reportClass', 'class', 'E2E Report Class', last, ['lerato', 'pieter', 'naledi'], emails.teacher, [1], '07:30', '08:15');

		// Registers for the reports spec (expected results are in reports.spec.ts)
		const admin = { email: emails.admin, role: 'admin' as const };
		const choirDates = [1, 2, 3].map((n) => nthWeekday(last, 2, 4, n));
		const notHeldDate = nthWeekday(last, 2, 4, 4);
		const classDates = [1, 2, 3].map((n) => nthWeekday(last, 2, 1, n));
		const L = (k: string) => learners[k].id;
		const entry = (k: string, status: string, homeworkDone: boolean | null = null) => ({ personId: L(k), status, homeworkDone });
		const saveRegister = (groupKey: string, date: string, entries: ReturnType<typeof entry>[], homeworkChecked = false) =>
			repos.register.save(admin, actor, { groupId: groups[groupKey].id, date, entries, homeworkChecked });
		saveRegister('reportChoir', choirDates[0], [entry('lerato', 'present'), entry('pieter', 'excused'), entry('naledi', 'absent')]);
		saveRegister('reportChoir', choirDates[1], [entry('lerato', 'present'), entry('pieter', 'present')]);
		saveRegister('reportChoir', choirDates[2], [entry('lerato', 'excused'), entry('pieter', 'absent'), entry('naledi', 'present')]);
		saveRegister('reportClass', classDates[0], [entry('lerato', 'present', true), entry('pieter', 'present', false), entry('naledi', 'present', true)], true);
		saveRegister('reportClass', classDates[1], [entry('lerato', 'present'), entry('pieter', 'present')], false);
		saveRegister('reportClass', classDates[2], [entry('lerato', 'present', true), entry('pieter', 'absent')], true);

		// Naledi leaves the class: she keeps her one row in history but is not a row in the class reports
		repos.groups.removeMember(actor, groups.reportClass.id, learners.naledi.id);

		const { device, token } = repos.devices.create(actor, { name: 'E2E Reader' });

		return {
			project,
			emails,
			displayNames,
			learners,
			groups,
			device: { id: device.id, name: device.name, token },
			years: { current, last },
			reports: { choirDates, notHeldDate, classDates }
		};
	} finally {
		sqlite.close();
	}
}
