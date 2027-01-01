/**
 * Flood warnings in force round a place, fetched once and handed to everyone
 * who asks about the same square: a Cloudflare Pages Function at /api/floods.
 *
 * They are the Environment Agency's, which publishes them as open data for
 * England (nothing of the kind is to be had openly for Scotland or Ireland,
 * and Wales's needs a key). The Agency does the finding: it is asked for the
 * warnings whose areas come within a few kilometres of the place.
 */
import { answer, placeOf } from './weather';

/** The address that answers for a place, or null if it is not one this app covers. */
export function floodsFor(q: URLSearchParams): string | null {
  const at = placeOf(q);
  if (!at) return null;
  // How far round to look, in whole kilometres: a walk's own reach, within reason.
  const r = Math.round(Number(q.get('r') ?? 3));
  const dist = isFinite(r) ? Math.max(1, Math.min(10, r)) : 3;
  // "min-severity=3" leaves out warnings that are no longer in force.
  return `https://environment.data.gov.uk/flood-monitoring/id/floods?lat=${at.lat}&long=${at.lon}&dist=${dist}&min-severity=3`;
}

interface PagesContext {
  request: Request;
  waitUntil(p: Promise<unknown>): void;
}

export const onRequestGet = (ctx: PagesContext): Promise<Response> => {
  const edge = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const store = edge ? { match: (key: string) => edge.match(key), put: (key: string, res: Response) => edge.put(key, res) } : null;
  return answer(new URL(ctx.request.url), store, (u, init) => fetch(u, init), (p) => ctx.waitUntil(p), Date.now(), { to: floodsFor, has: '"items"' });
};
