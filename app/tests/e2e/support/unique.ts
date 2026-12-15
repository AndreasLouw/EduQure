let counter = 0;

/** A short suffix that differs on every call, even across retries and runs. */
export function uniqueSuffix(): string {
	counter += 1;
	return Date.now().toString(36) + counter.toString(36);
}

/** A valid tag UID (12-14 upper-case hex characters) that differs on every call. */
export function uniqueTagUid(): string {
	counter += 1;
	const hex = (Date.now().toString(16) + counter.toString(16).padStart(2, '0')).toUpperCase();
	return ('0' + hex).slice(-14).padStart(12, '0');
}
