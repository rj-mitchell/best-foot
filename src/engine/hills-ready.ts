/**
 * The hill lists, fetched once as a file of their own: the page and the engine's worker both ask
 * for the same address, so the second asking is answered from the browser's cache. (Node scripts
 * and the tests read the file themselves and call useHills.)
 */
import url from './hills.json?url';
import { useHills, type HillRow } from './hills';

/** Settles when the lists are in (true) or could not be had (false: the app carries on without them). */
export const hillsReady: Promise<boolean> = fetch(url)
  .then((res) => (res.ok ? (res.json() as Promise<HillRow[]>) : Promise.reject(new Error(String(res.status)))))
  .then((rows) => {
    useHills(rows);
    return true;
  })
  .catch(() => false);
