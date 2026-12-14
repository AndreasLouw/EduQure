import { RepoError } from './repo/errors';

/**
 * Canonical form of an NFC tag UID: upper-case hex, no separators.
 * Empty input means "no tag" (null). 8, 14 and 20 hex characters cover 4-, 7-
 * and 10-byte UIDs. The device scan path must use this too.
 */
export function normaliseTagUid(raw: string | null | undefined): string | null {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) return null;
	const v = trimmed.replace(/[:\-\s]/g, '').toUpperCase();
	if (!/^[0-9A-F]{8,20}$/.test(v)) throw new RepoError('A tag ID must be 8–20 hexadecimal characters.');
	return v;
}
