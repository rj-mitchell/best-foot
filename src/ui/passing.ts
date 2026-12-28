/**
 * What a walk goes past, said so that it can be looked out for: what the place is, and which
 * side of the way it is on. "The Swan (pub) on your left", not "Pass The Swan".
 */
import { bearing, fastDist } from '../engine/geo';
import type { RouteResult } from '../engine/planner';
import { fmtShort, type Units } from './format';

type Place = RouteResult['highlights'][number];

const WHAT: Partial<Record<Place['kind'], string>> = {
  pub: 'pub',
  cafe: 'café',
  restaurant: 'restaurant',
  shop: 'shop',
  viewpoint: 'viewpoint',
  waterfall: 'waterfall',
  toilets: 'toilets',
  picnic: 'picnic place',
  beach: 'beach',
  church: 'church',
  parking: 'car park',
};
/** Things worth a line even with no name of their own. */
const UNNAMED: Partial<Record<Place['kind'], string>> = { toilets: 'Public toilets', tap: 'A drinking water tap', viewpoint: 'A viewpoint', waterfall: 'A waterfall' };
const REFRESHMENT = new Set<Place['kind']>(['pub', 'cafe', 'restaurant', 'shop']);

/** A place by its name and what it is: "The Swan (pub)", "Windermere station". Null if there is nothing to call it. */
export function called(h: Place): string | null {
  if (!h.name) return UNNAMED[h.kind] ?? null;
  if (h.kind === 'station') return /station|halt/i.test(h.name) ? h.name : `${h.name} station`;
  if (h.kind === 'tap') return `${h.name} (drinking water)`;
  if (h.kind === 'place') return h.place === 'hamlet' || h.place === 'village' ? `${h.name} (${h.place})` : h.name;
  const what = WHAT[h.kind];
  // "Aira Force (waterfall)" says it twice to anyone who knows what a force is, but not to anyone who does not.
  const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return what && !plain(h.name).includes(plain(what)) ? `${h.name} (${what})` : h.name;
}

/** Where on the line a distance along it falls, and which way the line is heading there. */
function pointAt(coords: number[], cum: number[], at: number): { lat: number; lon: number; heading: number } | null {
  const n = cum.length;
  if (n < 2) return null;
  let i = 1;
  while (i < n - 1 && cum[i] < at) i++;
  const seg = cum[i] - cum[i - 1] || 1;
  const f = Math.max(0, Math.min(1, (at - cum[i - 1]) / seg));
  const lat = coords[2 * i - 2] + f * (coords[2 * i] - coords[2 * i - 2]);
  const lon = coords[2 * i - 1] + f * (coords[2 * i + 1] - coords[2 * i - 1]);
  // The heading over a few strides either side, so that a kink in the line does not decide it.
  let a = i - 1;
  let b = i;
  while (a > 0 && at - cum[a] < 12) a--;
  while (b < n - 1 && cum[b] - at < 12) b++;
  return { lat, lon, heading: bearing(coords[2 * a], coords[2 * a + 1], coords[2 * b], coords[2 * b + 1]) };
}

function cumulative(coords: number[]): number[] {
  const out = [0];
  for (let i = 2; i + 1 < coords.length; i += 2) out.push(out[out.length - 1] + fastDist(coords[i - 2], coords[i - 1], coords[i], coords[i + 1]));
  return out;
}

/** How big a lake or a wood is, corner to corner, in metres. */
function span(box: [number, number, number, number]): number {
  return fastDist(box[0], box[1], box[2], box[3]);
}

/**
 * The places passed on a walk, as lines for its directions. Places at the very start and finish
 * are where the walk is, not something passed on it; a lake or a forest miles across is not
 * something that can be passed either, and is left to the map.
 */
export function placesPassed(r: RouteResult, units: Units = 'km'): { at: number; text: string }[] {
  const coords = r.coords ?? [];
  const cum = coords.length >= 4 ? cumulative(coords) : [];
  const out: { at: number; text: string }[] = [];
  const shops: { at: number; name: string }[] = [];
  for (const h of r.highlights) {
    if (h.at <= 60 || h.at >= r.length - 60) continue;
    const name = called(h);
    if (!name) continue;
    if (h.box) {
      if (span(h.box) <= 1500) out.push({ at: h.at, text: `${name} is alongside here` });
      continue;
    }
    if (h.kind === 'place') {
      out.push({ at: h.at, text: `Pass through ${name}` });
      continue;
    }
    // Which side, and how far off the way.
    const here = cum.length ? pointAt(coords, cum, h.at) : null;
    let where = '';
    let off = 0;
    if (here) {
      off = fastDist(here.lat, here.lon, h.lat, h.lon);
      const rel = ((bearing(here.lat, here.lon, h.lat, h.lon) - here.heading + 540) % 360) - 180;
      if (off >= 12 && Math.abs(rel) > 25 && Math.abs(rel) < 155) {
        const side = rel < 0 ? 'left' : 'right';
        where = off < 35 ? ` on your ${side}` : `, about ${fmtShort(Math.round(off / 10) * 10, units)} to your ${side}`;
      }
    }
    if (h.kind === 'peak' && h.name) {
      out.push({ at: h.at, text: off < 40 ? `Reach the top of ${h.name}` : `The top of ${h.name} is${where ? where.replace(/^,? /, ' ') : ' close by'}` });
      continue;
    }
    if (REFRESHMENT.has(h.kind)) shops.push({ at: h.at, name: `${name}${where}` });
    else out.push({ at: h.at, text: where ? `${name}${where}` : `Pass ${h.name ? name : name.charAt(0).toLowerCase() + name.slice(1)}` });
  }
  // A high street is one line, not twenty.
  shops.sort((a, b) => a.at - b.at);
  for (let i = 0; i < shops.length; ) {
    let j = i + 1;
    while (j < shops.length && shops[j].at - shops[j - 1].at < 150) j++;
    if (j - i >= 4) {
      const names = shops.slice(i, j).map((s) => s.name.replace(/( on your (left|right)|, about .*)$/, ''));
      const shown = names.slice(0, 6);
      out.push({ at: shops[i].at, text: `Places to eat, drink and shop along here: ${shown.join(', ')}${names.length > shown.length ? ` and ${names.length - shown.length} more` : ''}` });
    } else for (const s of shops.slice(i, j)) out.push({ at: s.at, text: /your (left|right)$/.test(s.name) ? s.name : `Pass ${s.name}` });
    i = j;
  }
  return out.sort((a, b) => a.at - b.at);
}
