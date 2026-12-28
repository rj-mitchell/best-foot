/**
 * Answers worth keeping for a few hours, so that asking the same thing twice
 * costs the service that answers it nothing the second time.
 *
 * Used for the timetable service, which is free, run by volunteers, and asks
 * those who use it to go easy: a search repeated with a different length, or
 * a saved route opened again, asks for the same stops and the same day's
 * buses. Answers are kept on the device and nowhere else.
 */
import type { FetchLike } from './osm';
import type { KV } from './types';

export interface Keeper extends KV {
  delete?(key: string): Promise<void>;
}

const INDEX = 'kept:index';

/**
 * A fetch that keeps what it is told by addresses beginning with `prefix`, for
 * `freshMs`, in `kv`. At most `most` answers are kept, the newest. Only good
 * answers are kept, and a failure of the store is never a failure of the fetch.
 */
export function remembering(
  kv: Keeper,
  fetchFn: FetchLike,
  prefix: string,
  freshMs = 6 * 3600_000,
  most = 40,
  now: () => number = Date.now,
): FetchLike {
  /** Requests under way, so that two askers at once make one request. */
  const flying = new Map<string, Promise<string>>();
  let index: Promise<Record<string, number>> | null = null;
  const readIndex = () => (index ??= kv.get<Record<string, number>>(INDEX).then((i): Record<string, number> => i ?? {}, (): Record<string, number> => ({})));

  const keep = async (url: string, body: string) => {
    const idx = await readIndex();
    idx[url] = now();
    const stale = Object.keys(idx)
      .sort((a, b) => idx[b] - idx[a])
      .filter((k, i) => i >= most || now() - idx[k] > freshMs);
    for (const k of stale) {
      delete idx[k];
      await kv.delete?.(`kept:${k}`);
    }
    await kv.set(`kept:${url}`, body);
    await kv.set(INDEX, idx);
  };

  const reply = (body: string) => new Response(body, { headers: { 'Content-Type': 'application/json' } });

  return async (url, init) => {
    if (!url.startsWith(prefix) || (init?.method && init.method !== 'GET')) return fetchFn(url, init);
    try {
      const at = (await readIndex())[url];
      if (at && now() - at <= freshMs) {
        const body = await kv.get<string>(`kept:${url}`);
        if (typeof body === 'string') return reply(body);
      }
    } catch {
      /* nothing kept, then */
    }
    let going = flying.get(url);
    if (!going) {
      going = (async () => {
        const res = await fetchFn(url, init);
        if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        const body = await res.text();
        void keep(url, body).catch(() => {});
        return body;
      })();
      flying.set(url, going);
      void going.then(() => flying.delete(url), () => flying.delete(url));
    }
    try {
      return reply(await going);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status) return new Response('', { status });
      throw e;
    }
  };
}
