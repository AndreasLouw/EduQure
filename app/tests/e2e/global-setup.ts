import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { seed } from './seed';
import { E2E_DIR, PROJECT_ID, PROJECT_NAMES, dbPath, manifestPath } from './support/env';

export default async function globalSetup() {
	// Also removes the -wal / -shm files and stored sign-in states
	rmSync(E2E_DIR, { recursive: true, force: true });
	mkdirSync(E2E_DIR, { recursive: true });

	for (const project of PROJECT_NAMES) {
		const manifest = seed(dbPath(project), project);
		writeFileSync(manifestPath(project), JSON.stringify(manifest, null, 2));
	}

	const res = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
	if (!res.ok) throw new Error(`Could not clear emulator accounts: ${res.status}`);
}
