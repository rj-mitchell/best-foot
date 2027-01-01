import { describe, expect, it } from 'vitest';
import { storiedFrom } from '../scripts/build-storied';
import storied from '../src/engine/storied.json';
import { storiedAlong, storiedNear, type Storied } from '../src/engine/storied';
import voices from '../src/ui/voices.json';
import { listOf, topOf } from '../src/engine/hills';
import type { RouteResult } from '../src/engine/planner';
import areas from '../src/ui/areas.json';
import lore from '../src/ui/lore.json';
import { areaOf, loreOn, type AreaRow, type LoreRow } from '../src/ui/lore';
import { differs } from '../src/ui/fresh';
import { captionOf, pickPicture, samplePoints } from '../src/ui/pictures';

/** A walk along a line of points, ten metres to the unit of length for each hundredth of a degree or so. */
function walk(points: [number, number][], title = 'A circular', extra: Partial<RouteResult> = {}): RouteResult {
  const coords: number[] = [];
  const STEPS = 20;
  for (let i = 0; i < points.length - 1; i++)
    for (let k = 0; k < STEPS; k++) coords.push(points[i][0] + ((points[i + 1][0] - points[i][0]) * k) / STEPS, points[i][1] + ((points[i + 1][1] - points[i][1]) * k) / STEPS);
  coords.push(...points[points.length - 1]);
  let length = 0;
  for (let i = 2; i < coords.length; i += 2) length += Math.hypot((coords[i] - coords[i - 2]) * 111_000, (coords[i + 1] - coords[i - 1]) * 65_000);
  return { id: 'w', title, coords, length, highlights: [], start: { lat: points[0][0], lon: points[0][1] }, ...extra } as unknown as RouteResult;
}

describe('hills on a list', () => {
  const peak = (name: string, lat: number, lon: number, ele?: number) => ({ kind: 'peak', name, lat, lon, ele });
  it('knows a Munro and a Corbett by name and height together', () => {
    expect(listOf(peak('Ben Lomond', 56.19, -4.633, 974))).toBe('Munro');
    expect(listOf(peak('Ben Ledi', 56.259, -4.323, 879))).toBe('Corbett');
    // One of a dozen hills of the name, and not one of the listed ones.
    expect(listOf(peak('Beinn Dearg', 56.5, -4.5, 600))).toBeNull();
    expect(listOf(peak('Beinn Dearg', 57.786, -4.93, 1084))).toBe('Munro');
  });
  it('reads a Gaelic name with or without its accents', () => {
    expect(listOf(peak('Sgurr Mor', 57.7, -5.017, 1110))).toBe('Munro');
    expect(listOf(peak('Sgùrr Mòr', 57.7, -5.017, 1109))).toBe('Munro');
  });
  it('leaves hills outside Scotland and hills with no height alone', () => {
    expect(listOf(peak('Ben Lomond', 56.19, -4.633))).toBeNull();
    expect(listOf(peak('Skiddaw', 54.651, -3.148, 931))).toBeNull();
  });
  it('says what a summit is the highest point of', () => {
    expect(topOf(peak('Scafell Pike', 54.4542, -3.2115, 978))).toBe('the highest mountain in England');
    expect(topOf(peak('Yr Wyddfa', 53.0685, -4.0763, 1085))).toBe('the highest mountain in Wales');
    expect(topOf(peak('Leith Hill', 51.1763, -0.3707, 294))).toBe('the highest point in Surrey');
    expect(topOf(peak('Galtymore', 52.366, -8.179, 918))).toBe('the highest point in County Limerick and County Tipperary');
  });
  it('is not taken in by another hill of the same name', () => {
    expect(topOf(peak('Black Hill', 53.0, -2.0, 300))).toBeNull();
    expect(topOf(peak('Box Hill', 51.25, -0.31, 224))).toBeNull();
  });
});

describe('photographs along the way', () => {
  const page = (title: string, over: Record<string, unknown> = {}, meta: Record<string, string> = {}) => ({
    title: `File:${title}`,
    imageinfo: [
      {
        thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${encodeURIComponent(title)}/330px-x.jpg`,
        thumbwidth: 330,
        thumbheight: 220,
        width: 1600,
        height: 1067,
        mime: 'image/jpeg',
        descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
        extmetadata: Object.fromEntries(Object.entries({ Artist: '<a href="//x">Ann Other</a>', LicenseShortName: 'CC BY-SA 2.0', ImageDescription: '', ...meta }).map(([k, v]) => [k, { value: v }])),
        ...over,
      },
    ],
  });
  const reply = (...pages: unknown[]) => ({ query: { pages: Object.fromEntries(pages.map((p, i) => [String(i + 1), p])) } });

  it('makes a caption of a file name', () => {
    expect(captionOf('File:Derwentwater from Walla Crag - geograph.org.uk - 123456.jpg')).toBe('Derwentwater from Walla Crag');
    expect(captionOf('File:Cat_Bells_summit.JPG')).toBe('Cat Bells summit');
  });
  it('prefers a view to a road sign', () => {
    const got = pickPicture(reply(page('Road sign on the A66 - geograph.org.uk - 1.jpg'), page('Derwentwater from Walla Crag - geograph.org.uk - 2.jpg')));
    expect(got?.title).toBe('Derwentwater from Walla Crag');
    expect(got?.credit).toBe('Ann Other, CC BY-SA 2.0');
    expect(got?.page).toContain('commons.wikimedia.org');
  });
  it('knows a view from a path from a picture of a path', () => {
    expect(pickPicture(reply(page('Derwentwater from the path to Walla Crag.jpg')))?.title).toBe('Derwentwater from the path to Walla Crag');
    expect(pickPicture(reply(page('Footpath to Low Farm.jpg', { width: 640, height: 480 })))).toBeNull();
    expect(pickPicture(reply(page('Durdle Door.jpg', { width: 640, height: 480 }, { ImageDescription: 'The arch from the beach' })))?.title).toBe('Durdle Door');
  });
  it('chooses well from what is really there', () => {
    // What Commons holds within 350 m of a point above Keswick, and of one on Epsom Downs.
    const big = { width: 2560, height: 1920 };
    const keswick = reply(
      page('Footbridge Over Brockle Beck at Springs Wood - geograph.org.uk - 73367.jpg', { width: 640, height: 480 }),
      page("Catbells Catastrophe. (Derwentwater and 'Catbells' from Castlerigg nr. Keswick). - panoramio.jpg", { width: 3605, height: 1540 }),
      page('THE END^ (My last photo Scottish 2011 trip. From Room 11, The Heights Hotel. Sunset over Derwentwater, Keswick). - panoramio.jpg', { width: 4928, height: 3264 }),
      page('Derwentwater ^ Catbells from Castlerigg, Keswick. - panoramio.jpg', { width: 2331, height: 1287 }),
      page('Footpath, Springs Wood. - geograph.org.uk - 2628856.jpg', { width: 4320, height: 3240 }),
      page('The communications mast near The Great Wood - geograph.org.uk - 3151269.jpg', { width: 800, height: 600 }),
      page('Relaxing cattle near Castlerigg - geograph.org.uk - 6221262.jpg', { width: 6000, height: 4000 }),
    );
    expect(pickPicture(keswick)?.title).toBe('Derwentwater & Catbells from Castlerigg, Keswick');
    const epsom = reply(
      page('Epsom Racecourse Stadium - geograph.org.uk - 20151.jpg', { width: 640, height: 480 }, { ImageDescription: 'Taken from near the finishing line' }),
      page('Lester Piggott - geograph.org.uk - 2225883.jpg', big),
      page('Lester Piggott Plaque - geograph.org.uk - 2225890.jpg', big),
      page('Coursework - geograph.org.uk - 6264810.jpg', { width: 1440, height: 967 }),
      page("View to Downs past Prince's Stand - geograph.org.uk - 6834842.jpg", { width: 4032, height: 3024 }),
    );
    expect(pickPicture(epsom)?.title).toBe("View to Downs past Prince's Stand");
    // A featured panorama is wide, and wanted all the same.
    const wide = reply(page('Keswick Panorama - Oct 2009.jpg', { width: 10814, height: 3822 }, { Assessments: 'featured|potd|poty' }), page('From Walla Crag - geograph.org.uk - 470907.jpg', { width: 640, height: 480 }));
    expect(pickPicture(wide)?.title).toBe('Keswick Panorama - Oct 2009');
    // With nothing but people and plaques, nothing is shown.
    expect(pickPicture(reply(page('Lester Piggott - geograph.org.uk - 2225883.jpg', big), page('Coursework - geograph.org.uk - 6264810.jpg', { width: 1440, height: 967 })))).toBeNull();
  });
  it('will not show what it has no licence to, or what is too small or the wrong shape', () => {
    expect(pickPicture(reply(page('View over the lake.jpg', {}, { LicenseShortName: 'Fair use' })))).toBeNull();
    expect(pickPicture(reply(page('View over the lake.jpg', { width: 320, height: 240 })))).toBeNull();
    expect(pickPicture(reply(page('View over the lake.jpg', { width: 1000, height: 1500 })))).toBeNull();
    expect(pickPicture(reply(page('View over the lake.jpg', { mime: 'image/svg+xml' })))).toBeNull();
  });
  it('does not show one picture twice', () => {
    const r = reply(page('View over the lake.jpg'));
    const first = pickPicture(r)!;
    expect(pickPicture(r, new Set([first.page]))).toBeNull();
  });
  it('shows nothing rather than something dull', () => {
    expect(pickPicture(reply(page('Bus shelter.jpg'), page('Houses on Station Road.jpg')))).toBeNull();
    expect(pickPicture({})).toBeNull();
  });
  it('looks at a handful of points spread along the walk, and once where it doubles back', () => {
    const round = samplePoints(walk([[54.6, -3.14], [54.62, -3.1], [54.58, -3.08], [54.6, -3.14]]));
    expect(round.length).toBeGreaterThanOrEqual(4);
    expect(round.length).toBeLessThanOrEqual(8);
    expect(round.every((p, i) => !i || p.at > round[i - 1].at)).toBe(true);
    const thereAndBack = samplePoints(walk([[54.6, -3.14], [54.62, -3.14], [54.6, -3.14]]));
    expect(thereAndBack.length).toBeLessThan(5);
    expect(samplePoints(walk([[54.6, -3.14], [54.6005, -3.14]]))).toEqual([]);
  });
});

describe('what else is known of the ground', () => {
  const rows: LoreRow[] = [
    ['access', 'Kinder Scout', 53.385, -1.874, 4, 'The mass trespass of 1932', 'Walkers trespassed.', 'https://en.wikipedia.org/wiki/Mass_trespass_of_Kinder_Scout'],
    ['screen', 'Kinder Scout', 53.385, -1.874, 2, 'A film', 'It was filmed here.', 'https://en.wikipedia.org/wiki/Kinder_Scout'],
    ['screen', 'Malham Cove', 54.072, -2.158, 1, 'A film', 'It was filmed here.', 'https://en.wikipedia.org/wiki/Malham_Cove'],
  ];
  it('tells it of a walk that goes there, and not of one that does not', () => {
    const kinder = walk([[53.37, -1.82], [53.385, -1.874], [53.4, -1.85], [53.37, -1.82]], 'Kinder Scout circular');
    expect(loreOn(kinder, rows).map((l) => `${l.kind} ${l.place}`)).toEqual(['access Kinder Scout', 'screen Kinder Scout']);
    expect(loreOn(walk([[51.3, -0.3], [51.32, -0.28], [51.3, -0.3]]), rows)).toEqual([]);
  });
  it('wants a walk that only comes near to come nearer', () => {
    // Three kilometres off, on a walk named for somewhere else: within the four, but not close enough.
    const near = walk([[53.412, -1.874], [53.42, -1.86], [53.412, -1.874]], 'Snake Pass circular');
    expect(loreOn(near, rows)).toEqual([]);
  });

  // A square one degree each way round 54.5 N, 3 W.
  const square: AreaRow = ['the Lake District National Park', 'np', 'Lake District National Park', [[540000, -35000, 10000, 0, 0, 10000, -10000, 0]]];
  const inner: AreaRow = ['the Inner National Landscape', 'nl', '', [[544000, -31000, 2000, 0, 0, 2000, -2000, 0]]];
  it('says which park a walk is in, and how much of it', () => {
    const in_ = areaOf(walk([[54.5, -3.0], [54.52, -2.98], [54.5, -3.0]]), [square, inner]);
    expect(in_?.name).toBe('the Lake District National Park');
    expect(in_?.share).toBe(1);
    expect(areaOf(walk([[52.5, -3.0], [52.52, -2.98], [52.5, -3.0]]), [square])).toBeNull();
    const across = areaOf(walk([[54.5, -3.6], [54.5, -3.4]]), [square]);
    expect(across?.share).toBeGreaterThan(0.3);
    expect(across?.share).toBeLessThan(0.7);
  });
  it('puts a national park before a landscape within it', () => {
    expect(areaOf(walk([[54.5, -3.0], [54.51, -3.0]]), [inner, square])?.kind).toBe('np');
  });

  it('ships notes that are where they say, short, and sourced from somewhere free to read', () => {
    expect((lore as unknown as LoreRow[]).filter((l) => l[0] === 'access').length).toBeGreaterThan(50);
    const all = lore as unknown as LoreRow[];
    expect(all.length).toBeGreaterThan(100);
    for (const [kind, place, lat, lon, reach, heading, note, url] of all) {
      expect(['access', 'screen']).toContain(kind);
      expect(place.length).toBeGreaterThan(2);
      expect(lat).toBeGreaterThan(49.8);
      expect(lat).toBeLessThan(60.9);
      expect(lon).toBeGreaterThan(-10.7);
      expect(lon).toBeLessThan(1.8);
      expect(reach).toBeLessThanOrEqual(5);
      expect(heading.length).toBeGreaterThan(2);
      expect(note.length).toBeGreaterThan(40);
      expect(note.length).toBeLessThanOrEqual(340);
      // Somewhere anyone can read without paying: never a paywalled paper.
      expect(new URL(url).protocol).toBe('https:');
      expect(new URL(url).host).not.toMatch(/(^|\.)(thetimes\.co\.uk|thetimes\.com|telegraph\.co\.uk|ft\.com|amazon\.[a-z.]+)$/);
      if (kind === 'screen') expect(new URL(url).host).toBe('en.wikipedia.org');
    }
  });
  it('ships the parks and landscapes, each with an outline that closes on these islands', () => {
    const all = areas as unknown as AreaRow[];
    expect(all.filter((a) => a[1] === 'np').length).toBeGreaterThanOrEqual(15);
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter((a) => a[1] === 'ns').length).toBe(40);
    for (const [name, kind, , rings] of all) {
      expect(name).toMatch(/ (National Park|National Landscape|National Scenic Area|Area of Outstanding Natural Beauty)$/);
      expect(['np', 'nl', 'ns']).toContain(kind);
      expect(rings.length).toBeGreaterThan(0);
      for (const ring of rings) {
        expect(ring.length % 2).toBe(0);
        expect(ring.length).toBeGreaterThanOrEqual(8);
        expect(ring[0] / 1e4).toBeGreaterThan(49.8);
        expect(ring[0] / 1e4).toBeLessThan(60.9);
      }
    }
    // Places whose park nobody would dispute.
    const at = (lat: number, lon: number) => areaOf(walk([[lat, lon], [lat + 0.004, lon + 0.004]]), all)?.name;
    expect(at(54.6, -3.14)).toBe('the Lake District National Park');
    expect(at(53.385, -1.874)).toBe('the Peak District National Park');
    expect(at(51.2, -0.4)).toBe('the Surrey Hills National Landscape');
    expect(at(50.58, -3.92)).toBe('Dartmoor National Park');
    expect(at(51.07, 0.04)).toBe('the High Weald National Landscape');
    expect(at(56.668, -4.987)).toBe('the Ben Nevis and Glen Coe National Scenic Area');
    expect(at(57.55, -5.5)).toBe('the Wester Ross National Scenic Area');
    // In a park and a scenic area at once: the park.
    expect(at(56.19, -4.633)).toBe('Loch Lomond and the Trossachs National Park');
    expect(at(57.07, -3.67)).toBe('the Cairngorms National Park');
    expect(at(52.48, -1.9)).toBeUndefined();
  });
});

describe('staying up to date', () => {
  it('knows a newer copy of the app from the page that names it', () => {
    const page = (hash: string) => `<!doctype html><script type="module" crossorigin src="/assets/index-${hash}.js"></script>`;
    expect(differs('https://bestfoot.uk/assets/index-AbC_12-x.js', page('AbC_12-x'))).toBe(false);
    expect(differs('https://bestfoot.uk/assets/index-AbC_12-x.js', page('Zz9'))).toBe(true);
    // A page that names no program (an error page, a sign-in wall on hotel wifi) is not a newer version.
    expect(differs('https://bestfoot.uk/assets/index-AbC_12-x.js', '<html>Sign in to the network</html>')).toBe(false);
    expect(differs('http://localhost:5173/src/ui/fresh.ts', page('Zz9'))).toBe(false);
  });
});

describe('ground with a story, in choosing a walk', () => {
  const line = (lat: number, lon: number, dLat: number, dLon: number, n = 40) => {
    const c: number[] = [];
    for (let i = 0; i < n; i++) c.push(lat + (dLat * i) / n, lon + (dLon * i) / n);
    return c;
  };

  it('keeps its list of places in step with the notes and quotations', () => {
    // If this fails: npx tsx scripts/build-storied.ts
    expect(storied).toEqual(storiedFrom(lore as never, voices as never));
    expect(storied.length).toBeGreaterThan(400);
  });

  it('counts a walk over storied ground, and not one that only passes in the distance', () => {
    const epsom = (lore as unknown as LoreRow[]).find((l) => l[0] === 'access' && l[1] === 'Epsom Downs')!;
    const over = line(epsom[2] - 0.01, epsom[3] - 0.01, 0.02, 0.02);
    expect(storiedAlong(over)).toBeGreaterThan(0.5);
    // Four kilometres off, on a reach of two: the town below the downs, not the downs.
    expect(storiedAlong(line(epsom[2] + 0.036, epsom[3] - 0.01, 0.001, 0.02))).toBe(0);
    expect(storiedAlong(line(52.9, -0.9, 0.02, 0.02))).toBe(0);
    expect(storiedNear(epsom[2], epsom[3], 1000).length).toBeGreaterThan(0);
  });

  it('adds less for each place more, and never a whole point', () => {
    const rows: Storied[] = [[54, -2, 1, 1], [54.004, -2, 1, 1], [54.008, -2, 1, 0.7]];
    const c = line(53.995, -2, 0.02, 0);
    const one = storiedAlong(c, rows.slice(0, 1));
    const three = storiedAlong(c, rows);
    expect(three).toBeGreaterThan(one);
    expect(three - one).toBeLessThan(one);
    expect(three).toBeLessThan(1);
  });
});
