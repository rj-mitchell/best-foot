/**
 * Things about a route that could hurt someone and that its line on the map does not show:
 * ground the tide covers, a firing range, high ground in winter. Each has a few words for the
 * route's card and a fuller warning for its own page.
 */
import type { RouteResult } from '../engine/planner';
import { fmtShort, type Units } from './format';

export interface Caution {
  key: 'tidal' | 'range' | 'winter';
  icon: string;
  /** For the card: a few words. */
  short: string;
  /** For the route's page. */
  text: string;
  link?: { href: string; label: string };
}

/** Above this (m), winter on the hills of Britain and Ireland is a different undertaking. */
export const WINTER_HEIGHT = 600;
/** November to April. */
const isWinter = (when: Date) => when.getMonth() >= 10 || when.getMonth() <= 3;

/** The highest point of a route (m), if its heights are known. */
export function topOf(r: Pick<RouteResult, 'profile'>): number | null {
  const ele = r.profile?.ele;
  if (!ele?.length) return null;
  let top = -Infinity;
  for (const e of ele) if (e > top) top = e;
  return Number.isFinite(top) ? top : null;
}

export function cautionsOf(r: RouteResult, when: Date, units: Units): Caution[] {
  const out: Caution[] = [];
  const going = r.mode === 'run' ? 'run' : 'walk';
  if (r.tidal) {
    out.push({
      key: 'tidal',
      icon: '🌊',
      short: 'Covered at high tide: check tide times',
      text:
        `${fmtShort(r.tidal, units)} of this is on ground the sea covers at high tide. It can be crossed only when the tide is out, and the water comes back faster than you can ${going}. ` +
        'Look up the tide times for the day before you set out, follow any safe crossing times posted on the spot, and do not start across on a rising tide.',
      link: { href: 'https://easytide.admiralty.co.uk/', label: 'Tide times (Admiralty EasyTide)' },
    });
  }
  if (r.range) {
    out.push({
      key: 'range',
      icon: '🚩',
      short: 'Crosses a firing range: check it is open',
      text:
        `${fmtShort(r.range, units)} of this crosses ground the map marks as a military firing range or danger area. Paths there are open only when there is no firing. ` +
        'Check the firing times before you go, keep to the marked paths, touch nothing you find lying about, and turn back at red flags or red lamps.',
      link: { href: 'https://www.gov.uk/government/collections/firing-notice', label: 'Firing times (Ministry of Defence)' },
    });
  }
  const top = topOf(r);
  if (top != null && top >= WINTER_HEIGHT && isWinter(when)) {
    out.push({
      key: 'winter',
      icon: '❄️',
      short: 'High ground in winter',
      text:
        `This goes up to about ${Math.round(top / 10) * 10} m. From November to April there can be snow and ice at that height whatever the weather in the valley, the paths can be hidden, and the days are short. ` +
        'It may need winter boots, an ice axe and crampons and the practice to use them, and it wants a forecast for the tops, not for the town.',
      link: { href: 'https://www.metoffice.gov.uk/weather/specialist-forecasts/mountain', label: 'Mountain forecasts (Met Office)' },
    });
  }
  return out;
}

/**
 * Where to tell the map's makers that a path is wrong: a new note on OpenStreetMap, opened over
 * the middle of the route for the pin to be dragged to the spot. Fixed there, it is fixed here
 * when the paths are next rebuilt, and for everyone else who uses the map.
 */
export function reportLink(route: Pick<RouteResult, 'coords'>): string {
  const mid = 2 * Math.floor(route.coords.length / 4);
  return `https://www.openstreetmap.org/note/new#map=15/${route.coords[mid].toFixed(5)}/${route.coords[mid + 1].toFixed(5)}`;
}
