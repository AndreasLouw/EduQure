import { EMULATOR_HOST, PROJECT_ID } from './env';

interface OobCode {
	email: string;
	requestType: string;
	oobCode: string;
	oobLink: string;
}

export async function oobCodes(): Promise<OobCode[]> {
	const res = await fetch(`http://${EMULATOR_HOST}/emulator/v1/projects/${PROJECT_ID}/oobCodes`);
	if (!res.ok) throw new Error(`oobCodes failed: ${res.status}`);
	return ((await res.json()) as { oobCodes: OobCode[] }).oobCodes;
}

/** Codes present right now, so a later wait ignores stale ones from a reused emulator */
export async function snapshotCodes(): Promise<Set<string>> {
	return new Set((await oobCodes()).map((c) => c.oobCode));
}

export async function waitForNewSignInLink(email: string, before: Set<string>): Promise<string> {
	const deadline = Date.now() + 5000;
	while (Date.now() < deadline) {
		const hit = (await oobCodes()).find(
			(c) => c.requestType === 'EMAIL_SIGNIN' && c.email === email && !before.has(c.oobCode)
		);
		if (hit) return hit.oobLink;
		await new Promise((r) => setTimeout(r, 150));
	}
	throw new Error(`No sign-in link arrived for ${email}`);
}
