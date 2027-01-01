/** The story of a walk: what is told about, which part of an article is told, and what it is listed as. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RouteResult } from '../src/engine/planner';
import { heardOn, type VoiceRow } from '../src/ui/voices';
import { badgesOf, fits, leadOrder, onceEach, knownStory, pageOf, readStory, sectionsOf, subjectsOf, tellingOf, type Subject } from '../src/ui/story';

const place = (name: string, kind: string, at: number, more: object = {}) => ({ id: name, name, kind, at, lat: 54.6, lon: -3.1, ...more });
const walk = (over: object = {}) =>
  ({
    id: 'r1',
    title: 'A circular',
    length: 10000,
    coords: [54.6, -3.1, 54.61, -3.1, 54.62, -3.1, 54.63, -3.1],
    start: { lat: 54.6, lon: -3.1 },
    end: { lat: 54.63, lon: -3.1 },
    highlights: [],
    trails: [],
    ...over,
  }) as unknown as RouteResult;

describe('what a walk has a story about', () => {
  it('picks the places it is for, the country, the water and the way it follows, in the order met', () => {
    const r = walk({
      highlights: [
        place('The Plough', 'pub', 1000, { info: { wikipedia: 'en:The Plough' } }),
        place('Great Top', 'peak', 7000, { lat: 54.62, dominance: 4000, info: { wikipedia: 'en:Great Top' } }),
        place('Great Top (North Top)', 'peak', 7300, { lat: 54.625, dominance: 500, info: { wikipedia: 'en:Great Top' } }),
        place('Great Top Cairn', 'historic', 7010, { lat: 54.6201, info: { wikipedia: 'en:Great Top Cairn' } }),
        place('Listed Hotel', 'historic', 500, { lat: 54.64, info: { wikipedia: 'en:Listed Hotel' } }),
        place('Old Abbey', 'historic', 2000, { lat: 54.605, sub: 'abbey', info: { wikipedia: 'en:Old Abbey' } }),
        place('Old Cross', 'historic', 2500, { lat: 54.607, sub: 'wayside_cross', info: { wikidata: 'Q1' } }),
        place('A Barn', 'historic', 3000, { sub: 'barn' }),
        place('Midtown', 'place', 5000, { lat: 54.61, place: 'village', info: { wikipedia: 'en:Midtown' } }),
      ],
      lands: [{ name: 'Test Downs', length: 3000, at: 4000 }, { name: 'Tiny Park', length: 500, at: 9000 }],
      waters: [{ name: 'River Esk', length: 2500, at: 8500 }],
      trails: [{ name: 'Esk Valley Way (East)', length: 6000 }],
    });
    const got = subjectsOf(r);
    expect(got.map((s) => `${s.what}:${s.name}`)).toEqual(['place:Old Abbey', 'land:Test Downs', 'trail:Esk Valley Way', 'place:Midtown', 'place:Great Top', 'water:River Esk']);
    // Land, water and trails are found on the walk's own line, part of the way along it.
    const downs = got.find((s) => s.name === 'Test Downs')!;
    expect(downs.lat).toBeCloseTo(54.612, 3);
    expect(downs.length).toBe(3000);
    // The pub, the hotel, the barn nobody has written about, the cross that is only in the catalogue and the corner of a park are not stories;
    // nor is a second thing in the same spot, or a second name for the same article.
    expect(got.some((s) => /Plough|Hotel|Barn|Cross|Tiny|Cairn|North Top/.test(s.name))).toBe(false);
    // A walk with nothing of the kind has none.
    expect(subjectsOf(walk())).toEqual([]);
  });

  it('takes its headline picture from what the walk is for, not a village it passes through', () => {
    // A walk over the downs, named for them and for the village beyond: the downs first, and even a well-known
    // sight it is not named for before the village.
    const r = walk({
      title: 'Test Downs and Midtown circular',
      highlights: [
        place('Midtown', 'place', 5000, { lat: 54.61, place: 'village', info: { wikipedia: 'en:Midtown' } }),
        place('Old Abbey', 'historic', 2000, { lat: 54.605, sub: 'abbey', info: { wikipedia: 'en:Old Abbey' } }),
      ],
      lands: [{ name: 'Test Downs', length: 3000, at: 4000 }],
      waters: [{ name: 'River Esk', length: 2500, at: 8500 }],
      trails: [{ name: 'Esk Valley Way (East)', length: 6000 }],
    });
    expect(leadOrder(r).map((s) => s.name)).toEqual(['Test Downs', 'Old Abbey', 'Midtown', 'River Esk', 'Esk Valley Way']);
    // Named for neither: the country, the sight and the water come before the village and the waymarked trail.
    const plain = leadOrder({ ...r, title: 'A circular' } as RouteResult).map((s) => s.name);
    expect(plain.slice(0, 3)).toEqual(['Test Downs', 'Old Abbey', 'River Esk']);
    expect(plain.indexOf('Midtown')).toBeGreaterThan(plain.indexOf('River Esk'));
  });
});

describe('reading an article', () => {
  const article = [
    'Kirkstall Abbey is a ruined Cistercian monastery in Kirkstall, north-west of Leeds city centre in West Yorkshire, England. It is set in a public park on the north bank of the River Aire.',
    '',
    '',
    '== Geology ==',
    'The abbey is built of Millstone Grit, which was quarried near by and is a coarse sandstone that weathers to a dark colour over the centuries.',
    '',
    '== Foundation ==',
    'Henry de Lacy, Lord of the manor of Pontefract, promised to dedicate an abbey to the Virgin Mary should he survive a serious illness. He recovered and agreed to give the Abbot of Fountains Abbey land at Barnoldswick.',
    'Short.',
    'Abbot Alexander with twelve Cistercian monks from Fountains went to Barnoldswick and after demolishing the existing church attempted to build the abbey on Henry de Lacy\'s land.',
    '',
    '== Dissolution and later history ==',
    'On 22 November 1539 the abbey was surrendered to Henry VIII\'s commissioners in the Dissolution of the Monasteries.',
    '',
    '== References ==',
  ].join('\n');

  it('cuts it at its headings and tells the part about its past', () => {
    const sections = sectionsOf(article);
    expect(sections.map((s) => s.heading)).toEqual(['', 'Geology', 'Foundation', 'Dissolution and later history', 'References']);
    const told = tellingOf(sections)!;
    expect(told.heading).toBe('Foundation');
    expect(told.text).toMatch(/^Henry de Lacy, Lord of the manor of Pontefract/);
    expect(told.text).toMatch(/Abbot Alexander/);
    expect(told.text).not.toMatch(/Short\./);
  });

  it('reads through a heading with headings of its own, and falls back on legend and then the name', () => {
    const nested = sectionsOf('Lead.\n== History ==\n=== Tourism ===\nShepherds crossed the mountain for centuries, but recreational visits began only in the late eighteenth century, and the first guidebook account of an ascent dates from 1787.\n== Ecology ==\nText.');
    expect(tellingOf(nested)).toEqual({ heading: 'History', text: expect.stringMatching(/^Shepherds crossed/) });
    const name = sectionsOf('Lead.\n== Etymology ==\nThe name is thought to come from the Old Norse for a ridge where there was a shelter, or else from a Brittonic word for a bare slope; neither is certain, and the early spellings do not settle it.\n== Natural history ==\nA long passage about the plants and the birds of the fell which is not about its past at all, however much it might look as though it were from its heading.');
    expect(tellingOf(name)?.heading).toBe('The name');
    expect(tellingOf(sectionsOf('Lead only.\n== Geology ==\nRock.'))).toBeNull();
  });

  it('says what it is listed as', () => {
    expect(badgesOf(['1150s establishments in England', 'Grade I listed monasteries', 'Grade II listed ruins', 'Scheduled monuments in West Yorkshire', 'Museums in Leeds'])).toEqual(['Scheduled monument', 'Grade I listed', 'Founded in the 1150s']);
    expect(badgesOf(['Munros', 'Marilyns of Scotland', 'Highest points of historic Scottish counties', 'Sites of Special Scientific Interest in North Lochaber'])).toEqual(['Munro', 'County top', 'Site of Special Scientific Interest', 'Marilyn']);
    expect(badgesOf(['Footpaths in Kent', 'Long-distance footpaths in England'])).toEqual(['Long-distance path']);
    expect(badgesOf(['Fells of the Lake District'])).toEqual([]);
  });

  it('shows an article once, however many names on the walk led to it', () => {
    const s = (name: string, what: Subject['what']): Subject => ({ id: name, name, what, at: 0, lat: 54.4, lon: -2.9 });
    const story = (url: string) => ({ title: url, lead: 'Lead.', badges: [], url });
    const got = onceEach([{ s: s('Wansfell', 'land'), story: story('w') }, { s: s('Old Mill', 'place'), story: story('m') }, { s: s('Wansfell Pike', 'place'), story: story('w') }]);
    expect(got.map((t) => t.s.name)).toEqual(['Wansfell Pike', 'Old Mill']);
  });

  it('knows a namesake from the thing itself', () => {
    const at: Subject = { id: 'land:x', name: 'Epsom Downs', what: 'land', at: 0, lat: 51.31, lon: -0.25 };
    const page = (over: object) => ({ title: 'Epsom Downs', extract: 'Epsom Downs is an area of chalk upland near Epsom, Surrey.', categories: [], description: 'Area of chalk upland in Surrey, England', ...over });
    // With no position given, it must be called the same and be in these islands.
    expect(fits(page({}), at)).toBe(true);
    expect(fits(page({ title: 'Epsom Downs (album)', description: 'Album by a band', extract: 'Epsom Downs is the third album.' }), at)).toBe(false);
    // With a position, it must be near.
    expect(fits(page({ lat: 51.32, lon: -0.26 }), at)).toBe(true);
    expect(fits(page({ lat: -37.8, lon: 145.0, description: 'Suburb of Melbourne' }), at)).toBe(false);
    // A river's article is placed at its mouth, which may be a good way off; a trail's nowhere at all.
    const river: Subject = { ...at, what: 'water', name: 'River Mole' };
    expect(fits(page({ title: 'River Mole', lat: 51.4, lon: -0.34, description: 'Tributary of the River Thames' }), river)).toBe(true);
    const trail: Subject = { ...at, what: 'trail', name: 'North Downs Way' };
    expect(fits(page({ title: 'North Downs Way', description: 'Long-distance footpath in the south of England' }), trail)).toBe(true);
    expect(fits(page({ title: 'North Downs Way', description: 'Song by a band', extract: 'A single released in 1999.' }), trail)).toBe(false);
  });

  it('takes a list of namesakes, or no article, for nothing', () => {
    expect(pageOf({ query: { pages: { '-1': { title: 'Nowhere', missing: '' } } } })).toBeNull();
    expect(pageOf({ query: { pages: { 5: { title: 'Castle Hill', extract: 'Castle Hill may refer to:', pageprops: { disambiguation: '' } } } } })).toBeNull();
    expect(pageOf({ query: { pages: { 7: { title: 'Latrigg', extract: 'Latrigg is a fell.', categories: [{ title: 'Category:Fells of the Lake District' }], coordinates: [{ lat: 54.61, lon: -3.12 }] } } } })).toMatchObject({ title: 'Latrigg', categories: ['Fells of the Lake District'], lat: 54.61 });
  });
});

describe('looking a story up', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('finds land by its name, tells its story, and keeps it', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(decodeURIComponent(url));
      const body = url.includes('titles=Test%20Downs')
        ? { query: { pages: { 9: { title: 'Test Downs', description: 'Chalk upland in Surrey, England', extract: 'Test Downs is an area of chalk upland in Surrey, England, known for the races held on it since the seventeenth century.\n== History ==\nRacing on the downs is first recorded in 1661, and the great race that takes its name from the twelfth Earl was first run there in 1780; the crowds that came out from London for it were for a century and more among the largest gatherings in the country.', categories: [{ title: 'Category:Hills of Surrey' }] } } } }
        : { query: { pages: { '-1': { missing: '' } } } };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const downs: Subject = { id: 'land:testdowns:51.3,-0.3', name: 'Test Downs', what: 'land', at: 4000, length: 3000, lat: 51.31, lon: -0.25 };
    expect(knownStory(downs)).toBeUndefined();
    const story = await readStory(downs);
    expect(story).toMatchObject({ title: 'Test Downs', lead: expect.stringMatching(/^Test Downs is an area of chalk upland/), more: { heading: 'History', text: expect.stringMatching(/first run there in 1780/) }, badges: [], url: 'https://en.wikipedia.org/wiki/Test_Downs' });
    // It is there the next time without asking.
    const before = asked.length;
    expect(await readStory(downs)).toEqual(story);
    expect(asked.length).toBe(before);
    expect(knownStory(downs)).toEqual(story);
  });
});

describe('what was written of where a walk goes', () => {
  const rows: VoiceRow[] = [
    ['Test Downs', 54.615, -3.1, 2, 'Samuel Pepys', 'Diary', 1667, 'Words about the downs.', 'https://www.gutenberg.org/ebooks/1'],
    ['Test Downs', 54.615, -3.1, 2, 'Daniel Defoe', 'A Tour', 1724, 'More about the downs.', 'https://www.gutenberg.org/ebooks/2'],
    ['Far Fell', 54.9, -3.1, 3, 'John Keats', 'Letters', 1818, 'Nowhere near.', 'https://www.gutenberg.org/ebooks/3'],
    ['The Lake', 54.605, -3.125, 3, 'Thomas Gray', 'Journal', 1769, 'Within reach, to one side.', 'https://www.gutenberg.org/ebooks/4'],
    ['The Lake Shore', 54.6, -3.135, 3, 'Thomas Gray', 'Journal', 1769, 'Just out of reach.', 'https://www.gutenberg.org/ebooks/4'],
  ];
  it('finds the passages about places the walk passes, once a place, in the order met', () => {
    const got = heardOn(walk(), rows);
    expect(got.map((v) => `${v.author}: ${v.place}`)).toEqual(['Thomas Gray: The Lake', 'Samuel Pepys: Test Downs']);
    expect(got[1].at).toBeGreaterThan(3000);
    expect(got[1].at).toBeLessThan(7000);
    expect(heardOn(walk({ coords: [51, 0, 51.01, 0] }), rows)).toEqual([]);
    // Words about somewhere farther off are for the walk that is named for it.
    expect(heardOn(walk(), rows).some((v) => v.place === 'The Lake Shore')).toBe(false);
    expect(heardOn(walk({ title: 'The Lake Shore circular' }), rows).some((v) => v.place === 'The Lake Shore')).toBe(true);
  });

  it('puts first what the walk is named for', () => {
    const got = heardOn(walk({ title: 'The Lake circular' }), rows, 1);
    expect(got.map((v) => v.place)).toEqual(['The Lake']);
    expect(heardOn(walk(), rows, 1).map((v) => v.place)).toEqual(['Test Downs']);
  });

  it('ships passages that are whole, placed in these islands and say where they are from', async () => {
    const all = (await import('../src/ui/voices.json')).default as unknown as VoiceRow[];
    expect(all.length).toBeGreaterThan(150);
    for (const [place, lat, lon, reach, author, work, year, quote, url] of all) {
      expect(place && author && work).toBeTruthy();
      expect(lat).toBeGreaterThan(49.8);
      expect(lat).toBeLessThan(60.9);
      expect(lon).toBeGreaterThan(-10.7);
      expect(lon).toBeLessThan(1.9);
      expect(reach).toBeGreaterThan(0);
      expect(reach).toBeLessThanOrEqual(8);
      // Nobody in it wrote after 1955: the words are everybody's.
      expect(year).toBeLessThan(1956);
      expect(quote.length).toBeGreaterThan(50);
      expect(quote.length).toBeLessThan(360);
      expect(url).toMatch(/^https:\/\/(www\.gutenberg\.org|archive\.org)\//);
    }
  });
});
