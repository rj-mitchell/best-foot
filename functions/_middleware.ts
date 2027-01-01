/**
 * One address for the app.
 *
 * The app is served at bestfoot.uk. It also answers at the address it was first put up under and
 * at www, and someone arriving at either is sent on to the one address, so that there is one
 * copy to install, to link to and to find.
 *
 * Only arriving at the page is sent on. The files behind it (and the forecast function) still
 * answer where they are asked for, so a copy of the app already open or installed at an old
 * address goes on working until it is next opened with a signal.
 */
const HOME = 'bestfoot.uk';
const OLD = new Set(['www.bestfoot.uk', 'trails-c32.pages.dev']);

/** Where a request for this address should be sent instead, or null if it is in the right place. */
export function moveTo(url: URL): string | null {
  if (!OLD.has(url.hostname)) return null;
  if (url.pathname !== '/' && url.pathname !== '/index.html') return null;
  return `https://${HOME}/${url.search}`;
}

interface Context {
  request: Request;
  next: () => Promise<Response>;
}

export const onRequest = async ({ request, next }: Context): Promise<Response> => {
  const to = request.method === 'GET' || request.method === 'HEAD' ? moveTo(new URL(request.url)) : null;
  if (to) return new Response(null, { status: 301, headers: { Location: to, 'Cache-Control': 'public, max-age=3600' } });
  return next();
};
