import { text, type RequestHandler } from '@sveltejs/kit';

/** Liveness check: no data, no auth */
export const GET: RequestHandler = () => text('ok');
