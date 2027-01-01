# Best Foot

**[bestfoot.uk](https://bestfoot.uk)** · free, no account, no adverts

A walking and running app for Britain and Ireland. Say where you are and how
far or how long you want to go, and it suggests walks or runs from there:
circular ones, and one-way ones with the bus or train back. Each comes with
why it was chosen, directions, what is along the way, the weather and any
warnings in force, and the story of the places it passes.

It also shows footpaths and trails on a map and plans a route between points
you choose.

It is a web app that installs to a phone's home screen. Routes are worked out
in the browser, on open data; the site itself only serves files and passes on
a few requests (forecasts, warnings). There is nothing to buy and nothing to
sign up to.

<p>
  <img src="docs/screenshot-home.png" width="200" alt="Home screen: the map, with where to start from and how far to go">
  <img src="docs/screenshot-results.png" width="200" alt="Walks suggested from Keswick, drawn on the map, the first with its distance, time and climb">
  <img src="docs/screenshot-detail.png" width="200" alt="A walk's page: why this walk, and why this way round">
  <img src="docs/screenshot-weather.png" width="200" alt="The weather for the walk, hour by hour, with warnings of ice and fog">
</p>

(The Cloudflare project it is served from, and the address it was first put
up at, still carry its working name, Trails.)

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
- **Or a run.** A switch at the top turns the same search into one for runs,
  which want different things (see "Runs" below): a choice of trails, roads or
  either underfoot, pace in minutes to the kilometre or mile, 5K, 10K and
  half-marathon at a tap, laps, no objection to out-and-back, and steps,
  stiles and rough ground kept out of the way.
- **Start where walks start.** Search understands "Edale station" and "Malham
  car park" (the map lists them as plain "Edale" and "Malham"), and puts
  stations, car parks, villages and hills ahead of bus stops and shops of the
  same name. A UK postcode works too. If the start chosen is away from any
  road (a summit, the middle of a lake), the nearest car parks and stations
  are offered instead.
- **Why this walk?** Each suggestion says in a short paragraph what it is
  like, as someone who knew the ground might: what kind of outing it is ("A
  hilly walk over the top of Latrigg", "A flat towpath walk along the canal"),
  where the main climb comes, what country it goes through, by name where it
  has one ("A gentle walk over Epsom Downs"), and how much of it is on paths, what is worth seeing on the way, where the break comes, and how
  it stands among the other walks offered (the gentlest, the most time by
  water).
- **Why this way round, and which end to ride at.** A circular walk always
  says why it is suggested the way round it is: the steep ground climbed and
  not descended, the best kept for the second half, the road done early, or,
  where none of those tells the two ways apart, the climbing got over sooner while
  you are fresh. A one-way walk says whether to ride
  first or walk first: a bus that runs hourly or less, or whose last departure
  is close to when the walk would end, is better taken out at the start, so
  that the walk ends where it began with nothing to miss.
- **Anything in particular?** Ask for water, a summit, woodland, history or a
  historic pub and
  walks with more of it come first; where nothing from that start has it, the
  app says so. "Dog with me" leaves out stops that say no dogs and prefers
  ones that welcome them.
- **Setting off.** Now, tomorrow morning, the weekend or any time: the
  forecast, the daylight warning, what will be open and the bus and train
  times all follow it. It can be changed on each walk.
- **Weather.** The forecast for the hours the walk takes, in a sentence and
  hour by hour, with warnings for thunder, gales and gusts, snow, ice
  underfoot (going by the night before as well as the walk: a frost lingers
  on footbridges and in shade), cold, heavy rain or the mud and full streams
  it leaves behind, fog, heat and strong sun; no more than three at once, the
  gravest first. A walk that climbs high has a separate line for its top, and
  any warnings that apply only up there. Gust speeds and the chance of rain
  come from a second service (MET Norway gives them for the Nordic countries
  only): "Strong winds, 25 mph from the west, gusting 45 mph"; "Some showers
  likely (about 2 mm). A 70% chance in the likeliest hour." If that service
  cannot be reached, the forecast stands without them, and a windy day is
  given with what gusts usually add.
- **Official warnings.** A Met Office weather warning that covers the walk
  while it would be out is shown as issued, with when it runs and when it was
  issued. So is an Environment Agency flood alert or warning in force round
  the walk (England only), with the opening of the Agency's message. Each
  links to the latest from its source.
- **Tides.** A walk by the sea shows high and low water from before you set
  out to after you are back, with how high each is and whether it is a big
  (spring) tide. It is worked out on the phone, so it needs no connection,
  for the nearest of 73 tide gauges round Britain and Ireland, and says which
  and how far off. Where the walk crosses ground the sea covers, it says when
  you would reach it and how that stands with high water, and never that a
  crossing is safe.
- **The story of a walk.** Under "Why this walk?", what is known of the ground
  it covers: the fell it climbs, the common it crosses, the river or the old
  road it follows, each with what it is, the part of its past most worth
  telling (its history first, then its legends, what was written or painted
  there, and where its name comes from), what it is listed as (a Munro, a
  scheduled monument, a National Trail, "founded in the 1150s") and a
  photograph. It says which national park, national landscape or (in
  Scotland) national scenic area the walk is in, and tells that too.
- **The right to walk here.** Where the ground a walk covers was fought over,
  won, given or lost, it says so: the trespass on Kinder Scout, the fences
  pulled down by night on Berkhamsted Common, the Act that wrote the public's
  right to Epsom Downs into law, the crofters who raided a deer forest on
  Lewis, the gates a court ordered unlocked in the Trossachs, the villages
  emptied for the army and never handed back. Some 200 places, each with a
  source that is free to read.
- **On screen.** Where a walk passes somewhere a film or series was made, it
  says which and what the place played: the cove in the wizard film, the
  viaduct the school train crosses, the falls where Robin Hood fought Little
  John. Some two hundred places in Britain and Ireland, including those that
  charge to go in.
- **Hills on a list.** A summit on one of the lists people collect (Munros,
  Corbetts, Wainwrights, Grahams, Donalds, Hewitts, Nuttalls, Marilyns), or
  the highest point of a country or county, is called that in "Why this
  walk?" and in the list of places, with a line on what the list is ("a walk
  up Ben Lomond, a Munro"; "Leith Hill, the highest point in Surrey"). The
  map marks listed summits with a small triangle; tap one for its name,
  height and list, and choose which lists are marked in the map's layers.
  The app does not keep count of the ones you have done.
- **Along the way, in pictures.** A strip of photographs taken close to the
  line of the walk, in the order they are come to, each with what it shows,
  how far in it is and who took it. Tap one to see where on the map.
- **In their words.** Where a writer described the place a walk goes, the
  passage is quoted beside it: Pepys on Epsom Downs, Dorothy Wordsworth's
  daffodils by Ullswater, Ruskin at Friar's Crag, Borrow on Snowdon, Stevenson
  on Arthur's Seat, Hardy's Egdon Heath. Some 350 passages by 75 writers, from
  Langland's Malvern Hills to Edward Thomas's Adlestrop, all out of copyright, each with its
  author, work and year and a link to the whole text. They come with the app
  and need no connection.
- **Photographs.** A walk shows a photograph of the best-known place on it, and
  each place's write-up shows its own, where Wikipedia has one.
- **Scenery first.** Walks are drawn towards rivers, lakes, the coast, woodland
  and open country, and to things worth seeing — a castle or a waterfall most,
  but a standing stone, a village church, a holy well or a trig point too. They
  are steered away from industrial estates, car parks, quarries and busy
  roads: the busier the road the more it costs to walk along, and a motorway
  is given a wide berth, not just kept off. Each walk says how much of it is
  beside water, in woods, in open country or on high ground, and which river
  or lake it follows.
- **Walks that go somewhere.** A walk that would pass close to a famous
  summit, waterfall or castle goes to it; where there are two or three such
  things within reach, walks are built to take them in together; a lake of
  the right size gets a walk round it; and one of the walks on offer goes to
  the best-known place within reach, if a good walk does.
- **An easy one too.** Where the walks on offer are all hilly, one of the four
  is the gentlest decent walk of that length, and is marked as such.
- **Stop on the way.** Ask for a pub, a café or either, and walks are built to
  call at one partway round. Every walk shows its best place for a break.
- **Flatter or hillier.** Lean the suggestions towards gentle or hilly walks.
- **The better way round.** A circular walk is turned to go up the steep or
  rough side and down the easy one, to keep its best part for the second half,
  to get road walking done first and to reach the pub at a sensible point. It
  says why, and a Reverse button turns it round if you disagree.
- **Places that charge.** An abbey, a garden or a house that charges to go in
  is something a walk passes, not a way through: walks keep to the public
  paths outside, and the place is listed with "entry fee" so you can choose to
  go in. A trail that is itself what you pay for (a waterfall trail) is
  offered as a walk and marked "Entry fee".
- **Places along the way.** Summits, lakes, beaches, waterfalls, viewpoints,
  castles and ruins, churches, standing stones, lighthouses, caves, crags,
  villages, pubs, cafés, restaurants, village shops, drinking water, picnic
  sites, toilets and car parks, each with how far into the walk it comes. Tap
  one to see it on the map.
- **What each place is.** Landmarks say what they are and what the map knows
  of them (a waterfall's height, a building's age and listing, who looks after
  it), and "About" opens the start of the Wikipedia article where there is
  one: the one the map links to, or one of the same name close by. Places to
  eat and drink show whether they should be open when you get there (where the
  map records opening hours, with the whole week's hours a tap away), what they serve (cuisine, real ale, vegetarian
  and vegan options), whether dogs are welcome, and links to their website and
  phone. Pubs and cafés near the end of the walk are listed too. When it
  suggests a pub to stop at, one the map says keeps real ale or real cider, or
  brews its own beer, is preferred a little.
- **Historic pubs.** The 1,300 pubs on CAMRA's list of historic pub interiors
  are marked with their stars (one to three, for the room and not the beer)
  on the walk's page, its card and the map, each linked to CAMRA's own entry.
  Many more are known to be listed buildings, with the grade (in England,
  some 7,400 of the 33,000 pubs on the map), and a pub's age is given where
  it is recorded; CAMRA's National Pubs of the Year are marked too. A pub
  with a past counts as a sight when walks are chosen and scored, and is
  preferred as the place to stop. In order: three stars, two stars, a Grade I
  building, one star, Grade II*, built before 1700, Grade II, built before
  1850. (The stars are for the pub as a pub, the listing for the building;
  but only some sixty pubs are Grade I.) Ask for a **historic pub** and walks are built round
  one, it becomes the stop if it is open, and "Why this walk?" says what it
  is. (The Good Beer Guide is for CAMRA's members and the book's buyers, so
  it is not used.)
- **Daylight.** Warns if you would finish after sunset.
- **Open access land.** In England, land you may walk anywhere on can be shown
  on the map (off to begin with, under the layers button). In Scotland paths
  and tracks are taken as open to walkers, as the law there has it.
- **Ride back.** One-way walks end at a stop with a service back to the start.
  The app reads that day's timetable and shows which service, where to board,
  how often it runs ("every 30–60 min"), the next departures after you expect
  to finish, and the last one. You can flip any one-way walk to "ride first",
  taking the bus out and walking home. Where there is a choice the better
  ride comes first: the quickest door to door, counting the walk to it, the
  wait a thin timetable means and any change, and a train or tram sooner than
  a bus, though its station is a few minutes further. Between two good walks
  the one that ends at a station is preferred to the one that ends at a bus
  stop.
  The ride need not stop at the very start: one that sets you down within 25
  minutes' walk of it counts, and the walk says how far that is.
  Searched for late at night, when nothing runs back, one-way walks are still
  offered, by the next morning's buses and trains, and say so.
- **Plan a route.** Tap points on the map and the app joins them along paths,
  preferring footpaths and quiet ways to roads. Or open a GPX file made
  elsewhere, and it is laid on the paths the app knows.
- **Follow a walk.** Shows your position, distance left and time left, and the
  next turn ("In 60 m: turn left onto the bridleway"), and keeps the screen
  awake. Turns can be spoken aloud, and leaving the route gets a buzz and a
  spoken warning; so does coming up to ground the tide covers or to a firing
  range, which the bar also shows for as long as it applies. Pocket mode
  darkens the screen and ignores touches until it is held.
- **Written directions.** Every walk has its turns as a list, for anyone who
  would sooner read than be told. Each turn says what kind of junction it is
  made at (a fork, a T-junction, where paths cross), any road crossed in
  making it, what is left and what is joined, and the compass heading
  afterwards: "At the T-junction, turn left onto Mill Lane, heading
  north-east". Between the turns come the things that show it is still the
  right way: stiles and kissing gates, footbridges and fords, roads crossed,
  where a path runs out onto a lane, and the places passed, each with what
  it is and which side of the way it is on ("The Swan (pub) on your left",
  "Public toilets, about 60 m to your right"). A street of cafés is one line,
  and a lake miles long is left to the map.
- **Print a walk.** A sheet for the pocket: the map with the route on it, the
  ups and downs, the ride back with its times, the directions in full, places
  on the way, and what to do if things go wrong. The page is shown first, with
  one large button to print it (or to save it as a PDF where the phone has no
  printer).
- **A record of walks done.** What is walked is recorded: distance, time and
  the track. At the end a walk can be given stars and a note and kept in a
  list. This is a record for the walker: it does not change what is suggested.
- **Share a walk.** As a link that opens the same walk in the app on someone
  else's phone.
- **Save walks for later, and for no signal.** Saving a walk keeps it on the
  device along with the map around it and what there is to read about its
  places, so it can be opened and followed with no reception. A walk you were
  following is picked up again if the app is closed part-way.
- **Export GPX** for use in other apps or on a GPS: the walk as planned, or
  the track as it was actually walked.
- **Turn prompts on a watch.** The GPX carries every turn as a waypoint, in
  order, along with the places passed. The same route can be had as a TCX
  course, with each turn as a course point tied to the line: that is the form
  Garmin, Coros and Wahoo take turn prompts from, and it does not need a phone
  screen left on.
- **Stiles, gates and steps.** Each walk says how many stiles and kissing
  gates it crosses and how much of it is steps, as far as the map records
  them. With "Dog with me" on, routes with fewer stiles are preferred.
- **Lit streets.** For going out after dark: keeps to streets and paths the
  map records as lit, and where it says nothing (which is most places) to
  streets among houses over paths across fields.
- **Warnings the line on the map does not give.** A route that crosses sand
  or mud the tide covers, or a causeway mapped as tidal, says so and how far,
  with a link to tide times; the app never suggests one itself, and a route
  you plan goes that way only if there is no other. A route across a military
  firing range says to check the firing times. One that goes above 600 m
  between November and April says what winter on high ground asks for.
- **Told once, and always to hand.** Before first use the app says plainly
  what its routes are (worked out by computer, checked by nobody) and what to
  carry and check. That notice, a privacy note (what stays on the device, and
  which outside services see what) and the terms and credits are at the foot
  of the search panel. The privacy page has a button that deletes everything
  the app has kept on the device.
- **Put the map right.** Each route's page has a link that opens a note on
  OpenStreetMap over the route, for saying that a path is wrong or missing.
  Mended there, it is mended here when the paths are next rebuilt.

Time estimates use your chosen pace plus Naismith's rule (an extra minute for
every 10 m of climb), so a time target gives shorter routes in the hills. The
grade (easy, moderate, challenging, strenuous) never goes by length. It is the
higher of two things: how steeply the walk climbs overall (under 15 m of climb
a kilometre is easy, under 40 moderate, under 55 challenging, more is
strenuous), and its hardest stretch, the most height gained in any 4 km
(100 m is moderate, 300 m challenging, 450 m strenuous). So a walk with a
Lakeland fell in it is strenuous however much level walking surrounds it, and
a long day over rolling country is not. Rough, scrambly ground takes a walk up
one.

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
builds the ready-made path tiles (below), opens what it has built in a browser
and asks it for a walk (`scripts/smoke.cjs`: a build that cannot find one from
Keswick does not go out), and deploys. It runs on every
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

Run from the top of the repository, that also deploys the one thing in the app
that is not a file: `functions/api/weather.ts`, a Pages Function that fetches
each square kilometre's forecast from MET Norway once and hands it to everyone
who asks until it goes stale (try it with `npx wrangler pages dev dist`). Where
the app is served without it, the app asks MET Norway itself.
`functions/api/gusts.ts` does the same for gust speeds and the chance of rain
from Open-Meteo, and `functions/api/floods.ts` for the Environment Agency's
flood warnings. `functions/api/hours.ts` reads a place's own web page for its opening hours
where the map has none (see below). `functions/api/warnings.ts` fetches the whole of MeteoAlarm's
feed of Met Office warnings, keeps it four minutes, and picks out those whose
outlines take in the place asked about.

Three small files go up with the app and matter only on Cloudflare Pages.
`public/_headers` says what browsers are told about every file: the page may
run only its own scripts (and Cloudflare's visit counter), may not be framed by
another site, and is only fetched over HTTPS. `functions/_middleware.ts` sends
anyone arriving at the www address, or at the address the app was first put up
under, on to bestfoot.uk. `public/_routes.json` keeps that function (and the
forecast one) to the page itself and `/api/`, so that the thousands of path
files are served as plain files and not counted as function calls.

Visits are counted by Cloudflare Web Analytics, switched on for the domain in
Cloudflare and added to the page there, not in this code. It uses no cookies,
and the privacy page says what it sees.

The site's address (https://bestfoot.uk) is built into the page for link
previews: set `SITE_URL` when building for another
(`SITE_URL=https://example.org npm run build`). The address people can write
to, shown on the privacy and terms pages, is `CONTACT` in
`src/ui/components/Notices.tsx`.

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

### Runs

The same paths cost a runner and a walker differently, so the path network is
priced afresh for a run (`Going` in `src/engine/profile.ts`).

- **Underfoot.** Every way is sealed, firm, soft or rough, from its `surface`
  and `tracktype` where the map gives them, and otherwise from what kind of
  way it is (an undescribed path is taken to be earth; anything else,
  tarmac). "Roads" prefers sealed and firm ground and stops minding a quiet
  street or a pavement; "Trails" is the walker's taste, with made-up paths
  marked down a little; "Either" sits between.
- **What breaks a run.** A flight of steps costs four times its length, a
  stile sixty metres and a kissing gate twenty, and mud, sand, rock, fords and
  scrambly ground far more than they cost a walker. A main road with no
  pavement is as bad at any speed.
- **Shape.** Out and back along the same path is a poor walk and a perfectly
  good run, so it is not marked down; and the best short circuit from the
  start is offered two or three times round as laps, beside the single
  rounds, to be chosen or not on the same score.
- **Time.** A runner does not lose a minute to every 10 m of climb. Each metre
  climbed counts as eight along the flat (which is what Naismith's rule comes
  to at walking pace, and holds for fell runners' times), so the pace chosen
  is slowed in proportion. Times are given to the minute.
- **Grades** read flat, undulating, hilly and mountainous, on a runner's
  scale: 8, 20 and 40 m of climb a kilometre, or 50, 150 and 400 m in the
  hardest 4 km.
- **On the way.** No pub is planned into the middle of a run. A tap on the
  route and a café at the finish are shown instead.
- **While running**, turns are called from 170 m and again at 50 m (90 m and
  25 m at a walk), and each kilometre or mile is called with the time so far
  and the time for the last one.

Left to itself the app asks public Overpass servers to work out the paths of
each area it is shown. Those servers are shared and often full, which is where
nearly all of a slow first search goes. The fix is to do that work once for
the whole country:

```
scripts/build-tiles.sh <output dir>
```

downloads OpenStreetMap extracts for the UK and Ireland (plus the Isle of Man),
keeps what the app uses, works out the scenery along every path, notes the
stiles and kissing gates on each, and cuts it
into one small file per map tile with a `manifest.json` listing them: about
11,000 files, in around twenty minutes. It needs `osmium-tool`. The tiles hold
what a live query would have returned, because both go through the same code,
but packed small (`packTile` in `src/engine/osm.ts`): positions are written to
the nearest metre as steps from one point to the next, and a point keeps its
OpenStreetMap id only if it can join one path to another. That makes a tile
about two-fifths the size it would be written out in full.

The app looks for the set in a `tiles` folder beside itself (or at
`VITE_TILES_URL`, set at build time). If it finds one, each tile is a single
quick download and tiles of open sea are known to be empty without asking. If
not, or if a tile cannot be fetched, it falls back to the public servers.

Try the engine without the UI:

```
npx tsx scripts/try-suggest.ts 54.6013 -3.1347 10            # 10 km from Keswick
npx tsx scripts/try-suggest.ts 53.3649 -1.8160 180min linear # 3 hours from Edale, one-way only
STOP=pub HILLS=gentle npx tsx scripts/try-suggest.ts 54.6006 -3.1347 10   # with a pub stop, flatter
MODE=run SURFACE=road npx tsx scripts/try-suggest.ts 53.8008 -1.5491 10   # a 10K on tarmac from Leeds
```

## How it works

```
src/engine/    route finding and data handling; no browser APIs, runs in Node too
  osm.ts         fetches paths, trails and points of interest (ready-made tiles, or
                 public map servers); caches by map tile
  profile.ts     which ways are walkable and how pleasant (footpath … main road)
  scenic.ts      which stretches of path are beside water, in woods, in open country
                 — or somewhere grim
  graph.ts       the path network as a graph; snapping points to it
  route.ts       shortest-path search, statistics for a walk
  suggest.ts     generating and ranking circular and one-way walks
  direction.ts   which way round to walk a circuit
  turns.ts       the junctions where a walk turns and what it meets on the way, for directions
  trace.ts       laying a bare line (a shared link, a GPX file) back on the paths
  elevation.ts   height profiles, ascent, time estimates, difficulty grade
  hours.ts       reads opening hours as recorded on OpenStreetMap
  sun.ts         sunrise and sunset
  transit.ts     stops reachable by public transport, timetables, frequencies
  planner.ts     ties the above together; naming walks
src/worker/    runs the engine in a Web Worker so the map stays smooth
src/ui/        the interface (Preact) and the map (MapLibre GL); about.ts describes
               places, offline.ts keeps maps for saved walks
public/sw.js   service worker: the app and saved walks' maps without a connection
test/          engine tests and a recorded extract around Keswick
scripts/       building path tiles; helpers for trying the engine and refreshing the fixture
```

**Circular walks** are built by picking turning points in each compass
direction at a suitable distance, joining start → A → B → start along the most
pleasant paths while penalising re-use of ground already walked, then trimming
dead-end spurs. Three more kinds are added to those: loops through the best
two or three things to see within reach, a circuit of any lake of a suitable
size, and, for any walk that passes within a few hundred metres of somewhere
famous without visiting it, the same walk with the detour (which replaces the
original when it adds less than a tenth to the length). Candidates are scored
on how close they are to the target, how much is off-road, how little is
repeated, how round the shape is, how much follows waymarked trails, how much
is scenic, what there is to see, and the single best thing they go to; the
final list favours walks that differ from each other. Two places in it can
then change hands. If none of the walks goes to the best-known place that any
candidate reaches, the best walk that does takes the place of the one most
like it (or of the last), provided it scores nearly as well. And if all of
the list is hilly (the typical walk climbs 35 m or more a kilometre) with no
easy walk in it, the last place goes to the best easy one (25 m a kilometre or
less) or, failing that, the best with about half the climb of the others.

**Turns** are found when a walk is put together (`turns.ts`), from the path
network and not from the line alone: a bend in a path is nothing to announce,
a junction where the walk does not carry straight on is. Each junction on
the walk is looked at with the other ways leaving it. Turning through 30° or
more is a turn ("bear" up to 55°, "turn" up to 120°, "sharp" beyond); less
than that is only worth saying where another way also leads nearly straight
on, when it is "keep left" or "keep right". Each is stored so it can be read
in either direction, since a circuit can be reversed afterwards. While a walk
is followed, a turn is announced once from about 90 m and again on reaching
it; two within 45 m are given as one instruction. Leaving the route means two
fixes in a row more than 40 m from it (and further than the fix's own
uncertainty), which is said again every minute and a half until the walker
is back.

**A walk from a link or a file** arrives as a bare line. It is put back on
the paths by dropping a point every 180 m along it (and at the far end of
any there-and-back), then routing from each to the next (`trace.ts`). A point
that can only be reached by going more than twice as far as the line does
has landed on the wrong side of something, and is passed over. Walks sent
through a link and back come out within about 1% of their length. A link is
the line thinned to within 6 m and packed six bits to a character, a few
hundred characters for most walks, carried after the "#" of the address
where it is never sent to a server.

**Which way round** is settled once the heights along each circuit are
known (`direction.ts`). Four things are weighed, each worth a few hundredths
of a walk's score so that they can be traded against each other: metres
climbed on slopes of 15% or more against metres descended on them; rough,
scrambly ground (as the map grades it) gone up against come down, which
counts most; whether the place the walk is for falls before or after half
way; and whether the road walking comes early or late. Where the stop for a
drink would fall is a fifth, which decides the matter if a stop was asked
for. If the balance is against the walk as built it is turned round; if
there is nothing in it, it is left alone and no reason is given. The Reverse
button works on the finished walk and needs no connection.

**A lake's shore** has to be found before it can be walked round, because the
map data keeps only the box a lake fits in. Looking out from the middle of
that box in eight directions, the nearest path that runs beside water is
taken to be the shore path; the circuit joins those points, with paths away
from the water counted as twice their length so that it keeps to the shore.
Two lakes close together (Grasmere and Rydal Water) are also tried as one.

**Scenery** is worked out once per area, when its map data is read. Every
point of every path is checked against the map's rivers, canals, named
streams, lakes and their beaches, coastline, woods, heath, moor, fell, rough
grassland, bare rock, parks and nature reserves, and against industrial land, car parks and
main roads, and gets a flag for each it is beside or inside. Traffic counts by how far it carries: within 25–50 m of a main road,
100 m of a trunk dual carriageway and 300 m of a motorway, with a second,
heavier mark close in (40 m of the dual carriageway, 120 m of the motorway). The
shapes are then discarded and only the flags are stored (one character a
point). Routing treats a scenic metre as up to a third shorter
than it is, a grim one as 60% longer and one right beside a motorway as
three times as long, so routes bend towards one and away from the other
without going wildly out of their way. That is on top of the cost of the way
itself: a metre along an A-road with no pavement counts as five and a half of
footpath, a B-road nearly four, a country lane under two. A pavement takes
off less the busier the road, and one is assumed in towns and villages and
under a 30 mph limit, where the map rarely records them. These numbers are
how far round a walker would go to avoid the road; making them much larger
was tried, and sent walks five kilometres round to avoid one of quiet B-road.

**Paths for paying visitors** count as six times their length in ordinary
routing: enough that a walk goes round the outside of an abbey's grounds, but
a route can still reach somewhere with no other way in. Suggested walks that
still end up on them for more than a few metres are dropped. Where there is
a good deal of such path within reach (a fifth of the walk's length, with at
least 800 m of it in one piece), walks are planned a second time as if it
were public, and those with three-tenths or more of their
length on it are offered as paid trails. A sight inside paying grounds is
reached by the nearest public path to it.

**High ground** stands in for a view, which the map does not record and
mostly does not hint at (little of the Peak District or the Brecon Beacons is
drawn as moorland). Once candidate walks exist, the heights along each are
compared with the lowest ground within a mile: 40 m above it starts to count
and 150 m counts in full, so a ridge, an edge or a cliff top scores and the
middle of a plateau does not. It counts as open country does, on paths and
tracks only, and not under trees.

**Places of interest** are weighted from about 1 (castle, waterfall, viewpoint, summit) down to 0.15
(a memorial), more if there is an encyclopedia article about them; the better
ones are tried as turning points, and what a walk passes counts towards its
score with diminishing returns. The best single thing on a walk counts again
on its own, unless it is where the walk starts: a walk is remembered for its
summit, not for the six memorials it also passed. For that purpose a summit
counts for more the further it is from any higher one (up to 5 km), which
tells the top of a mountain from the shoulders on the way up; and a named
spot with an article of its own and no houses (Malham Cove) counts as a
landmark.

**Ground with a story** counts too. The places the app has something to tell
about (a right to walk fought for, a film shot there, a line of Pepys or
Dorothy Wordsworth) are kept as a short list of points, each with a reach, in
`src/engine/storied.json`, made from the notes and quotations by
`scripts/build-storied.ts`. A walk that comes within six-tenths of a place's
reach scores for it, less for each place more, and the nearer ones are tried
as turning points. It is worth about as much as the best single sight, so it
tips the choice between walks that are otherwise alike; it does not send a
walk down a main road to reach a famous common.

**Hill lists** (Munros, Corbetts, Wainwrights; Grahams, Donalds, Hewitts and
Nuttalls; Marilyns) come from The Database of British and Irish Hills, which
is free to reuse under CC BY 4.0. Its download is not fetched by the build:
to take a newer version, get the CSV from hills-database.co.uk and run
`npx tsx scripts/build-hills.ts <file>` to write `src/engine/hills.json`.
A summit is called by the best-known list it is on, with a line saying what
that list is, so no list is treated as special. A listed summit counts for
more as somewhere to go (most for the lists people set out to finish, least
for a Marilyn). The map marks them. The lists are fetched as one file of
their own, which the page and the engine's worker share, and each hill goes
to one place on the map: the summit of its name, or else the nearest.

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
| Postcodes | [postcodes.io](https://postcodes.io) | Free and open source; serves the ONS Postcode Directory and Ordnance Survey Code-Point Open (Open Government Licence; Northern Ireland postcodes under their own, non-commercial, terms). Only text that looks like a postcode is sent. Great Britain and Northern Ireland only: Eircodes are not open data, and Isle of Man postcodes have no published positions. |
| Outdoor base map | [OpenFreeMap](https://openfreemap.org) | © OpenMapTiles, OpenStreetMap contributors. |
| About places | [Wikipedia](https://en.wikipedia.org) and [Wikidata](https://www.wikidata.org) | Article openings are CC BY-SA and shown with a link to the article. Fetched from the browser when "About" is opened or a walk is saved. |
| The story of a walk | [Wikipedia](https://en.wikipedia.org) | The article's opening and one section of its history, CC BY-SA, shortened and shown with a link to the article; what it is listed as is read from the article's categories. Fetched from the browser, a piece at a time, when a walk is opened or saved, and kept on the device. |
| Photographs along the way | [Wikimedia Commons](https://commons.wikimedia.org), much of it from [Geograph](https://www.geograph.org.uk) | Found by asking Commons what was photographed within 350 m of four to eight points along the route, from the browser, when the strip is scrolled near; one picture is chosen at each point from its title, size, shape and licence (see `src/ui/pictures.ts`). Each is under its own free licence, credited and linked under the picture. Kept on the device per walk. |
| On screen, and the right to walk here | [Wikipedia](https://en.wikipedia.org), and for some of the access notes other pages that are free to read: Acts and Hansard, councils, charities such as the Open Spaces Society and ScotWays, local history societies, and Shaw Lefevre's *English Commons and Forests* (1894, on the Internet Archive) | About 350 short notes (212 on screen, 141 on access) written for the app from the page each links to, and each then checked against its source by a second reading, shipped in `src/ui/lore.json` as kind, place, position, reach, heading, note and source. No source is one that must be paid for. |
| National parks, national landscapes and national scenic areas | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL; the High Weald © Natural England and the scenic areas © Scottish Government, both [OGL v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/), containing Ordnance Survey data © Crown copyright and database right | The outlines of 21 national parks, 46 national landscapes (areas of outstanding natural beauty) and Scotland's 40 national scenic areas, simplified to about 300 m, in `src/ui/areas.json`. |
| Hill lists (Munros, Corbetts, Wainwrights, Grahams, Donalds, Hewitts, Nuttalls, Marilyns) | [The Database of British and Irish Hills](https://www.hills-database.co.uk/) v18.6 | CC BY 4.0. Each summit's number, name, place and height, in `src/engine/hills.json`, written by `scripts/build-hills.ts` from the database's CSV download. |
| Country and county tops | [Wikipedia](https://en.wikipedia.org)'s lists | Names and places only, in `src/engine/hills.ts`. |
| What writers said | [Project Gutenberg](https://www.gutenberg.org) and the [Internet Archive](https://archive.org) | Passages by authors who died before 1956, so out of copyright in the UK and Ireland; chosen by hand, each checked word for word against the text it is from (spelling left as printed), and shipped with the app in `src/ui/voices.json` as place, position, reach, author, work, year, words and source. |
| Photographs of places | [Wikimedia Commons](https://commons.wikimedia.org), by way of Wikipedia | Each under its own free licence; credited and linked beside the photograph. |
| Weather | [MET Norway](https://api.met.no) Locationforecast | CC BY 4.0. Asked for through the site's own function (or by the browser if that fails), with coordinates rounded to about a kilometre. |
| Weather warnings | Met Office, through [MeteoAlarm](https://www.meteoalarm.org)'s feed for the United Kingdom | Terms equivalent to CC BY 4.0, with conditions: shown unaltered, with the time of issue, the source named, a link, a stated disclaimer, and never more than ten minutes behind. Fetched by the site's function only. |
| Flood warnings | [Environment Agency](https://environment.data.gov.uk/flood-monitoring/doc/reference) real-time flood-monitoring API | Open Government Licence v3.0, no key. England only. |
| Historic pub interiors | [CAMRA's Pub Heritage Group](https://camra.org.uk/heritage-pubs): the public list of its National Inventory | © Campaign for Real Ale; no licence is stated. Only each pub's stars, name, CAMRA's number for it and its postcode's position are kept (`src/engine/heritage.json`, built by `scripts/build-heritage.mjs`), credited and linked back; no descriptions. Postcode positions: ONS directory through [postcodes.io](https://postcodes.io), Open Government Licence. |
| Listed pubs and their age | [Wikidata](https://www.wikidata.org): the heritage designation and inception of things with CAMRA's pub number, or recorded as a pub or inn | CC0. Joined to the map by the `wikidata` tag that about a quarter of its pubs carry (`src/engine/listed-pubs.json`, built by `scripts/build-listed-pubs.mjs`). In seven sample areas this took pubs known to be listed from 25 to 158 of 1,259. |
| Listed pubs in England | [Historic England](https://historicengland.org.uk/listing/the-list/)'s National Heritage List, as open data from [planning.data.gov.uk](https://www.planning.data.gov.uk/dataset/listed-building) | © Historic England, Open Government Licence v3.0. Every pub on the map in England is set against the list by `scripts/build-listed-pubs-england.ts`: a listing of the pub's name within 80 m, or one that calls itself a pub within 25 m (for pubs since renamed). That found 2,374 listed pubs the map and Wikidata did not give, kept by their numbers on the map in `src/engine/listed-pubs.json`. |
| Pubs of the Year | Wikipedia's list of the winners of CAMRA's [National Pub of the Year](https://en.wikipedia.org/wiki/National_Pub_of_the_Year) | CC BY-SA 4.0. Thirty pubs, placed by the coordinates of their articles or by postcode (`src/engine/pub-winners.json`). |
| Tide times | Tidal constants from [TICON-4](https://doi.org/10.17882/109129) (Hart-Davis, Dettmering and Seitz, 2025), through the [Neaps tide database](https://github.com/openwatersio/tide-database); sums by Neaps' [tide predictor](https://github.com/openwatersio/neaps) | Constants CC BY 4.0; predictor MIT. Kept in the repository (`src/ui/tides.json`, built by `scripts/build-tides.mjs`); nothing is asked of anyone when a walk is opened. |
| Gust speeds and the chance of rain | [Open-Meteo](https://open-meteo.com/) forecast | CC BY 4.0; free for non-commercial use, under 10,000 requests a day. Asked for the same way. |
| Open access land (England) | [Natural England](https://naturalengland-defra.opendata.arcgis.com) CRoW Act 2000 access layer | © Natural England. Contains Ordnance Survey data © Crown copyright. Open Government Licence. |
| Topographic base map | [OpenTopoMap](https://opentopomap.org) | CC-BY-SA. |
| Standard base map | OpenStreetMap tile servers | Subject to the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/); not suitable for heavy use. |
| Trail overlay when zoomed out | [Waymarked Trails](https://hiking.waymarkedtrails.org) | CC-BY-SA. |
| Heights | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS | Mapzen/Tilezen; includes Ordnance Survey and Environment Agency data for the UK. |

Attribution for whichever layers are showing is displayed on the map: open
for the first five seconds, then folded behind its "i" (OpenStreetMap's
guidelines ask that the credit can be read without having to ask for it). The
full list, in each source's own required words, is under "Terms and credits"
in the app.

The ready-made tiles are a database derived from OpenStreetMap, so they are
offered under the same Open Database Licence: `tiles/manifest.json` and
`tiles/LICENCE.txt` say so, and anyone may download them.

What these terms ask of whoever publishes the app, beyond what the code does:

- **Transitous and Waymarked Trails are for open-source, non-commercial
  projects.** Publish the source under an open licence, carry no adverts or
  affiliate links, and put a contact address on the site. Transitous asks to
  be told (on its Matrix channel) before use passes roughly 720 journey
  requests a day.
- **MET Norway** wants low-volume sites only to call it straight from the
  browser; with real traffic it asks for a caching proxy. The app has one
  (`functions/api/weather.ts`), which keeps each forecast until the service
  says it is stale and names the site in its User-Agent, as the terms ask. The
  terms themselves are to be read and accepted by a person.
- **Open-Meteo** is free to sites that charge nothing and show no
  advertising, up to 10,000 requests a day, and counts them by the address
  they come from. A Pages Function shares its addresses with many other
  sites, so `functions/api/gusts.ts` will sometimes be told the allowance is
  spent; the walker's browser then asks for itself, and if that fails too the
  forecast is shown without gusts. If the site ever carried advertising or
  charged, this would need Open-Meteo's paid plan or another source.
- **Transitous** is asked as little as can be: stops and timetables once
  fetched are kept on the device for six hours (`src/engine/remember.ts`), so
  a search repeated, or a saved route reopened, asks nothing.
- **The public Overpass servers** are a last resort only (when the app's own
  tiles cannot be had), and the main one, overpass-api.de, is not used at all:
  its keepers ask that public apps do not lean on it.
- **None of them promises to be there.** Each failure is reported in the app
  and the rest carries on.

## Licence

The app's own code is under the [MIT licence](LICENSE). That covers the code
only. The path tiles the build makes, and the recorded extract the tests use,
are OpenStreetMap data under the Open Database Licence; the other sources
above keep their own terms. The libraries the app is built with (MapLibre GL
JS, Preact) carry their own open licences.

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
  how much and warns they may be private. In Scotland paths and tracks are
  taken as open to walkers, which leaves out the exceptions (gardens, land
  around houses, fields of crops). Always follow signs on the ground.
- **Access land is England's only, and only drawn.** Wales publishes its own
  map, which is not read. Walks are still routed along mapped paths: the app
  does not send you across open country where no path is recorded.
- **Stiles and gates are only as complete as the map**, and cattle are not on
  it at all.
- **Tides and ranges are only as complete as the map too.** A path over sands
  that nobody has mapped as tidal, or below the high-water mark with no flats
  drawn, gets no warning; nor does the app know the day's firing times, only
  where to look them up.
- **Historic pubs are found by name.** The list gives a postcode, not a
  position, so a listed pub is taken to be the pub of the same name nearest
  that postcode. In a trial of seven areas 104 of 107 were found; one the
  map has under another name, or not at all, goes unmarked.
- **Tide times are the gauge's, not the beach's.** They are worked out from
  each gauge's tidal constants, and agree with official tables at the gauge
  to a few minutes (checked against the Marine Institute's for Dublin). But
  the nearest gauge may be up to 50 km off, where the tide can turn an hour
  earlier or later, and further still up an estuary; weather moves it too.
  Coast with no gauge within 50 km (much of west Wales and the west
  Highlands) gets none. The constants kept are those under CC BY 4.0; a
  further 21 gauges are licensed for non-commercial use only and are left
  out. Cliff edges, rivers in spate, snow and
  ice are not known about.
- **Official warnings are not complete.** Weather warnings are the Met
  Office's, so they cover Northern Ireland but not the Republic (Met Éireann's
  come as lists of counties, which the app does not read). Flood warnings are
  England's only: Wales's need a key, Scotland's feed states no terms of
  reuse, and Northern Ireland and the Republic publish none. They are shown
  only when they could be fetched, so a walk with no warning showing has not
  been declared safe. The flood feed matches by area, perhaps by its bounding
  box, so an alert may show for a walk just outside it.
- **The forecast is a forecast**, for the start of the walk (and the highest
  point of a high one), from MET Norway, with gust speeds and the chance of
  rain from Open-Meteo. The two come from different weather models, so now
  and then they sit oddly together: gusts barely above the steady wind, or a
  fair chance of rain on an hour forecast dry. Beyond about two and a half
  days the forecast is in six-hour steps. It needs a connection.
- **The story is only as good as the article.** It is told of things the map
  links to Wikipedia, or that have an article of the same name close by; a
  loved place with no article has no story, and a thin article gives a thin
  one. Which section is "the history" is judged from its heading. Articles are
  English-language ones first.
- **The photographs along the way are picked unseen.** They are chosen from
  their titles, sizes and licences, not by anyone looking at them, so a dull
  one gets through now and then, and a fine one called "IMG 2041" is passed
  over. They were taken within 350 m of the route, which is not always on it,
  and in whatever season the photographer was there. A walk where fewer than
  two are found shows none. They need a connection the first time.
- **The screen and access notes are a collection too.** They cover the places
  most people would think of and plenty they would not, but nothing like all.
  A note is shown when a walk comes close to the point set for its place, so
  a big place (a moor, a glen) can be walked through without its note showing.
  A few say how things stand now (a path shut, a charge at a gate) and were
  true when checked at the start of 2027.
- **Protected landscapes are drawn roughly.** Outlines are simplified to about
  300 m, so a walk along the very edge of a park can be put on the wrong side
  of it. Where a walk is in a national park and another landscape at once,
  the park is named.
- **A listed summit is known by where it stands.** A top the map marks within
  150 m of the database's summit, or of the same name within 500 m, is taken
  to be it; one the map does not mark at all is added from the database. The Irish
  lists (Arderins, Vandeleur-Lynams) are not carried.
- **The quotations are a collection, not a survey.** They are thickest where
  the famous books are (the Lakes, the southern downs, Wessex, the Highlands,
  Snowdonia), and thinner in East Anglia and the Midlands, which have some
  sixty between them. A passage is shown when
  a walk passes within the reach set for its place, which was judged by hand.
  Writers who died in 1956 or later are left out, however well known their
  words on a place: nothing is quoted that is still in copyright.
- **Photographs are Wikipedia's choice** for the place's article, and only
  places with an article have one. The credit is left as plain "Wikimedia
  Commons" when the photographer's name cannot be fetched.
- **Famous is a guess.** The app takes a place to be well known if
  OpenStreetMap links it to a Wikipedia article, and a summit to be better
  known the further it stands from higher ground. That finds Helvellyn and
  Durdle Door; it will miss a celebrated place that nobody has linked, and it
  rates an obscure hill with an article above a loved one without.
- **Entry fees.** Paths for paying visitors are recognised only where the map
  marks them so (access or foot "customers"); prices and opening times are not
  known to the app. A walk counts as a paid trail when three-tenths or more of
  it is on such paths, which is a rule of thumb.
- **Hours from a place's own website** fill some of the gaps. Where the map
  has a web address for a pub or café but no hours, the site's function reads
  that one page and takes the hours if the page states them in the form
  search engines read (schema.org). About one site in eight does. The page is
  asked for once a week at most, under the function's own name, and not at
  all if the site's robots.txt asks robots to keep out; listings sites such
  as WhatPub are never read. Such hours are shown as "its website says".
- **Opening hours are patchy.** They come from OpenStreetMap, where only some
  places have them recorded: about one pub in seven and three cafés in ten,
  in a count of some 6,000 across Britain and Ireland at the start of 2027.
  Where they are missing, "add them" opens the place on OpenStreetMap, where
  anyone who knows them can put them in for everyone. Where they are missing the app says so and assumes the place may be
  open; where they are written in a form it cannot read, it shows them as
  written. Bank holidays are not allowed for. Check before relying on a stop.
  Where a pub or café has no hours or nothing about what it serves, a link
  looks it up on Google Maps. Google's own details are not shown in the app:
  its terms do not allow them beside a map that is not Google's, and the
  lookups are charged for.
- **Timetables** are scheduled times, not live running, and come from open
  feeds that can lag behind operators' changes. On very busy city routes the
  app may not read the whole evening, in which case it leaves out the "last
  departure" rather than guess. Check before relying on the last bus.
- **Scenery is what the map says it is.** A wood is a wood whether bluebell or
  spruce plantation, views are only guessed at through mapped viewpoints and
  summits, and an unmapped eyesore is invisible. Streams count only if they have a name
  and the path runs right beside them. Minor landmarks depend on someone
  having mapped and named them.
- **Place descriptions are only as good as their sources.** Many small
  landmarks have nothing recorded beyond a name and a type. An article found
  by name near the place, rather than linked from the map, could occasionally
  be about something else of the same name. What pubs and cafés serve is
  recorded for a minority of them.
- **Offline covers saved walks, not searching.** A saved walk keeps the
  default (outdoor) map for about a kilometre either side of the route; hill
  shading, the trail overlay and the other two base maps need a connection, as
  do finding new walks and timetables. The download is a few megabytes a walk.
  Browsers can clear stored data if the device runs short of space.
- **Guidance needs the app open.** A web app is given no positions and cannot
  speak once the phone is locked or another app is in front, so the screen is
  kept on while a walk is followed (pocket mode is for that). This uses more
  battery than a locked phone would. Speech and vibration depend on the
  browser: iPhones do not vibrate for web apps.
- **Turns are only as good as the map.** A turn is announced where the map
  has a junction and the walk does not go straight on. A path missing from the
  map is a junction missing from the directions, and "the path" is all that
  can be said of a way with no name or status recorded. Stiles, gates and
  footbridges are mentioned only where the map has them, so a stile that is
  not in the directions may still be on the ground. Compass headings are of
  the first few strides after a junction.
- **A shared or imported walk follows mapped paths.** Only the line travels in
  a link or a GPX file; it is laid back on the paths the app knows, so a
  stretch across unmapped ground is replaced by the nearest way round or, if
  there is none, the walk cannot be opened.
- **Walks done are kept on the device.** The record lives in the browser's
  storage for the address the app is used at: it is not backed up, does not
  follow you to another phone, and the latest 25 keep their full detail.
- **Not for navigation in poor conditions.** Terrain difficulty is only
  roughly reflected (routes over ground tagged as demanding are flagged).
  Carry a proper map in the hills.
- **Surfaces, stiles and lighting are only as good as the map.** What a path
  is made of is recorded for a minority of them: the rest are guessed from the
  kind of way, so a "firm" share is an estimate. Stiles and kissing gates are
  well mapped in some counties and hardly at all in others, so "no stiles"
  means none recorded. Street lighting is on the map for a minority of
  streets; the lit-streets option leans on streets among houses where the map
  is silent, and cannot promise any of them is lit.
- **Turn prompts on a watch depend on the watch.** The TCX course follows
  Garmin's course-point format, which most makers read; some watches and
  apps show the points without announcing them, and names are cut to ten
  characters. Guidance in the app itself still needs the screen on.
- **Postcodes are the UK's only.** A British or Northern Irish postcode
  works, whole or part typed ("CA12", "LS5 3"), and puts the start at the
  middle of that postcode. Irish Eircodes cannot be looked up (they are not
  open data), nor Isle of Man postcodes; the app says so and suggests the
  town instead.
- **Place search is by name.** A car park with no name on the map cannot be
  searched for (pick the place, then one of the car parks offered nearby), and
  a station whose name is one very common word ("Hope") may need its county
  adding.
- **Britain and Ireland only.** Great Britain, Ireland and the Isle of Man.
  The Channel Islands are not covered. Bus and train times outside Great
  Britain depend on what the open timetable feeds hold.

## Ideas for later

- Offline maps for a whole area, and finding walks offline.
- Loading the map library after the first screen has drawn (it is two thirds
  of the app's size, and the search panel waits for it).
- Miles-first presets for runs (5 miles, 10 miles), and a marathon.
- Sending a route straight to a watch maker's account, where they allow it, in place of a file.
- Open access land in Wales, and routing across access land and Scottish hillsides where there is no mapped path.
- A setting for how much scenery should count against distance and directness.
- Live departures where operators publish them.
- Using official rights-of-way data from councils where it is openly licensed.
