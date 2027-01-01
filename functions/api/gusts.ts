/**
 * How hard the wind will gust and how likely rain is, fetched once and handed
 * to everyone who asks about the same square: a Cloudflare Pages Function at
 * /api/gusts.
 *
 * The forecast itself (./weather.ts) comes from MET Norway, which gives gust
 * speeds and the chance of rain for the Nordic countries only. These come from
 * Open-Meteo, which is
 * free to sites that charge nothing and carry no advertising. It counts
 * requests by the address they come from, and this function shares its
 * addresses with a great many other sites, so it will sometimes be told the
 * day's allowance is spent: the app then asks from the walker's own browser.
 */
import { answer, placeOf } from './weather';

/** The address that answers for a place, or null if it is not one this app covers. */
export function gustsFor(q: URLSearchParams): string | null {
  const at = placeOf(q);
  return at && `https://api.open-meteo.com/v1/forecast?latitude=${at.lat}&longitude=${at.lon}&hourly=wind_gusts_10m,precipitation_probability&wind_speed_unit=ms&timeformat=unixtime&forecast_days=10`;
}

interface PagesContext {
  request: Request;
  waitUntil(p: Promise<unknown>): void;
}

export const onRequestGet = (ctx: PagesContext): Promise<Response> => {
  const edge = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const store = edge ? { match: (key: string) => edge.match(key), put: (key: string, res: Response) => edge.put(key, res) } : null;
  return answer(new URL(ctx.request.url), store, (u, init) => fetch(u, init), (p) => ctx.waitUntil(p), Date.now(), { to: gustsFor, has: '"wind_gusts_10m"' });
};
