/**
 * A symbol for each kind of public transport, drawn here so that a bus, a
 * train and a tram are told apart at a glance (the emoji for them are all the
 * same front-on carriage at this size, and differ from phone to phone).
 *
 * Each is seen from the side, with the one thing that marks it out: a bus on
 * two big wheels, a train with a raked nose on a rail, a tram under its wire,
 * an underground train in its tunnel, a ferry on the water, a cabin hanging
 * from a cable.
 */

export type RideKind = 'bus' | 'train' | 'tram' | 'metro' | 'ferry' | 'cable';

export const RIDE_NAME: Record<RideKind, string> = {
  bus: 'Bus',
  train: 'Train',
  tram: 'Tram',
  metro: 'Underground',
  ferry: 'Ferry',
  cable: 'Cable car',
};

/** Which symbol stands for a timetable's mode of travel ("BUS", "REGIONAL_RAIL", "TRAM", …). */
export function rideKind(mode: string | undefined): RideKind {
  switch (mode) {
    case 'TRAM':
      return 'tram';
    case 'SUBWAY':
    case 'METRO':
      return 'metro';
    case 'FERRY':
      return 'ferry';
    case 'AERIAL_LIFT':
    case 'FUNICULAR':
      return 'cable';
    case 'BUS':
    case 'COACH':
    case undefined:
      return 'bus';
    default:
      return /RAIL|SUBURBAN|LONG_DISTANCE/.test(mode) ? 'train' : 'bus';
  }
}

// Bodies are filled, with windows cut out of them (fill-rule evenodd), so the symbols read on any background.
const SHAPES: Record<RideKind, string> = {
  bus:
    '<path fill-rule="evenodd" d="M4.5 5h15A2.5 2.5 0 0 1 22 7.500V16a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7.500A2.500 2.500 0 0 1 4.500 5zM4 7.500v4h3.600v-4zM9 7.500v4h3.600v-4zM14 7.500v4h3.600v-4zM19 7.500v4h1.500v-4z"/>' +
    '<path fill-rule="evenodd" d="M4.200 17.500a2.600 2.600 0 1 0 5.200 0a2.600 2.600 0 1 0-5.200 0zM5.900 17.500a.9.900 0 1 0 1.800 0a.9.900 0 1 0-1.800 0zM14.600 17.500a2.600 2.600 0 1 0 5.200 0a2.600 2.600 0 1 0-5.200 0zM16.300 17.500a.9.900 0 1 0 1.800 0a.9.900 0 1 0-1.800 0z"/>',
  train:
    '<path fill-rule="evenodd" d="M1.500 6H14c4 0 7 3.500 8.500 8.500V16a1 1 0 0 1-1 1H1.500zM3 8.200v3.600h3.200V8.200zM7.800 8.200v3.600H11V8.200zM12.800 8.200v3.600h6.400c-.9-2.100-2.600-3.600-5-3.600z"/>' +
    '<circle cx="5" cy="18.300" r="1.500"/><circle cx="10" cy="18.300" r="1.500"/><circle cx="18" cy="18.300" r="1.500"/>' +
    '<rect x="1" y="20.600" width="22" height="1.400" rx=".7"/>',
  tram:
    '<rect x="1" y="1.500" width="22" height="1.300" rx=".65"/>' +
    '<path fill="none" stroke="currentColor" stroke-width="1.400" stroke-linecap="round" stroke-linejoin="round" d="M9 8l3-4.800L15 8"/>' +
    '<path fill-rule="evenodd" d="M5.500 8h13A2.500 2.500 0 0 1 21 10.500V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6.500A2.500 2.500 0 0 1 5.500 8zM5 10.200v3.600h3v-3.600zM9.600 10.200V16h4.800v-5.800zM16 10.200v3.600h3v-3.600z"/>' +
    '<circle cx="7" cy="19.300" r="1.300"/><circle cx="17" cy="19.300" r="1.300"/>' +
    '<rect x="1" y="21.200" width="22" height="1.300" rx=".65"/>',
  metro:
    '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M3 21.500V11.500a9 9 0 0 1 18 0v10"/>' +
    '<path fill-rule="evenodd" d="M9.500 8.500h5a2.500 2.500 0 0 1 2.500 2.500v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-8a2.500 2.500 0 0 1 2.500-2.500zM8.800 10.800v4h6.400v-4zM8.700 17a.9.900 0 1 0 1.800 0a.9.900 0 1 0-1.800 0zM13.500 17a.9.900 0 1 0 1.800 0a.9.900 0 1 0-1.800 0z"/>',
  ferry:
    '<rect x="13.500" y="3" width="3" height="4" rx=".5"/>' +
    '<path fill-rule="evenodd" d="M6.500 7h11a1 1 0 0 1 1 1v4h-13V8a1 1 0 0 1 1-1zM7.300 8.800v1.900h2.400V8.800zM10.900 8.800v1.900h2.400V8.800zM14.500 8.800v1.900h2.400V8.800z"/>' +
    '<path d="M1.500 12.500h21l-3.200 5.500H4.500z"/>' +
    '<path fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round" d="M1.500 21c1.750-1.300 3.500-1.300 5.250 0s3.500 1.300 5.250 0s3.500-1.300 5.250 0s3.500 1.300 5.250 0"/>',
  cable:
    '<path fill="none" stroke="currentColor" stroke-width="1.400" stroke-linecap="round" d="M1.500 6.500l21-4.500M12 4.300V9"/>' +
    '<path fill-rule="evenodd" d="M8 9h8a3 3 0 0 1 3 3v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a3 3 0 0 1 3-3zM7 11.500V16h4.200v-4.500zM12.800 11.500V16H17v-4.500z"/>',
};

/** The symbol as an SVG element in text, taking its colour from the text around it. */
export function rideSvg(kind: RideKind): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${SHAPES[kind]}</svg>`;
}
