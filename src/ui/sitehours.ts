/**
 * Opening hours from a place's own website, for places whose hours are not
 * on the map. Asked of this site (functions/api/hours.ts), which reads the
 * page once a week at most; two at a time, and once for each place.
 */
import { parseHours } from '../engine/hours';

const known = new Map<string, Promise<string | null>>();
let busy = 0;
const waiting: (() => void)[] = [];
const turn = async <T>(work: () => Promise<T>): Promise<T> => {
  if (busy >= 2) await new Promise<void>((go) => waiting.push(go));
  busy++;
  try {
    return await work();
  } finally {
    busy--;
    waiting.shift()?.();
  }
};

/** The hours the place's page gives, in the map's notation, or null if it gives none the app can read. */
export function siteHours(web: string, fetchFn: typeof fetch = fetch): Promise<string | null> {
  let got = known.get(web);
  if (!got) {
    got = turn(async () => {
      const res = await fetchFn(`/api/hours?u=${encodeURIComponent(web)}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) return null;
      const hours = (await res.json())?.hours;
      // Only what the app's own reading of hours understands is shown.
      return typeof hours === 'string' && hours.length <= 160 && parseHours(hours) ? hours : null;
    }).catch(() => null);
    known.set(web, got);
  }
  return got;
}
