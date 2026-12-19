// Bearer gate for mutating API routes. The studio binds 0.0.0.0 so any host on
// the LAN can reach it; when INKFRAME_TOKEN is set, POST/PUT/PATCH/DELETE calls
// must present `Authorization: Bearer <token>` or they are rejected with 401.
// GETs stay open (read-only browsing), and with no token configured the gate is
// a no-op for local development.

import { timingSafeEqual } from 'node:crypto';

const MUTATING_METHODS: Record<string, true> = { POST: true, PUT: true, PATCH: true, DELETE: true };

export interface AuthRequestLike {
  method: string;
  headers: Record<string, string | undefined>;
}

export type AuthDecision = { ok: true } | { ok: false; status: number; error: string };

/** Pure decision core so the gate is testable without a running server. */
export function authorizeRequest(req: AuthRequestLike, token: string | null): AuthDecision {
  if (!token || !MUTATING_METHODS[req.method.toUpperCase()]) return { ok: true };
  const header = req.headers.authorization ?? req.headers.Authorization;
  const supplied = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const a = Buffer.from(supplied);
  const b = Buffer.from(token);
  if (a.length === b.length && timingSafeEqual(a, b)) return { ok: true };
  return { ok: false, status: 401, error: 'unauthorized' };
}
