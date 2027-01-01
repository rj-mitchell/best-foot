import { render } from 'preact';
import { App } from './ui/App';
// The map library's own styles come with the page, and before the app's, which adjust them:
// the library itself is fetched later (see App.tsx).
import 'maplibre-gl/dist/maplibre-gl.css';
import './ui/styles.css';

render(<App />, document.getElementById('app')!);
document.getElementById('splash')?.remove();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // On a first visit the app's own files arrive before there is a service worker to keep them, so
  // the app would not open without signal until it had been opened twice. Ask for them again as
  // soon as the worker takes charge: they come from the browser's cache and go onto its shelf.
  if (!navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      () => {
        const asked = new Set<string>();
        const sweep = () => {
          const own = performance
            .getEntriesByType('resource')
            .map((e) => e.name)
            .filter((u) => u.startsWith(location.origin) && !/\/(tiles|api)\//.test(new URL(u).pathname));
          for (const u of [location.href.split('#')[0], ...own]) {
            if (asked.has(u)) continue;
            asked.add(u);
            void fetch(u).catch(() => undefined);
          }
        };
        // Now, and again for what was still on its way in (the routing engine is the last to land).
        sweep();
        setTimeout(sweep, 4000);
        setTimeout(sweep, 15000);
      },
      { once: true },
    );
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}
