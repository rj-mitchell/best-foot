/** Directions written out in full: what kind of junction, which way afterwards, and what is passed. */
import { describe, expect, it } from 'vitest';
import { Graph } from '../src/engine/graph';
import type { RouteResult } from '../src/engine/planner';
import { joinWalks, shortestPath, walkCoords } from '../src/engine/route';
import { compass, describeWalk, fullPhrase, junctionOf, reverseMarks, reverseTurns, turnPhrase } from '../src/engine/turns';
import type { OsmWay } from '../src/engine/types';
import { setOffHeading, writtenDirections } from '../src/ui/guide';

const LAT0 = 54;
const LON0 = -3;
const at = (x: number, y: number): [number, number] => [LAT0 + y / 111000, LON0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180))];

type Line = { pts: [number, number][]; tags: Record<string, string>; stiles?: number[]; gates?: number[] };
function map(lines: Line[]): Graph {
  const ids = new Map<string, number>();
  const node = (x: number, y: number) => {
    const k = `${x},${y}`;
    if (!ids.has(k)) ids.set(k, ids.size + 1);
    return ids.get(k)!;
  };
  const ways: OsmWay[] = lines.map((l, i) => ({ id: i + 1, nodes: l.pts.map(([x, y]) => node(x, y)), coords: l.pts.flatMap(([x, y]) => at(x, y)), tags: l.tags, stiles: l.stiles, gates: l.gates }));
  return Graph.build(ways, [], []);
}

const path = { highway: 'path', designation: 'public_footpath' };
const bridleway = { highway: 'bridleway' };

// A footpath north from a lane, over a stile, across a named road, over a footbridge, to where a
// bridleway crosses it; beyond that it forks, and the left fork ends on Mill Lane, which runs
// east and west.
const g = map([
  { pts: [[-200, 0], [0, 0], [200, 0]], tags: { highway: 'unclassified' } },
  { pts: [[0, 0], [0, 100], [0, 200]], tags: path, stiles: [1] },
  { pts: [[-300, 200], [0, 200], [300, 200]], tags: { highway: 'secondary', name: 'Kendal Road' } },
  { pts: [[0, 200], [0, 300]], tags: path },
  { pts: [[0, 300], [0, 330]], tags: { ...path, bridge: 'yes' } },
  { pts: [[0, 330], [0, 500]], tags: path },
  { pts: [[-300, 500], [0, 500], [300, 500]], tags: bridleway },
  { pts: [[0, 500], [0, 700]], tags: path },
  { pts: [[0, 700], [-60, 900]], tags: path, gates: [1] },
  { pts: [[0, 700], [60, 900]], tags: path },
  { pts: [[-300, 900], [-60, 900], [200, 900]], tags: { highway: 'tertiary', name: 'Mill Lane' } },
  // A track that carries straight on where a lane ends, with nothing else there.
  { pts: [[300, 500], [600, 500]], tags: { highway: 'unclassified' } },
]);
const vertex = (x: number, y: number) => {
  const [lat, lon] = at(x, y);
  return g.snap({ lat, lon }, 20)!.vertex;
};
const walk = (...xy: [number, number][]) => joinWalks(...xy.slice(1).map((p, i) => shortestPath(g, vertex(...xy[i]), vertex(...p))!));
const route = (...xy: [number, number][]) => {
  const w = walk(...xy);
  const said = describeWalk(g, w);
  const coords = walkCoords(g, w);
  const length = w.edges.reduce((s, e) => s + g.edges[e].len, 0);
  const [a, b] = [xy[0], xy[xy.length - 1]].map(([x, y]) => at(x, y));
  return { length, coords, turns: said.turns, marks: said.marks, highlights: [], start: { lat: a[0], lon: a[1] }, end: { lat: b[0], lon: b[1] } } as unknown as RouteResult;
};
const steps = (r: RouteResult) => writtenDirections(r).map((s) => `${s.passing ? '· ' : ''}${s.text}`);

describe('directions in full', () => {
  it('names compass points', () => {
    expect([0, 44, 46, 90, 180, 225, 315, 350, -90].map(compass)).toEqual(['north', 'north-east', 'north-east', 'east', 'south', 'south-west', 'north-west', 'north', 'west']);
    expect(setOffHeading(at(0, 0).concat(at(0, 100)))).toBe('north');
    expect(setOffHeading(at(0, 0).concat(at(-30, 30), at(-80, 80)))).toBe('north-west');
    expect(setOffHeading(at(0, 0).concat(at(0, 5)))).toBeNull();
  });

  it('says what is crossed and climbed over on the way, as well as where to turn', () => {
    expect(steps(route([0, 0], [0, 500], [300, 500]))).toEqual([
      'Set off north along the footpath',
      '· Go over a stile',
      '· Cross Kendal Road',
      '· Cross the footbridge',
      'Where the paths cross, turn right onto the bridleway, heading east',
      'Arrive at the end of the walk',
    ]);
  });

  it('says what kind of junction a turn is made at', () => {
    const fork = describeWalk(g, walk([0, 500], [0, 700], [-60, 900])).turns;
    expect(fork.map(junctionOf)).toEqual(['fork']);
    expect(fork.map((t) => fullPhrase(t))).toEqual(['At the fork, take the left fork, heading north']);
    // The path ends on the lane, which goes both ways: a T-junction.
    const tee = describeWalk(g, walk([0, 700], [-60, 900], [200, 900])).turns.at(-1)!;
    expect(junctionOf(tee)).toBe('tee');
    expect(fullPhrase(tee)).toBe('At the T-junction, turn right onto Mill Lane, heading east');
    // Ways ahead and to both sides: a crossroads. A road that carries on, with nothing opposite: a turning off it.
    const off = describeWalk(g, walk([-300, 200], [0, 200], [0, 500])).turns[0];
    expect(junctionOf(off)).toBe('cross');
    expect(fullPhrase(off)).toBe('At the crossroads, turn left onto the footpath, heading north');
    const lane = describeWalk(g, walk([-300, 900], [-60, 900], [0, 700])).turns[0];
    expect(junctionOf(lane)).toBe('off');
    expect(fullPhrase(lane)).toBe('Turn right off Mill Lane, onto the footpath, heading south');
  });

  it('keeps what is said aloud short', () => {
    const t = describeWalk(g, walk([0, 700], [-60, 900], [200, 900])).turns.at(-1)!;
    expect(turnPhrase(t)).toBe('Turn right onto Mill Lane');
    // A walk saved before junctions were recorded is still read out, the short way.
    expect(fullPhrase({ at: 10, angle: 90, onto: 'Mill Lane', from: 'the path' })).toBe('Turn right onto Mill Lane');
  });

  it('puts a gate at a junction into the turn made there', () => {
    expect(steps(route([0, 500], [0, 700], [-60, 900], [200, 900])).slice(1, 3)).toEqual([
      'At the fork, take the left fork, heading north',
      'Go through a kissing gate, then at the T-junction, turn right onto Mill Lane, heading east',
    ]);
  });

  it('says when a path runs out onto a road and the way is simply straight on', () => {
    const r = route([-300, 500], [600, 500]);
    expect(steps(r)).toEqual(['Set off east', '· Carry straight on along the lane', 'Arrive at the end of the walk']);
    // …and the same things the other way round.
    const back = { ...r, coords: [], turns: reverseTurns(r.turns!, r.length), marks: reverseMarks(r.marks!, r.length) } as RouteResult;
    expect(steps(back)).toEqual(['Set off', '· Carry straight on along the bridleway', 'Arrive at the end of the walk']);
  });

  it('reads a junction the same from the other side', () => {
    const there = describeWalk(g, walk([0, 0], [0, 500], [300, 500]));
    const back = reverseTurns(there.turns, 800).map((t) => fullPhrase(t));
    expect(back).toEqual(describeWalk(g, walk([300, 500], [0, 500], [0, 0])).turns.map((t) => fullPhrase(t)));
    expect(back).toEqual(['Where the paths cross, turn left onto the footpath, heading south']);
    expect(reverseMarks(there.marks, 800).map((m) => m.text)).toEqual(['Cross the footbridge', 'Cross Kendal Road', 'Go over a stile']);
  });
});
