/** One address for the app: who is sent on to it, and who is left where they are. */
import { describe, expect, it } from 'vitest';
import { moveTo, onRequest } from '../functions/_middleware';

describe('the one address', () => {
  const to = (u: string) => moveTo(new URL(u));

  it('sends someone arriving at an old address on to the new one, with what they asked for', () => {
    expect(to('https://trails-c32.pages.dev/')).toBe('https://bestfoot.uk/');
    expect(to('https://www.bestfoot.uk/')).toBe('https://bestfoot.uk/');
    expect(to('https://www.bestfoot.uk/index.html')).toBe('https://bestfoot.uk/');
    expect(to('https://trails-c32.pages.dev/?w=abc123&m=run')).toBe('https://bestfoot.uk/?w=abc123&m=run');
  });

  it('leaves the right address, test copies and the files behind the page alone', () => {
    expect(to('https://bestfoot.uk/')).toBeNull();
    expect(to('https://bestfoot.uk/?w=abc')).toBeNull();
    expect(to('http://localhost:8788/')).toBeNull();
    expect(to('https://a1b2c3d4.trails-c32.pages.dev/')).toBeNull();
    expect(to('https://trails-c32.pages.dev/api/weather?lat=54&lon=-3')).toBeNull();
    expect(to('https://trails-c32.pages.dev/sw.js')).toBeNull();
  });

  it('answers with a permanent redirect, or hands on to the page', async () => {
    const page = new Response('the page');
    const next = async () => page;
    const moved = await onRequest({ request: new Request('https://www.bestfoot.uk/?w=abc'), next });
    expect(moved.status).toBe(301);
    expect(moved.headers.get('Location')).toBe('https://bestfoot.uk/?w=abc');
    expect(await onRequest({ request: new Request('https://bestfoot.uk/'), next })).toBe(page);
    // Only looking is sent on: nothing else is asked of the page, and it is not for this to answer.
    expect(await onRequest({ request: new Request('https://www.bestfoot.uk/', { method: 'POST' }), next })).toBe(page);
  });
});
