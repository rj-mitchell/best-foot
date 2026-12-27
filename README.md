# Trails

A walking app for Britain and Ireland. It shows footpaths and hiking trails on a map, plans
routes along them, and suggests walks from wherever you are for the time or
distance you have — including one-way walks with the bus or train back.

It is a web app that installs to a phone's home screen. There is no server:
everything runs in the browser, on open data.

<p>
  <img src="docs/screenshot-home.png" width="200" alt="Home screen: map with a start picker and distance slider">
  <img src="docs/screenshot-results.png" width="200" alt="A suggested one-way walk from Keswick with a pub stop and the bus back">
  <img src="docs/screenshot-detail.png" width="200" alt="The bus back: service, frequency and next departures">
  <img src="docs/screenshot-places.png" width="200" alt="Places along the way, with the suggested stop shown on the map">
</p>

## What it does

- **Map of paths and trails.** Public footpaths, bridleways, other paths and
  tracks drawn over an outdoor base map with hill shading, plus long-distance
  and local waymarked trails. Three base maps: outdoor, OpenTopoMap, standard
  OpenStreetMap.
- **Find a walk.** Give a start (search for a place, use your location, or tap
  the map) and either a distance or a time. You get up to four circular walks
  and up to three one-way walks, each with distance, estimated time, climb and
  descent, a difficulty grade, an elevation profile, what is underfoot (paths /
  tracks / lanes / roads), the named trails it follows and what you pass on the
  way.
- **Stop on the way.** Ask for a pub, a café or either, and walks are built to
  call at one partway round. Every walk shows its best place for a break.
- **Flatter or hillier.** Lean the suggestions towards gentle or hilly walks.
- **Places along the way.** Summits, lakes, waterfalls, viewpoints, historic
  sites, villages, pubs, cafés, restaurants, village shops, drinking water,
  picnic sites, toilets and car parks, each with how far into the walk it
  comes. Tap one to see it on the map. Places to eat and drink show whether
  they should be open when you get there (where the map records opening
  hours), whether food is served, whether dogs are welcome, and a link to
  their website. Pubs and cafés near the end of the walk are listed too.
- **Daylight.** Warns if you would finish after sunset.
- **Ride back.** One-way walks end at a stop with a service back to the start.
  The app reads that day's timetable and shows which service, where to board,
  how often it runs ("every 30–60 min"), the next departures after you expect
  to finish, and the last one. You can flip any one-way walk to "ride first",
  taking the bus out and walking home.
- **Plan a route.** Tap points on the map and the app joins them along paths,
  preferring footpaths and quiet ways to roads.
- **Follow a walk.** Shows your position, distance left and time left, warns
  when you stray from the route, and keeps the screen awake.
- **Save walks** on the device, and pick up a walk you were following if the
  app is closed part-way.
- **Export GPX** for use in other apps or on a GPS.

Time estimates use your chosen pace plus Naismith's rule (an extra minute for
every 10 m of climb), so a time target gives shorter routes in the hills. The
grade (easy, moderate, challenging, strenuous) treats each 100 m of climb as an
extra kilometre, and goes up one for rough mountain ground.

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

### Deploying

The app is hosted on Cloudflare Pages as the project `trails`.

`.github/workflows/deploy.yml` does the whole job: it tests and builds the app,
builds the ready-made path tiles (below), and deploys both. It runs on every
push to the repository's default branch and once a month, so the paths keep up
with OpenStreetMap. Until two repository secrets are set it only tests and
builds; with them it deploys. They are `CLOUDFLARE_API_TOKEN` (a
token with the Cloudflare Pages edit permission) and `CLOUDFLARE_ACCOUNT_ID`.

By hand, from a machine logged in to Cloudflare:

```
npm run build
scripts/build-tiles.sh dist/tiles     # optional: see below
npx wrangler pages deploy dist --project-name trails --branch main
```

Where that upload step is not available (it needs a second, short-lived
credential that some locked-down environments cannot pass on), the app alone
can be deployed as a Pages worker that serves its own files, using only an API
token with the Cloudflare Pages edit permission. This way cannot carry the path
tiles, so the app falls back to the public map servers:

```
node scripts/pages-worker.mjs dist /tmp/pagesite
npx wrangler pages functions build --build-output-directory /tmp/pagesite --outfile /tmp/_worker.bundle
curl -X POST "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/pages/projects/trails/deployments" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  --form-string 'manifest={}' --form-string 'branch=main' -F '_worker.bundle=@/tmp/_worker.bundle'
```

### Ready-made path tiles

Left to itself the app asks public Overpass servers to work out the paths of
each area it is shown. Those servers are shared and often full, which is where
nearly all of a slow first search goes. The fix is to do that work once for
the whole country:

```
scripts/build-tiles.sh <output dir>
```

downloads OpenStreetMap extracts for the UK and Ireland (plus the Isle of Man),
keeps what the app uses, and cuts it into one small file per map tile with a
`manifest.json` listing them: about 11,000 files and 830 MB in all,
in around a quarter of an hour. It needs `osmium-tool`. The tiles hold exactly
what a live query would have returned, because both go through the same code.

The app looks for the set in a `tiles` folder beside itself (or at
`VITE_TILES_URL`, set at build time). If it finds one, each tile is a single
quick download and tiles of open sea are known to be empty without asking. If
not, or if a tile cannot be fetched, it falls back to the public servers.

Try the engine without the UI:

```
npx tsx scripts/try-suggest.ts 54.6013 -3.1347 10            # 10 km from Keswick
npx tsx scripts/try-suggest.ts 53.3649 -1.8160 180min linear # 3 hours from Edale, one-way only
STOP=pub HILLS=gentle npx tsx scripts/try-suggest.ts 54.6006 -3.1347 10   # with a pub stop, flatter
```

## How it works

```
src/engine/    route finding and data handling; no browser APIs, runs in Node too
  osm.ts         fetches paths, trails and points of interest (ready-made tiles, or
                 public map servers); caches by map tile
  profile.ts     which ways are walkable and how pleasant (footpath … main road)
  graph.ts       the path network as a graph; snapping points to it
  route.ts       shortest-path search, statistics for a walk
  suggest.ts     generating and ranking circular and one-way walks
  elevation.ts   height profiles, ascent, time estimates, difficulty grade
  hours.ts       reads opening hours as recorded on OpenStreetMap
  sun.ts         sunrise and sunset
  transit.ts     stops reachable by public transport, timetables, frequencies
  planner.ts     ties the above together; naming walks
src/worker/    runs the engine in a Web Worker so the map stays smooth
src/ui/        the interface (Preact) and the map (MapLibre GL)
test/          engine tests and a recorded extract around Keswick
scripts/       building path tiles; helpers for trying the engine and refreshing the fixture
```

**Circular walks** are built by picking turning points in each compass
direction at a suitable distance, joining start → A → B → start along the most
pleasant paths while penalising re-use of ground already walked, then trimming
dead-end spurs. Candidates are scored on how close they are to the target, how
much is off-road, how little is repeated, how round the shape is, and how much
follows waymarked trails or passes notable features; the final list favours
walks that differ from each other.

**A stop on the way** makes suitable pubs or cafés into turning points, so
loops go out to one and come back another way, and one-way walks go via one
before heading for the bus. A place counts only if it comes after the first
third of the walk and is not known to be closed at the time you would arrive.

**One-way walks** start from the transport side: the app first asks which stops
have a ride back to the start, keeps those the right distance away, routes to
each, then reads the full day's timetable for the best few.

## Data sources

All are free and need no account or key. Their terms shape what this app can be
used for, so they are worth reading before publishing it widely.

| What | Source | Notes |
| --- | --- | --- |
| Paths, trails, places | [OpenStreetMap](https://www.openstreetmap.org/copyright): ready-made tiles built from [OpenStreetMap France extracts](https://download.openstreetmap.fr/extracts/), or public [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) servers | © OpenStreetMap contributors, ODbL. Shared volunteer-run servers — see limitations. |
| Bus and train times, place search | [Transitous](https://transitous.org) | Free for **non-commercial, open-source** projects; heavy use (hundreds of journey requests a day) needs their agreement. Data sources: [transitous.org/sources](https://transitous.org/sources/). |
| Outdoor base map | [OpenFreeMap](https://openfreemap.org) | © OpenMapTiles, OpenStreetMap contributors. |
| Topographic base map | [OpenTopoMap](https://opentopomap.org) | CC-BY-SA. |
| Standard base map | OpenStreetMap tile servers | Subject to the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/); not suitable for heavy use. |
| Trail overlay when zoomed out | [Waymarked Trails](https://hiking.waymarkedtrails.org) | CC-BY-SA. |
| Heights | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS | Mapzen/Tilezen; includes Ordnance Survey and Environment Agency data for the UK. |

Attribution for whichever layers are showing is displayed on the map.

## Limitations

- **Without ready-made tiles, map data can be slow.** A host that carries the
  path tiles serves each area in about a second. One that does not leaves the
  app to public Overpass servers: usually 5–20 seconds for the first search in
  a new area, longer when they are busy, and occasionally a failure, which the
  app reports. Either way, areas already visited are kept on the device and
  load at once, and circular walks are shown as soon as they are ready, before
  the one-way walks.
- **Ready-made tiles are as old as their last build** (monthly, with the
  deploy workflow), so a path added to OpenStreetMap last week may be missing.
- **Rights of way.** OpenStreetMap records most, but not all, public rights of
  way, and coverage of who may walk on farm tracks and private drives is
  patchy. Where a walk uses tracks with no recorded right of way, the app says
  how much and warns they may be private. Scotland's access rights differ and are treated the same
  way for now. Always follow signs on the ground.
- **Opening hours are patchy.** They come from OpenStreetMap, where only some
  pubs and cafés have them recorded (around one in five near Keswick). Where they are missing the app says so and assumes the place may be
  open; where they are written in a form it cannot read, it shows them as
  written. Bank holidays are not allowed for. Check before relying on a stop.
- **Timetables** are scheduled times, not live running, and come from open
  feeds that can lag behind operators' changes. On very busy city routes the
  app may not read the whole evening, in which case it leaves out the "last
  departure" rather than guess. Check before relying on the last bus.
- **Not for navigation in poor conditions.** There is no offline base map, and
  terrain difficulty is only roughly reflected (routes over ground tagged as
  demanding are flagged). Carry a proper map in the hills.
- **Britain and Ireland only.** Great Britain, Ireland and the Isle of Man.
  The Channel Islands are not covered. Bus and train times outside Great
  Britain depend on what the open timetable feeds hold.

## Ideas for later

- Offline maps for a chosen area.
- Sharing a walk with someone else by link.
- Live departures where operators publish them.
- Using official rights-of-way data from councils where it is openly licensed.
