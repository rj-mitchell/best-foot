/**
 * Writes src/engine/listed-pubs.json: which pubs are listed buildings and at
 * what grade, and when the older ones were built, as Wikidata has it (CC0).
 *
 *   node scripts/build-listed-pubs.mjs
 *
 * OpenStreetMap ties about a quarter of its pubs to their Wikidata entries,
 * and Wikidata has the listing of some ten thousand pubs where the map has
 * it for a few hundred. So the app can say of a pub that it is Grade II*
 * listed, and count it as a historic one, by that tie alone.
 *
 * Three questions are asked of Wikidata's query service, a minute apart as
 * it asks: pubs with CAMRA's number, pubs with the older WhatPub number, and
 * things recorded as a pub or an inn in the United Kingdom or Ireland.
 * (AGENT in the environment replaces the name the script gives itself.)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const agent = process.env.AGENT ?? 'bestfoot-listed-pubs/1 (+https://bestfoot.uk)';
const SETS = {
  'with CAMRA numbers': '?item wdt:P13516 ?c .',
  'with WhatPub numbers': '?item wdt:P12496 ?c .',
  'pubs and inns': '?item wdt:P31 ?k . VALUES ?k { wd:Q212198 wd:Q256020 } ?item wdt:P17 ?cc . VALUES ?cc { wd:Q145 wd:Q27 }',
};
/** Wikidata's names for the gradings, and how the app (and OpenStreetMap) writes them. */
const GRADE = [
  [/^Grade I listed building$/, 'Grade I'],
  [/^Grade II\* listed building$/, 'Grade II*'],
  [/^Grade II listed building$/, 'Grade II'],
  [/^category ([ABC]) listed building$/, 'Category $1'],
  [/^Grade (A|B\+|B1|B2|B) listed building$/, 'Grade $1'],
];
const ORDER = ['Grade I', 'Category A', 'Grade A', 'Grade II*', 'Grade B+', 'Category B', 'Grade B1', 'Grade B', 'Grade II', 'Grade B2', 'Category C'];

const grade = new Map();
const since = new Map();
let first = true;
for (const [name, body] of Object.entries(SETS)) {
  if (!first) await new Promise((go) => setTimeout(go, 65000));
  first = false;
  const q = `SELECT ?item ?gradeLabel ?inception WHERE { ${body} OPTIONAL { ?item wdt:P1435 ?grade . ?grade rdfs:label ?gradeLabel . FILTER(lang(?gradeLabel)="en") } OPTIONAL { ?item wdt:P571 ?inception } FILTER(bound(?grade) || bound(?inception)) }`;
  const res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { 'User-Agent': agent, Accept: 'application/sparql-results+json' } });
  if (!res.ok) {
    console.warn(`${name}: not answered (${res.status}); left out this time`);
    continue;
  }
  const rows = (await res.json()).results.bindings;
  console.log(`${name}: ${rows.length}`);
  for (const r of rows) {
    const id = Number(r.item.value.split('/Q')[1]);
    const label = r.gradeLabel?.value ?? '';
    for (const [re, to] of GRADE) {
      if (!re.test(label)) continue;
      const g = label.replace(re, to);
      // A building listed twice over keeps the higher grade.
      if (!grade.has(id) || ORDER.indexOf(g) < ORDER.indexOf(grade.get(id))) grade.set(id, g);
    }
    const year = Number(/^(\d{4})-/.exec(r.inception?.value ?? '')?.[1]);
    if (year >= 1000 && year <= 1900 && !(since.get(id) < year)) since.set(id, year);
  }
}
if (grade.size < 5000) throw new Error(`only ${grade.size} listed pubs found: nothing written`);

// Numbers in order, each written as its step from the one before, to keep the file small.
const steps = (ids) => ids.sort((a, b) => a - b).map((id, i, all) => id - (all[i - 1] ?? 0));
const grades = {};
for (const g of ORDER) {
  const ids = [...grade].filter(([, v]) => v === g).map(([id]) => id);
  if (ids.length) grades[g] = steps(ids);
}
const dated = [...since.keys()].sort((a, b) => a - b);
const file = new URL('../src/engine/listed-pubs.json', import.meta.url);
// What build-listed-pubs-england.ts found by position is kept as it is.
const osm = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).osm : undefined;
const out = { source: 'Wikidata, CC0; Historic England, OGL v3.0', grades, since: { ids: steps([...dated]), years: dated.map((id) => since.get(id)) }, ...(osm ? { osm } : {}) };
writeFileSync(file, `${JSON.stringify(out)}\n`);
console.log(`${grade.size} listed (${Object.entries(grades).map(([g, ids]) => `${g}: ${ids.length}`).join(', ')}); ${dated.length} with a date`);
