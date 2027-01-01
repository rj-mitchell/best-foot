/**
 * Keeping an open copy of the app up to date.
 *
 * An installed app is not reloaded when it is next used: the phone brings the
 * same page back, days later, still running the program it had then. Meanwhile
 * the site may have moved on, and its path data with it, which an old program
 * cannot read (it then falls back on asking the public map servers, slowly).
 * So each time the app comes back into view it asks the site which program is
 * current, and says so if it is not this one.
 */

const PROGRAM = /assets\/index-[\w-]+\.js/;

/** Which program two pages name, and whether they differ. Nothing to compare is not a difference. */
export function differs(mine: string, page: string): boolean {
  const a = PROGRAM.exec(mine)?.[0];
  const b = PROGRAM.exec(page)?.[0];
  return !!a && !!b && a !== b;
}

/** Whether a newer copy of the app has been put up since this one was loaded. Never throws; "no" without a connection. */
export async function newerVersion(): Promise<boolean> {
  try {
    if (!PROGRAM.test(import.meta.url)) return false;
    const res = await fetch(import.meta.env.BASE_URL, { cache: 'no-store' });
    return res.ok && differs(import.meta.url, await res.text());
  } catch {
    return false;
  }
}

const RELOADED = 'bestfoot.reloaded';

/** Load the new copy, unless that was done moments ago (so that nothing can make it go round in circles). */
export function takeNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOADED) ?? 0);
    if (Date.now() - last < 10 * 60_000) return false;
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    /* No storage: once is still fine. */
  }
  location.reload();
  return true;
}
