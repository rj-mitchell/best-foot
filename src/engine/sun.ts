/**
 * Sunrise and sunset, to warn when a walk would finish in the dark.
 * Standard low-precision solar position formulae; good to a couple of minutes
 * at UK latitudes.
 */

const RAD = Math.PI / 180;

export interface SunTimes {
  sunrise: Date;
  sunset: Date;
}

/**
 * Sunrise and sunset for the calendar day `day` (YYYY-MM-DD) at a place.
 * Returns null where the sun doesn't rise or set that day.
 */
export function sunTimes(lat: number, lon: number, day: string): SunTimes | null {
  const noon = Date.parse(`${day}T12:00:00Z`);
  if (isNaN(noon)) return null;
  const J2000 = 2451545;
  const n = Math.round(noon / 86400000 + 2440587.5 - J2000);
  const jStar = n + 0.0009 - lon / 360;
  const M = (((357.5291 + 0.98560028 * jStar) % 360) + 360) % 360;
  const C = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 0.0003 * Math.sin(3 * M * RAD);
  const lambda = (M + C + 180 + 102.9372) % 360;
  const transit = J2000 + jStar + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
  const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDec) / (Math.cos(lat * RAD) * cosDec);
  if (cosH < -1 || cosH > 1) return null;
  const H = Math.acos(cosH) / RAD;
  const toDate = (j: number) => new Date((j - 2440587.5) * 86400000);
  return { sunrise: toDate(transit - H / 360), sunset: toDate(transit + H / 360) };
}
