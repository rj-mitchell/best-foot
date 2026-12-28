/** Following a walk: the turns, what is said, what is recorded, and passing a walk on. */
import { describe, expect, it } from 'vitest';
import { Graph } from '../src/engine/graph';
import { shortestPath, joinWalks, walkCoords } from '../src/engine/route';
import { waypointsAlong } from '../src/engine/trace';
import { reverseTurns, turnPhrase, turnsOf, type Turn } from '../src/engine/turns';
import type { RouteResult } from '../src/engine/planner';
import type { OsmWay } from '../src/engine/types';
import { addFix, finish, newTrack } from '../src/ui/done';
import { Guide, nextTurn, spoken, writtenDirections } from '../src/ui/guide';
import { packLine, readShareLink, shareLink, simplify, unpackLine } from '../src/ui/share';

const LAT0 = 54;
const LON0 = -3;
const at = (x: number, y: number): [number, number] => [LAT0 + y / 111000, LON0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180))];

/** A map of the given lines ([x, y] in metres), each with its own tags. */
function map(lines: { pts: [number, number][]; tags: Record<string, string> }[]): Graph {
  const ids = new Map<string, number>();
  const node = (x: number, y: number) => {
    const k = `${x},${y}`;
    if (!ids.has(k)) ids.set(k, ids.size + 1);
    return ids.get(k)!;
  };
  const ways: OsmWay[] = lines.map((l, i) => ({ id: i + 1, nodes: l.pts.map(([x, y]) => node(x, y)), coords: l.pts.flatMap(([x, y]) => at(x, y)), tags: l.tags }));
  return Graph.build(ways, [], []);
}
const vertex = (g: Graph, x: number, y: number) => {
  const [lat, lon] = at(x, y);
  return g.snap({ lat, lon }, 20)!.vertex;
};
const path = { highway: 'path', designation: 'public_footpath' };
const bridleway = { highway: 'bridleway' };

describe('where a walk turns', () => {
  // North up a footpath to a crossroads; a bridleway crosses it; further on the path forks.
  const g = map([
    { pts: [[0, 0], [0, 300]], tags: path },
    { pts: [[0, 300], [0, 600]], tags: path },
    { pts: [[-300, 300], [0, 300]], tags: bridleway },
    { pts: [[0, 300], [300, 300]], tags: bridleway },
    { pts: [[0, 600], [-60, 800]], tags: path },
    { pts: [[0, 600], [60, 800]], tags: path },
    // A path that only bends: no junction, so nothing to say.
    { pts: [[300, 300], [500, 300], [500, 500]], tags: bridleway },
  ]);
  const walk = (...xy: [number, number][]) => joinWalks(...xy.slice(1).map((p, i) => shortestPath(g, vertex(g, ...xy[i]), vertex(g, ...p))!));

  it('says turn at a junction, and says onto what', () => {
    const turns = turnsOf(g, walk([0, 0], [0, 300], [300, 300]));
    expect(turns).toHaveLength(1);
    expect(Math.abs(turns[0].at - 300)).toBeLessThan(3);
    expect(turnPhrase(turns[0])).toBe('Turn right onto the bridleway');
    expect(turnPhrase(turnsOf(g, walk([0, 0], [0, 300], [-300, 300]))[0])).toBe('Turn left onto the bridleway');
  });

  it('says nothing for going straight over a crossing, or round a bend', () => {
    expect(turnsOf(g, walk([0, 0], [0, 300], [0, 600])).map(turnPhrase).filter(Boolean)).toEqual([]);
    expect(turnsOf(g, walk([0, 300], [300, 300], [500, 500])).map(turnPhrase).filter(Boolean)).toEqual([]);
  });

  it('says which way to keep at a fork', () => {
    expect(turnsOf(g, walk([0, 300], [0, 600], [-60, 800])).map(turnPhrase).filter(Boolean)).toEqual(['Keep left']);
    expect(turnsOf(g, walk([0, 300], [0, 600], [60, 800])).map(turnPhrase).filter(Boolean)).toEqual(['Keep right']);
  });

  it('says to turn round at the end of a there-and-back', () => {
    const turns = turnsOf(g, walk([0, 0], [0, 300], [300, 300], [0, 300], [0, 0]));
    expect(turns.map(turnPhrase)).toEqual(['Turn right onto the bridleway', 'Turn round and go back the way you came', 'Turn left onto the footpath']);
  });

  it('reads the same junctions the other way round', () => {
    const turns = turnsOf(g, walk([0, 0], [0, 300], [300, 300]));
    const back = reverseTurns(turns, 600);
    expect(Math.abs(back[0].at - 300)).toBeLessThan(3);
    expect(turnPhrase(back[0])).toBe('Turn left onto the footpath');
    // …which is what walking it that way finds for itself.
    expect(turnsOf(g, walk([300, 300], [0, 300], [0, 0])).map(turnPhrase)).toEqual(['Turn left onto the footpath']);
    // Coming down to the fork from one of its arms there is only one way on.
    const down = reverseTurns(turnsOf(g, walk([0, 300], [0, 600], [-60, 800])), 509);
    expect(down.map(turnPhrase).filter(Boolean)).toEqual([]);
  });

  it('goes straight from one point to another on the same stretch of path', () => {
    // Both points are part way along the first path: the way between them is not via its end.
    const a = vertex(g, 0, 60);
    const b = vertex(g, 0, 200);
    const c = vertex(g, 0, 130);
    const len = (w: { edges: number[] }) => w.edges.reduce((s, e) => s + g.edges[e].len, 0);
    expect(len(shortestPath(g, a, b)!)).toBeCloseTo(140, 0);
    expect(len(shortestPath(g, a, c)!)).toBeCloseTo(70, 0);
    expect(len(shortestPath(g, c, b)!)).toBeCloseTo(70, 0);
    // And the same place asked for twice is the same point.
    expect(vertex(g, 0, 130)).toBe(c);
    const line = walkCoords(g, shortestPath(g, a, b)!);
    expect(line.length).toBeGreaterThanOrEqual(4);
  });
});

describe('what is said while walking', () => {
  const turns: Turn[] = [
    { at: 300, angle: 90, onto: 'the bridleway', from: 'the footpath' },
    { at: 330, angle: -40, onto: 'the bridleway', from: 'the bridleway' },
    { at: 900, angle: 5, onto: 'the path', from: 'the path' },
    { at: 1500, angle: -95, onto: 'Mill Lane', from: 'the path' },
  ];
  const on = (along: number, off = 3) => ({ along, off, segment: 0 });

  it('finds the next turn, and joins two that come together', () => {
    expect(nextTurn(turns, 100)).toMatchObject({ dist: 200, phrase: 'Turn right onto the bridleway', then: 'then bear left' });
    // The junction that needs nothing doing is passed over.
    expect(nextTurn(turns, 400)).toMatchObject({ dist: 1100, phrase: 'Turn left onto Mill Lane' });
    expect(nextTurn(turns, 1600)).toBeNull();
    expect(nextTurn(undefined, 0)).toBeNull();
  });

  it('announces a turn once ahead and once on reaching it', () => {
    const g = new Guide(turns, 2000, 'km');
    expect(g.update(on(100), 10, 0)).toBeNull();
    expect(g.update(on(230), 10, 10)?.text).toBe('In 70 metres, turn right onto the bridleway, then bear left.');
    expect(g.update(on(250), 10, 20)).toBeNull();
    expect(g.update(on(285), 10, 30)?.text).toBe('Turn right onto the bridleway, then bear left.');
    expect(g.update(on(295), 10, 40)).toBeNull();
    expect(spoken(64, 'mi')).toBe('70 yards');
  });

  it('warns on leaving the route, not on one stray fix, and says when back', () => {
    const g = new Guide(turns, 2000, 'km');
    expect(g.update(on(500, 70), 10, 0)).toBeNull();
    expect(g.update(on(500, 5), 10, 5)).toBeNull();
    expect(g.update(on(520, 70), 10, 10)).toBeNull();
    const warned = g.update(on(530, 80), 10, 15);
    expect(warned).toMatchObject({ alert: true });
    expect(warned!.text).toMatch(/left the route.*80 metres/);
    // Not again straight away…
    expect(g.update(on(530, 90), 10, 30)).toBeNull();
    // …but again if it goes on.
    expect(g.update(on(530, 120), 10, 110)?.text).toMatch(/Still off the route/);
    expect(g.update(on(540, 10), 10, 120)?.text).toBe('Back on the route.');
    // A fix too vague to trust proves nothing.
    expect(g.update(on(560, 60), 80, 130)).toBeNull();
    expect(g.update(on(560, 60), 80, 140)).toBeNull();
  });

  it('writes the same directions out as a list', () => {
    const r = {
      length: 2000, turns, start: { lat: 54, lon: -3 }, end: { lat: 54, lon: -3 },
      highlights: [{ id: 'a', kind: 'viewpoint', name: 'High Seat', at: 1200, lat: 54, lon: -3 }, { id: 'b', kind: 'bench', at: 1300, lat: 54, lon: -3 }],
    } as unknown as RouteResult;
    expect(writtenDirections(r).map((s) => [Math.round(s.at), s.text])).toEqual([
      [0, 'Set off along the footpath'],
      [300, 'Turn right onto the bridleway'],
      [330, 'Bear left'],
      [1200, 'Pass High Seat (viewpoint)'],
      [1500, 'Turn left onto Mill Lane'],
      [2000, 'Arrive back where you started'],
    ]);
    // A walk saved before turns were recorded has no directions to give.
    expect(writtenDirections({ ...r, turns: undefined })).toEqual([]);
  });

  it('says so on arriving', () => {
    const g = new Guide([], 2000, 'km');
    expect(g.update(on(1980), 10, 0)?.text).toMatch(/arrived/);
    expect(g.update(on(1990), 10, 5)).toBeNull();
  });
});

describe('the record of a walk', () => {
  const route = { title: 'Round', length: 1000, coords: [54, -3, 54.001, -3], shape: 'loop', highlights: [] } as unknown as RouteResult;

  it('keeps the way walked, and leaves out GPS jitter and jumps', () => {
    const t = newTrack(route, 0);
    const [lat0, lon0] = at(0, 0);
    expect(addFix(t, lat0, lon0, 10, 1000)).toBe(true);
    // Standing still, a vague fix, and a leap of 500 m in a second are none of them kept.
    expect(addFix(t, ...at(0, 4), 10, 2000)).toBe(false);
    expect(addFix(t, ...at(0, 40), 60, 3000)).toBe(false);
    expect(addFix(t, ...at(0, 500), 10, 3000)).toBe(false);
    expect(t.leaps).toBe(1);
    for (let i = 1; i <= 20; i++) expect(addFix(t, ...at(0, 20 * i), 10, 1000 + i * 15000)).toBe(true);
    expect(t.walked).toBeGreaterThan(395);
    expect(t.walked).toBeLessThan(405);
    const d = finish(route, t, 4, '  Muddy by the beck.  ');
    expect(d).toMatchObject({ title: 'Round', rating: 4, note: 'Muddy by the beck.', seconds: 300, planned: 1000 });
    expect(d.track).toHaveLength(42);
    // A first fix in the wrong place (a stale one from before setting off) does not stop the record:
    // after three that agree with each other, the track starts again from where the walker is.
    const u = newTrack(route, 0);
    expect(addFix(u, ...at(60000, 0), 10, 1000)).toBe(true);
    expect(addFix(u, ...at(0, 0), 10, 2000)).toBe(false);
    expect(addFix(u, ...at(0, 20), 10, 17000)).toBe(false);
    expect(addFix(u, ...at(0, 40), 10, 32000)).toBe(true);
    expect(addFix(u, ...at(0, 60), 10, 47000)).toBe(true);
    expect(u.pts).toHaveLength(4);
    expect(Math.round(u.walked)).toBe(20);
  });
});

describe('passing a walk on', () => {
  const line: number[] = [];
  for (let i = 0; i <= 200; i++) line.push(...at(1500 * Math.sin(i / 32), 1500 * Math.cos(i / 32) + (i % 7)));
  line.push(line[0], line[1]);

  it('packs a line into an address and gets it back', () => {
    const thin = simplify(line);
    expect(thin.length).toBeLessThan(line.length / 2);
    const packed = packLine(thin);
    expect(packed).toMatch(/^[A-Za-z0-9_-]+$/);
    const back = unpackLine(packed)!;
    expect(back).toHaveLength(thin.length);
    for (let i = 0; i < thin.length; i++) expect(back[i]).toBeCloseTo(thin[i], 4);
    expect(unpackLine('not a line!')).toBeNull();
    expect(unpackLine('')).toBeNull();
  });

  it('makes a link that carries the walk and its name', () => {
    const r = { title: 'Malham Cove & Gordale circular', shape: 'loop', coords: line } as unknown as RouteResult;
    const link = shareLink(r, 'https://example.org/app/#old');
    expect(link.startsWith('https://example.org/app/#walk=')).toBe(true);
    expect(link.length).toBeLessThan(1200);
    const got = readShareLink(new URL(link).hash)!;
    expect(got.title).toBe('Malham Cove & Gordale circular');
    expect(got.shape).toBe('loop');
    expect(got.line.length).toBe(simplify(line).length);
    expect(readShareLink('#something=else')).toBeNull();
    expect(readShareLink('')).toBeNull();
  });

  it('drops points along a line, and one at the far end of a there-and-back', () => {
    const straight = [...at(0, 0), ...at(0, 1000)];
    const pts = waypointsAlong(straight, 180);
    expect(pts.slice(0, 6).map((p) => Math.round(p.along))).toEqual([0, 180, 360, 540, 720, 900]);
    expect(pts).toHaveLength(7);
    expect(pts[6].lat).toBeCloseTo(straight[2], 9);
    // Out 250 m along a spur and back: the far end is one of the points.
    const spur = [...at(0, 0), ...at(0, 100), ...at(250, 100), ...at(0, 100), ...at(0, 300)];
    const tip = at(250, 100);
    expect(waypointsAlong(spur, 180).some((p) => Math.abs(p.lon - tip[1]) < 1e-7 && Math.abs(p.lat - tip[0]) < 1e-7)).toBe(true);
  });
});
