/** A route on paper. */
import { describe, expect, it } from 'vitest';
import type { RouteResult } from '../src/engine/planner';
import { placesToPrint } from '../src/ui/components/PrintView';

describe('the printed sheet', () => {
  const place = (name: string | undefined, kind: string, at: number) => ({ id: `${name}${at}`, name, kind, at, lat: 54, lon: -3 });

  it('lists each named place once, in the order met, and says what the useful ones are', () => {
    const r = { highlights: [place('The Swan', 'pub', 900), place(undefined, 'viewpoint', 1200), place('Stock Ghyll Force', 'waterfall', 2100), place('The Swan', 'pub', 5200), place('Old Mill', 'historic', 6000)] } as unknown as RouteResult;
    expect(placesToPrint(r)).toEqual([
      { name: 'The Swan', at: 900, what: 'pub' },
      { name: 'Stock Ghyll Force', at: 2100, what: 'waterfall' },
      { name: 'Old Mill', at: 6000, what: '' },
    ]);
  });

  it('keeps the list to what fits', () => {
    const r = { highlights: Array.from({ length: 40 }, (_, i) => place(`Place ${i}`, 'cafe', i * 100)) } as unknown as RouteResult;
    expect(placesToPrint(r)).toHaveLength(14);
    expect(placesToPrint(r, 5).map((p) => p.name)).toEqual(['Place 0', 'Place 1', 'Place 2', 'Place 3', 'Place 4']);
  });
});
