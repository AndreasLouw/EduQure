import { randomUUID } from 'node:crypto';

// Cloud Run's trace id is 32 hex characters; allow some slack but never unbounded input
const TRACE_ID = /^[0-9a-f]{1,64}$/i;

/** Request id from `x-cloud-trace-context` (`TRACE_ID/SPAN;o=1`), or a fresh UUID if absent or not a plain hex id */
export function requestIdFrom(header: string | null | undefined): string {
	const id = header?.split('/')[0];
	return id && TRACE_ID.test(id) ? id : randomUUID();
}
