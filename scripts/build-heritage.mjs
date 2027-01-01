/**
 * Writes src/engine/heritage.json: the pubs on CAMRA's list of historic pub
 * interiors (its National Inventory), each with its stars.
 *
 *   node scripts/build-heritage.mjs            reads the list from camra.org.uk
 *   node scripts/build-heritage.mjs page.html  reads a copy of that page saved earlier
 *
 * The list is one public page: a table of grading, place, postcode and name,
 * each name linked to the pub's entry. Only what is needed to find the pub on
 * the map and link back to that entry is kept: its stars, its name, CAMRA's
 * number for it, and where its postcode is (from postcodes.io, which serves
 * the open Office for National Statistics postcode directory). CAMRA's
 * descriptions are not copied. The list changes a little each year: run this
 * again then.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const LIST = 'https://camra.org.uk/heritage-pubs/national-inventory';
// (AGENT in the environment replaces the name the script gives itself.)
const agent = { 'User-Agent': process.env.AGENT ?? 'bestfoot-heritage-list/1 (+https://bestfoot.uk)' };
const html = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(LIST, { headers: agent })).text();

const text = (s) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const pubs = [];
for (const [, row] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
  const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
  if (cells.length < 6) continue;
  const stars = /^(\d)-star/.exec(text(cells[0]))?.[1];
  const id = /href="[^"]*\/pubs\/(?:[a-z0-9-]*-)?(\d+)"/.exec(cells[5])?.[1];
  if (stars && id) pubs.push({ stars: Number(stars), id: Number(id), name: text(cells[5]), postcode: text(cells[4]) });
}
if (pubs.length < 1000) throw new Error(`only ${pubs.length} pubs read: has the page changed?`);

const at = new Map();
const postcodes = [...new Set(pubs.map((p) => p.postcode))];
for (let i = 0; i < postcodes.length; i += 100) {
  const res = await fetch('https://api.postcodes.io/postcodes', {
    method: 'POST',
    headers: { ...agent, 'Content-Type': 'application/json' },
    body: JSON.stringify({ postcodes: postcodes.slice(i, i + 100) }),
  });
  for (const x of (await res.json()).result) if (x.result?.latitude != null) at.set(x.query, [x.result.latitude, x.result.longitude]);
  await new Promise((go) => setTimeout(go, 400));
}

// [latitude, longitude, stars, CAMRA's number, name], north to south.
const rows = pubs
  .filter((p) => at.has(p.postcode))
  .map((p) => [Number(at.get(p.postcode)[0].toFixed(4)), Number(at.get(p.postcode)[1].toFixed(4)), p.stars, p.id, p.name])
  .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
writeFileSync(new URL('../src/engine/heritage.json', import.meta.url), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
console.log(`${rows.length} pubs placed of ${pubs.length}; stars: ${[3, 2, 1].map((s) => `${s}: ${rows.filter((r) => r[2] === s).length}`).join(', ')}`);
