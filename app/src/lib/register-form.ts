// Pure helpers shared by the register page and its form action. No server
// imports, so the Svelte page can use them too.

export const STATUSES = ['present', 'excused', 'absent'] as const;
export type Status = (typeof STATUSES)[number];

/** Field names are built from the person ID so no value can leak between learners. */
export const statusField = (id: string) => `status:${id}`;
export const hwField = (id: string) => `hw:${id}`;
export const HW_CHECKED_FIELD = 'homeworkChecked';

export type FormEntry = { personId: string; status: string; homeworkDone: boolean | null };

/**
 * Read only the fields of the given (editable) people. Unmarked learners are
 * skipped. Unknown status values pass through: the repo rejects them, so
 * validation lives in one place.
 */
export function parseRegisterForm(
	form: FormData,
	editableIds: readonly string[],
	groupType: 'choir' | 'class'
): { homeworkChecked: boolean; entries: FormEntry[] } {
	const homeworkChecked = groupType === 'class' && form.get(HW_CHECKED_FIELD) === 'on';
	const entries: FormEntry[] = [];
	for (const personId of editableIds) {
		const raw = form.get(statusField(personId));
		const status = typeof raw === 'string' ? raw : '';
		if (!status) continue;
		const homeworkDone =
			homeworkChecked && status === 'present' ? form.get(hwField(personId)) === 'on' : null;
		entries.push({ personId, status, homeworkDone });
	}
	return { homeworkChecked, entries };
}

/** Start and end for an extra session; the repo validates them. */
export function parseExtraTimes(form: FormData): { startsAt: string; endsAt: string } | undefined {
	const startsAt = form.get('startsAt');
	const endsAt = form.get('endsAt');
	if (typeof startsAt === 'string' && startsAt && typeof endsAt === 'string' && endsAt) {
		return { startsAt, endsAt };
	}
	return undefined;
}
