/**
 * What is known of a pub's past, read from the details kept with it (see heritage.ts, which puts
 * them there): CAMRA's stars for a historic interior, its prize, the building's listing, its age.
 */
import { isRefreshment, type Poi } from './types';

/** The stars CAMRA gives a pub's historic interior: 1 to 3, or 0 for a pub not on its list. */
export function starsOf(p: Poi): 0 | 1 | 2 | 3 {
  const n = Number(p.info?.camra_stars);
  return n === 1 || n === 2 || n === 3 ? n : 0;
}

/** What the stars mean, in CAMRA's own terms. */
export const STARS_MEAN = ['', 'special historic interest', 'very special historic interest', 'outstanding historic importance'] as const;

/** The years a pub was CAMRA's National Pub of the Year ("2022, 2023 and 2025"), if it was. */
export const prizeOf = (p: Poi): string | null => p.info?.camra_poty ?? null;

/**
 * How much of a historic pub a place is, from 0 (none that is known) to 1. CAMRA's stars come
 * first, three before two before one, since they are for the pub as a pub. A listing is for
 * the building, which may be a fine front on a gutted room, so it counts for less: but a
 * Grade I pub is rarer than a starred one (some sixty in the country) and worth the walk from
 * outside, so it stands above one star; Grade II*, just under; Grade II, a fifth of all pubs,
 * near the bottom. Two signs together count for a little more than the better of them.
 */
export function pastOf(p: Poi): number {
  const stars = starsOf(p);
  // A café in an old building is not a historic pub; a hotel bar on CAMRA's list is.
  if (!isRefreshment(p.kind) || (p.kind !== 'pub' && !stars)) return 0;
  const by: number[] = [];
  if (stars) by.push([0, 0.6, 0.8, 1][stars]);
  const g = p.info?.listed_status ?? '';
  if (/^(grade i|category a|grade a)$/i.test(g)) by.push(0.7);
  else if (/^(grade ii\*|grade b\+)$/i.test(g)) by.push(0.45);
  else if (/^(grade|category) /i.test(g)) by.push(0.35);
  const year = Number(/\b(1[0-9]{3})\b/.exec(p.info?.start_date ?? '')?.[1]);
  if (year && year < 1700) by.push(0.4);
  else if (year && year < 1850) by.push(0.3);
  if (!by.length) return 0;
  return Math.min(1, Math.max(...by) + (by.length > 1 ? 0.1 : 0));
}

/** A pub old or listed enough to be worth walking to for that. */
export const isOldPub = (p: Poi): boolean => !!p.name && pastOf(p) >= 0.3;
