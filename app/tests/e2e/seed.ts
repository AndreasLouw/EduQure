import { resolve } from 'node:path';
import { openDb } from '../../src/lib/server/db';
import { createRepos } from '../../src/lib/server/repo';
import { sastYear } from '../../src/lib/server/time';
import { APP_DIR } from './support/env';

export interface SeedManifest {
	project: string;
	emails: { admin: string; teacher: string; teacher2: string; stranger: string };
	displayNames: { admin: string; teacher: string; teacher2: string };
	learners: Record<string, { id: string; name: string; surname: string; grade: number; tagUid: string | null }>;
	groups: Record<string, { id: string; name: string; year: number }>;
	device: { id: string; name: string; token: string };
	years: { current: number; last: number };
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
			free3: { name: 'Imani', surname: 'Okoye', grade: 9 }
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

		const { device, token } = repos.devices.create(actor, { name: 'E2E Reader' });

		return {
			project,
			emails,
			displayNames,
			learners,
			groups,
			device: { id: device.id, name: device.name, token },
			years: { current, last }
		};
	} finally {
		sqlite.close();
	}
}
