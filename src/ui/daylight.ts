/** Whether a walk would run out of daylight. */
import { sunTimes } from '../engine/sun';
import { ukDayOf } from '../engine/transit';

export interface Daylight {
  sunset: Date;
  /** The walk would end after sunset. */
  afterDark: boolean;
  /** It ends in daylight, but with under 45 minutes to spare. */
  tight: boolean;
}

export function daylight(start: { lat: number; lon: number }, departIso: string, minutes: number): Daylight | null {
  const depart = new Date(departIso);
  if (isNaN(depart.getTime())) return null;
  const sun = sunTimes(start.lat, start.lon, ukDayOf(depart));
  if (!sun) return null;
  const finish = depart.getTime() + minutes * 60000;
  const sunset = sun.sunset.getTime();
  const afterDark = finish > sunset + 10 * 60000;
  return { sunset: sun.sunset, afterDark, tight: !afterDark && finish > sunset - 45 * 60000 };
}
