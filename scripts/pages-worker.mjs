/**
 * Packs the built app (dist/) into a Cloudflare Pages worker that serves the
 * files itself, for deploying where Cloudflare's separate file-upload step
 * can't be used. The usual way to deploy is simpler — see the README.
 *
 * Usage: node scripts/pages-worker.mjs <dist dir> <output dir>
 * Writes <output dir>/_worker.js/ (index.js plus one data module per file).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const [dist, out] = process.argv.slice(2);
if (!dist || !out) {
  console.error('usage: pages-worker.mjs <dist dir> <output dir>');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

const workerDir = join(out, '_worker.js');
rmSync(workerDir, { recursive: true, force: true });
mkdirSync(workerDir, { recursive: true });

const imports = [];
const entries = [];
let total = 0;
walk(dist).forEach((full, i) => {
  const path = '/' + relative(dist, full).split('\\').join('/');
  if (path === '/_headers' || path === '/_redirects') return;
  const data = readFileSync(full);
  total += data.length;
  writeFileSync(join(workerDir, `f${i}.bin`), data);
  imports.push(`import f${i} from './f${i}.bin';`);
  const type = TYPES[extname(full)] ?? 'application/octet-stream';
  // Files under /assets/ have their contents in their names, so they can be cached for good.
  const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  const etag = `"${createHash('sha256').update(data).digest('hex').slice(0, 20)}"`;
  entries.push(`  ${JSON.stringify(path)}: [f${i}, ${JSON.stringify(type)}, ${JSON.stringify(cache)}, ${JSON.stringify(etag)}],`);
});

writeFileSync(
  join(workerDir, 'index.js'),
  `${imports.join('\n')}

const FILES = {
${entries.join('\n')}
};

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    let path = new URL(request.url).pathname;
    if (path === '/' || !FILES[path]) {
      // Unknown pages get the app; unknown files get a 404.
      if (path !== '/' && /\\.[a-z0-9]+$/i.test(path)) return new Response('Not found', { status: 404 });
      path = '/index.html';
    }
    const [body, type, cache, etag] = FILES[path];
    const headers = { 'Content-Type': type, 'Cache-Control': cache, ETag: etag, 'X-Content-Type-Options': 'nosniff' };
    if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === 'HEAD' ? null : body, { headers });
  },
};
`,
);
console.log(`${entries.length} files, ${(total / 1024).toFixed(0)} KB → ${workerDir}`);
