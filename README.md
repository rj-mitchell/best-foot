# Trails

A walking app for the UK. It shows footpaths and hiking trails on a map, plans
routes along them, and suggests walks from wherever you are for the time or
distance you have — including one-way walks with the bus or train back.

It is a web app that installs to a phone's home screen. There is no server:
everything runs in the browser, on open data.

<p>
  <img src="docs/screenshot-home.png" width="250" alt="Home screen: map with a start picker and distance slider">
  <img src="docs/screenshot-results.png" width="250" alt="Suggested walks from Keswick drawn on the map">
  <img src="docs/screenshot-detail.png" width="250" alt="A one-way walk with the bus back: service, frequency and next departures">
</p>

## What it does

- **Map of paths and trails.** Public footpaths, bridleways, other paths and
  tracks drawn over an outdoor base map with hill shading, plus long-distance
  and local waymarked trails. Three base maps: outdoor, OpenTopoMap, standard
  OpenStreetMap.
- **Find a walk.** Give a start (search for a place, use your location, or tap
  the map) and either a distance or a time. You get up to four circular walks
  and up to three one-way walks, each with distance, estimated time, climb,
  an elevation profile, what is underfoot (paths / tracks / lanes / roads),
  the named trails it follows and what you pass on the way (summits, water,
  pubs, cafés, viewpoints, toilets).
- **Ride back.** One-way walks end at a stop with a service back to the start.
  The app reads that day's timetable and shows which service, where to board,
  how often it runs ("every 30–60 min"), the next departures after you expect
  to finish, and the last one. You can flip any one-way walk to "ride first",
  taking the bus out and walking home.
- **Plan a route.** Tap points on the map and the app joins them along paths,
  preferring footpaths and quiet ways to roads.
- **Follow a walk.** Shows your position, distance left and time left, warns
  when you stray from the route, and keeps the screen awake.
- **Export GPX** for use in other apps or on a GPS.

Time estimates use your chosen pace plus Naismith's rule (an extra minute for
every 10 m of climb), so a time target gives shorter routes in the hills.

## Running it

Needs Node 22 or later.

```
npm install
npm run dev        # development server
npm test           # engine tests (offline, against a recorded map extract)
npm run build      # type-check and build to dist/
npm run preview    # serve the build locally
```

The build in `dist/` is plain static files with relative paths, so it can be
hosted anywhere that serves over HTTPS (location access and installing to the
home screen both need HTTPS).

Try the engine without the UI:

```
npx tsx scripts/try-suggest.ts 54.6013 -3.1347 10            # 10 km from Keswick
npx tsx scripts/try-suggest.ts 53.3649 -1.8160 180min linear # 3 hours from Edale, one-way only
```

## How it works

```
src/engine/    route finding and data handling; no browser APIs, runs in Node too
  osm.ts         downloads paths, trails and points of interest; caches by map tile
  profile.ts     which ways are walkable and how pleasant (footpath … main road)
  graph.ts       the path network as a graph; snapping points to it
  route.ts       shortest-path search, statistics for a walk
  suggest.ts     generating and ranking circular and one-way walks
  elevation.ts   height profiles, ascent, time estimates
  transit.ts     stops reachable by public transport, timetables, frequencies
  planner.ts     ties the above together; naming walks
src/worker/    runs the engine in a Web Worker so the map stays smooth
src/ui/        the interface (Preact) and the map (MapLibre GL)
test/          engine tests and a recorded extract around Keswick
scripts/       command-line helpers for trying the engine and refreshing the fixture
```

**Circular walks** are built by picking turning points in each compass
direction at a suitable distance, joining start → A → B → start along the most
pleasant paths while penalising re-use of ground already walked, then trimming
dead-end spurs. Candidates are scored on how close they are to the target, how
much is off-road, how little is repeated, how round the shape is, and how much
follows waymarked trails or passes notable features; the final list favours
walks that differ from each other.

**One-way walks** start from the transport side: the app first asks which stops
have a ride back to the start, keeps those the right distance away, routes to
each, then reads the full day's timetable for the best few.

## Data sources

All are free and need no account or key. Their terms shape what this app can be
used for, so they are worth reading before publishing it widely.

| What | Source | Notes |
| --- | --- | --- |
| Paths, trails, places | [OpenStreetMap](https://www.openstreetmap.org/copyright) via public [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) servers | © OpenStreetMap contributors, ODbL. Shared volunteer-run servers — see limitations. |
| Bus and train times, place search | [Transitous](https://transitous.org) | Free for **non-commercial, open-source** projects; heavy use (hundreds of journey requests a day) needs their agreement. Data sources: [transitous.org/sources](https://transitous.org/sources/). |
| Outdoor base map | [OpenFreeMap](https://openfreemap.org) | © OpenMapTiles, OpenStreetMap contributors. |
| Topographic base map | [OpenTopoMap](https://opentopomap.org) | CC-BY-SA. |
| Standard base map | OpenStreetMap tile servers | Subject to the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/); not suitable for heavy use. |
| Trail overlay when zoomed out | [Waymarked Trails](https://hiking.waymarkedtrails.org) | CC-BY-SA. |
| Heights | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS | Mapzen/Tilezen; includes Ordnance Survey and Environment Agency data for the UK. |

Attribution for whichever layers are showing is displayed on the map.

## Limitations

- **Map data servers can be slow or busy.** The first search in a new area
  downloads its paths from public Overpass servers, which usually takes
  5–30 seconds and occasionally fails when they are overloaded; the app retries
  and says so. Areas already visited are stored on the device for 45 days and
  load instantly. A dependable public service would need its own pre-built
  extract of Great Britain, or a caching proxy.
- **Rights of way.** OpenStreetMap records most, but not all, public rights of
  way, and coverage of who may walk on farm tracks and private drives is
  patchy. Where a walk uses tracks with no recorded right of way, the app says
  how much and warns they may be private. Scotland's access rights differ and are treated the same
  way for now. Always follow signs on the ground.
- **Timetables** are scheduled times, not live running, and come from open
  feeds that can lag behind operators' changes. On very busy city routes the
  app may not read the whole evening, in which case it leaves out the "last
  departure" rather than guess. Check before relying on the last bus.
- **Not for navigation in poor conditions.** There is no offline base map, and
  terrain difficulty is only roughly reflected (routes over ground tagged as
  demanding are flagged). Carry a proper map in the hills.
- **UK only.** Place search and suggestions are limited to the UK; Northern
  Ireland works where OpenStreetMap and timetable coverage allow.

## Ideas for later

- Offline maps for a chosen area.
- Saved and shared walks.
- Live departures where operators publish them.
- A pre-built path network for Great Britain to remove the dependency on
  public Overpass servers and make searches instant.
- Using official rights-of-way data from councils where it is openly licensed.
