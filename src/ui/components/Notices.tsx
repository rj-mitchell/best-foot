/**
 * What anyone using the app should have been told: what a suggested route is and is not, what
 * leaves the device, and whose work the app stands on. Shown once before first use (the safety
 * part), and always to hand from the foot of the panel.
 */
import { useEffect, useRef, useState } from 'preact/hooks';

export type NoticePage = 'safety' | 'privacy' | 'terms';

const SEEN = 'bestfoot.notice';
/** Raise this when the safety notice changes enough that people should see it again. */
const VERSION = '1';

export function noticeSeen(): boolean {
  try {
    return localStorage.getItem(SEEN) === VERSION;
  } catch {
    // Nowhere to remember it (private browsing): once a visit is all that can be done.
    return false;
  }
}

export function markNoticeSeen(): void {
  try {
    localStorage.setItem(SEEN, VERSION);
  } catch {
    /* it will be shown again next time */
  }
}

/**
 * Take off the device everything the app has put there: settings, saved and finished routes,
 * downloaded maps, the paths it has fetched, and the app's own offline copy. Then start afresh.
 */
async function forgetEverything(): Promise<void> {
  try {
    localStorage.clear();
  } catch {
    /* nothing was kept */
  }
  try {
    if ('caches' in window) for (const name of await caches.keys()) await caches.delete(name);
  } catch {
    /* no cache storage here */
  }
  try {
    const all = (await indexedDB.databases?.()) ?? [];
    for (const db of all) if (db.name) indexedDB.deleteDatabase(db.name);
  } catch {
    /* no database here */
  }
  try {
    for (const reg of (await navigator.serviceWorker?.getRegistrations()) ?? []) await reg.unregister();
  } catch {
    /* no service worker here */
  }
  location.reload();
}

function Forget() {
  const [sure, setSure] = useState(false);
  return (
    <div class="forget">
      {sure ? (
        <>
          <p>
            <b>This removes your saved routes, your finished walks and runs with their notes, your settings and downloaded maps from this device.</b>{' '}
            It cannot be undone.
          </p>
          <div class="actions">
            <button class="btn btn-primary" onClick={() => void forgetEverything()}>
              Delete it all
            </button>
            <button class="btn" onClick={() => setSure(false)}>
              Keep it
            </button>
          </div>
        </>
      ) : (
        <button class="btn" onClick={() => setSure(true)}>
          Delete everything kept on this device
        </button>
      )}
    </div>
  );
}

function Safety() {
  return (
    <>
      <p>
        <b>Nobody has walked these routes to check them.</b> Best Foot works each one out by computer from OpenStreetMap, a map made by volunteers. A
        path on the map may turn out to be overgrown, blocked, diverted, flooded, private, or not there at all, and a route can be harder or more
        dangerous than it looks here.
      </p>
      <ul>
        <li>
          <b>Trust the ground over the screen.</b> Obey signs, closures and diversions. A line on the map does not give you the right to be there. If
          the way ahead looks wrong or unsafe, turn back.
        </li>
        <li>
          <b>The figures are estimates.</b> Distances, times, climbs, grades, opening hours, forecasts and timetables can be wrong or out of date.
          Check the last bus or train with the operator before you rely on it.
        </li>
        <li>
          <b>Some dangers are not on the map.</b> The app warns of tides, firing ranges and winter on high ground where the map lets it, and not
          otherwise. It knows nothing of cliff edges, rivers in flood, livestock, ice, or how fast the traffic is on a lane with no pavement.
        </li>
        <li>
          <b>Do not rely on your phone alone.</b> Batteries run down and signal goes. In hills and remote country carry a paper map and a compass
          and know how to use them, with waterproofs, warm clothes, food, water and a torch.
        </li>
        <li>
          <b>Choose within your ability</b>, and that of whoever is with you. Check the weather, and tell someone where you are going and when you
          will be back.
        </li>
      </ul>
      <p>
        You are responsible for your own safety. In an emergency call <b>999</b> or <b>112</b>: ask for the police and then mountain rescue in the
        hills, or for the coastguard on the coast.
      </p>
    </>
  );
}

/** Where to write to the people who publish the app. */
export const CONTACT = 'hello@bestfoot.uk';

function Contact({ lead }: { lead: string }) {
  return (
    <p>
      {lead} Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
    </p>
  );
}

function Privacy() {
  return (
    <>
      <p>
        <b>Best Foot has no accounts, no adverts and no tracking, and it sets no cookies.</b> There is no Best Foot server that receives
        anything about you. Visits to the page are counted, and that is all: see Cloudflare, below.
      </p>
      <h3>What is kept on your device</h3>
      <p>
        Your settings, the routes you save, the walks and runs you finish (with the track your phone recorded, your rating and your note), and
        maps downloaded for use without signal. Paths, bus stops and timetables the app has looked up are also kept for a while, so that it need
        not ask for them again. All of it stays in this browser on this device, and is there only to do what you asked of the
        app. You can remove it here at any time; clearing the site's data in your browser's settings does the same.
      </p>
      <Forget />
      <h3>Your location</h3>
      <p>
        If you allow it, your position is used on your device to show where you are and to follow a route. It is sent nowhere, except that when
        you choose to start a search from where you are, that starting point is used like any other (see below).
      </p>
      <h3>What other services are asked</h3>
      <p>
        To do its job the app asks other services for things directly from your browser. Each of them sees your internet address, as any website
        does, and what was asked for, and may keep a log of both for a time under its own privacy policy:
      </p>
      <ul>
        <li>
          <b>Cloudflare</b>, which hosts the app and its files of paths: which parts of the country you look at. Cloudflare also counts visits
          for us (its Web Analytics): that the page was opened and how quickly it loaded, the site you came from, and your kind of browser and
          your country. It uses no cookies, keeps nothing on your device, and does not follow you from one visit to the next or on to other
          sites. Where you searched and the routes you looked at are not part of it, nor is a route in a link you were sent.
        </li>
        <li>
          <b>OpenFreeMap</b> (or <b>OpenTopoMap</b> or <b>OpenStreetMap</b>, if you choose their maps), <b>Waymarked Trails</b> and <b>Amazon Web
          Services</b> (heights of the ground): the map squares and heights for the area on screen.
        </li>
        <li>
          <b>Transitous</b>: the place names you search for, and for one-way routes the start, the finish and the time, to find buses and trains.
        </li>
        <li>
          <b>postcodes.io</b>: a postcode, when you type one.
        </li>
        <li>
          <b>MET Norway</b>: where a route is, to about a kilometre, for its forecast. The app asks for this through its own site, which
          passes the question on without saying who asked; only if that fails does your browser ask MET Norway itself.
        </li>
        <li>
          <b>Open-Meteo</b>: the same, for how hard the wind will gust and how likely rain is. It is asked through this site too, and by your browser when the
          site's share of its free allowance is spent.
        </li>
        <li>
          <b>The Environment Agency</b>: the middle of a route, to about a kilometre, for flood warnings in force round it (England only). Asked
          through this site, or by your browser if that fails.
        </li>
        <li>
          <b>MeteoAlarm</b>, for the Met Office's weather warnings: nothing about you or where you are. This site fetches every warning for
          the United Kingdom and picks out those for the route itself.
        </li>
        <li>
          <b>A pub's or café's own website</b>, where the map has no opening hours for it: nothing about you. This site, not your browser,
          reads the place's page (once a week at most) and passes on only the hours it states.
        </li>
        <li>
          <b>Wikipedia, Wikidata and Wikimedia Commons</b>: the places a route passes, for what is written about them and their photographs;
          and, for the photographs from along the way, a handful of points on the route itself.
        </li>
        <li>
          <b>Natural England</b> (through Esri): the area on screen, when open access land is shown.
        </li>
        <li>
          <b>Public OpenStreetMap query servers</b> (Overpass): the area of a search, only if the app's own files of paths cannot be had.
        </li>
      </ul>
      <p>
        A link to Google Maps for a pub or café is followed only if you tap it. A route you share goes as a link that holds the route itself;
        whoever you send it to can open it.
      </p>
      <Contact lead="A question about any of this?" />
    </>
  );
}

function Terms() {
  return (
    <>
      <p>
        Best Foot is free. It is offered as it is, with no promise that it is accurate, complete, or available at any given time, and it may
        change or stop without notice.
      </p>
      <p>
        Routes are suggestions for you to judge, not instructions, and using them is at your own risk: see <i>Before you set out</i>. As far as
        the law allows, those who make Best Foot accept no liability for loss, damage or injury arising from its use. Nothing here limits any
        liability that cannot by law be limited, including for death or personal injury caused by negligence.
      </p>
      <p>
        The app's own code is{' '}
        <a href="https://github.com/rj-mitchell/best-foot" target="_blank" rel="noopener">
          open source
        </a>
        , free for anyone to use, copy and change under the MIT licence. The map data and other material it
        draws on belong to those credited below, on their own terms.
      </p>
      <h3>Whose work this is built on</h3>
      <ul class="credits">
        <li>
          Paths, places and scenery: ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
            OpenStreetMap contributors
          </a>
          , under the Open Database Licence. If a path is wrong, it can be put right there for everyone.
        </li>
        <li>
          The app's own files of paths contain information from OpenStreetMap, which is made available here under the{' '}
          <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">
            Open Database License (ODbL)
          </a>
          . Anyone may download them: they are listed in{' '}
          <a href="/tiles/manifest.json" target="_blank" rel="noopener">
            /tiles/manifest.json
          </a>{' '}
          on this site, with a{' '}
          <a href="/tiles/LICENCE.txt" target="_blank" rel="noopener">
            note of the licence
          </a>{' '}
          beside it.
        </li>
        <li>
          Base maps:{' '}
          <a href="https://openfreemap.org" target="_blank" rel="noopener">
            OpenFreeMap
          </a>{' '}
          ©{' '}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">
            OpenMapTiles
          </a>
          ;{' '}
          <a href="https://opentopomap.org" target="_blank" rel="noopener">
            OpenTopoMap
          </a>{' '}
          (CC BY-SA); OpenStreetMap's own. Trail overlay:{' '}
          <a href="https://hiking.waymarkedtrails.org" target="_blank" rel="noopener">
            Waymarked Trails
          </a>{' '}
          (CC BY-SA).
        </li>
        <li>
          Heights:{' '}
          <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">
            Mapzen terrain tiles
          </a>
          , hosted by Amazon Web Services. United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights
          reserved. Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers. Global
          ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration. United States 3DEP (formerly NED) and global GMTED2010 and
          SRTM terrain data courtesy of the U.S. Geological Survey.
        </li>
        <li>
          Buses, trains and place search:{' '}
          <a href="https://transitous.org/sources/" target="_blank" rel="noopener">
            Transitous
          </a>{' '}
          and the operators and agencies whose timetables it gathers.
        </li>
        <li>
          Postcodes:{' '}
          <a href="https://postcodes.io" target="_blank" rel="noopener">
            postcodes.io
          </a>
          . Contains Ordnance Survey data © Crown copyright and database right 2025. Contains Royal Mail data © Royal Mail copyright and
          database right 2025. Contains National Statistics data © Crown copyright and database right 2025. Contains NRS data © Crown copyright
          and database right 2025.
        </li>
        <li>
          Weather: based on data from{' '}
          <a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">
            MET Norway
          </a>{' '}
          (the Norwegian Meteorological Institute), under{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">
            CC BY 4.0
          </a>
          , put into words by the app. Gust speeds and the chance of rain:{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
            Open-Meteo
          </a>
          , also CC BY 4.0.
        </li>
        <li>
          Weather warnings: Met Office, through{' '}
          <a href="https://www.meteoalarm.org" target="_blank" rel="noopener noreferrer">
            MeteoAlarm
          </a>
          , shown as issued with the time of issue. Time delays between this website and the www.meteoalarm.org website are possible. For the
          most up-to-date awareness information as published by the participating National Meteorological and Hydrological Services, please
          refer to www.meteoalarm.org.
        </li>
        <li>
          Flood warnings: this uses Environment Agency flood and river level data from the real-time data API (Beta), under the{' '}
          <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener">
            Open Government Licence
          </a>
          . England only.
        </li>
        <li>
          Historic pub interiors and their stars: from the list kept by{' '}
          <a href="https://camra.org.uk/heritage-pubs" target="_blank" rel="noopener">
            CAMRA's Pub Heritage Group
          </a>
          , © Campaign for Real Ale; each pub links to CAMRA's own entry for it. The pubs are placed by postcode, from the Office for
          National Statistics' directory (Open Government Licence) through postcodes.io. Which pubs are listed buildings, and how old:{' '}
          <a href="https://www.wikidata.org" target="_blank" rel="noopener">
            Wikidata
          </a>{' '}
          (CC0), and for England{' '}
          <a href="https://historicengland.org.uk/listing/the-list/" target="_blank" rel="noopener">
            the National Heritage List for England
          </a>
          , © Historic England, under the Open Government Licence. Pubs of the Year: Wikipedia's list of CAMRA's national winners (CC BY-SA 4.0).
        </li>
        <li>
          Tide times: worked out on your phone from the tidal constants of{' '}
          <a href="https://doi.org/10.17882/109129" target="_blank" rel="noopener">
            TICON-4
          </a>{' '}
          (Hart-Davis, Dettmering and Seitz, 2025), under{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">
            CC BY 4.0
          </a>
          , as gathered and checked by the{' '}
          <a href="https://github.com/openwatersio/tide-database" target="_blank" rel="noopener">
            Neaps tide database
          </a>{' '}
          (rounded, and only the gauges of Britain and Ireland kept), with Neaps' tide predictor. A guide, not a tide table: not for
          navigation, nor for judging a crossing.
        </li>
        <li>
          About the places, and the story of a walk: text from{' '}
          <a href="https://en.wikipedia.org" target="_blank" rel="noopener">
            Wikipedia
          </a>{' '}
          (
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">
            CC BY-SA 4.0
          </a>
          ; shortened, with a link to each article where it is quoted) and Wikidata (CC0); photographs from Wikimedia Commons, each credited
          and linked where it is shown.
        </li>
        <li>
          Photographs from along the way: found on Wikimedia Commons by where they were taken, many of them given by the contributors to the{' '}
          <a href="https://www.geograph.org.uk" target="_blank" rel="noopener">
            Geograph
          </a>{' '}
          project; each is under its own free licence, and is credited and linked where it is shown.
        </li>
        <li>
          Where a walk's ground has been seen on screen, and how the right to walk it was come by: short notes written for the app from the
          page each links to. Most are Wikipedia articles; the rest are free to read too, among them Acts and debates of Parliament,
          councils' and charities' own accounts, local history societies and G. Shaw Lefevre's English Commons and Forests (1894). The outlines of the national parks and national landscapes are OpenStreetMap's, simplified; that of the High Weald is © Natural
          England, and those of Scotland's national scenic areas are © Scottish Government (both under the Open Government Licence, and
          containing Ordnance Survey data © Crown copyright and database right). The highest points of countries and counties are as Wikipedia gives them.
        </li>
        <li>
          The hill lists (Munros, Corbetts, Wainwrights, Grahams, Donalds, Hewitts, Nuttalls and Marilyns), with each summit's place and
          height:{' '}
          <a href="https://www.hills-database.co.uk/" target="_blank" rel="noopener">
            The Database of British and Irish Hills
          </a>{' '}
          v18.6, under the{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">
            Creative Commons Attribution 4.0
          </a>{' '}
          licence.
        </li>
        <li>
          What writers said of a place: short passages from books whose authors died long enough ago that their words are out of copyright,
          taken from the texts at{' '}
          <a href="https://www.gutenberg.org" target="_blank" rel="noopener">
            Project Gutenberg
          </a>{' '}
          and the{' '}
          <a href="https://archive.org" target="_blank" rel="noopener">
            Internet Archive
          </a>
          , each with its author, the work, the year and a link to the whole.
        </li>
        <li>
          Open access land (England only): © Natural England copyright. Contains Ordnance Survey data © Crown copyright and database right
          2024. Under the{' '}
          <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener">
            Open Government Licence v3.0
          </a>
          .
        </li>
        <li>
          Made with{' '}
          <a href="https://maplibre.org" target="_blank" rel="noopener">
            MapLibre
          </a>{' '}
          and{' '}
          <a href="https://preactjs.com" target="_blank" rel="noopener">
            Preact
          </a>
          .
        </li>
      </ul>
      <Contact lead="Something wrong, or something to ask?" />
    </>
  );
}

const TITLE: Record<NoticePage, string> = { safety: 'Before you set out', privacy: 'Your privacy', terms: 'Terms and credits' };

interface Props {
  /** Which page to show. */
  page: NoticePage;
  /** The first showing, before the app has been used: it is closed by saying it has been read. */
  first?: boolean;
  onPage: (p: NoticePage) => void;
  onClose: () => void;
}

export function Notices({ page, first, onPage, onClose }: Props) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [page]);
  return (
    <div class="notice-veil" role="dialog" aria-modal="true" aria-label={TITLE[page]}>
      <div class="notice">
        <div class="notice-tabs" role="tablist">
          {(['safety', 'privacy', 'terms'] as NoticePage[]).map((p) => (
            <button key={p} role="tab" aria-selected={p === page} class={p === page ? 'on' : ''} onClick={() => onPage(p)}>
              {p === 'safety' ? 'Safety' : p === 'privacy' ? 'Privacy' : 'Terms'}
            </button>
          ))}
        </div>
        <div class="notice-body" ref={body} tabIndex={0} role="region" aria-label={TITLE[page]}>
          <h2>{TITLE[page]}</h2>
          {page === 'safety' ? <Safety /> : page === 'privacy' ? <Privacy /> : <Terms />}
        </div>
        <div class="notice-foot">
          <button class="btn btn-primary btn-big" onClick={onClose}>
            {first && page === 'safety' ? 'I understand' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
