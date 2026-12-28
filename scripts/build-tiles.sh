#!/usr/bin/env bash
# Builds ready-made path tiles for the British Isles (Great Britain, Ireland and the
# Isle of Man) from OpenStreetMap extracts.
#
#   scripts/build-tiles.sh <output dir> [work dir]
#
# Needs osmium-tool (apt install osmium-tool / brew install osmium-tool), Node,
# about 5 GB of disk in the work dir, and around 15 minutes. The output is about
# 1 GB of small files plus manifest.json; put it where the app looks for it
# (a "tiles" folder beside the app, or wherever VITE_TILES_URL points).
set -euo pipefail

out=${1:?usage: build-tiles.sh <output dir> [work dir]}
work=${2:-$(mktemp -d)}
mkdir -p "$out" "$work"
here=$(cd "$(dirname "$0")/.." && pwd)

# Daily extracts cut from OpenStreetMap by OpenStreetMap France.
base=${OSM_EXTRACTS:-https://download.openstreetmap.fr/extracts/europe}
regions=${OSM_REGIONS:-united_kingdom ireland}

# Everything the app's own map query asks for (see buildQuery in src/engine/osm.ts).
filters=(
  w/highway
  r/route=hiking,foot
  n/natural=peak,saddle
  n/place=city,town,village,hamlet,suburb,locality
  nwr/tourism=viewpoint,attraction,picnic_site,museum,artwork
  nwr/amenity=pub,cafe,restaurant,biergarten,ice_cream,parking,toilets,drinking_water,place_of_worship
  nwr/shop=convenience,supermarket,bakery,farm,general,deli
  nwr/waterway=waterfall
  nwr/historic=castle,ruins,fort,abbey,monastery,palace,archaeological_site,monument,battlefield,manor,tower,city_gate
  nwr/historic=memorial,wayside_cross,wayside_shrine,tomb,church,chapel,mine,mine_shaft,adit,lime_kiln,kiln,bridge,aqueduct
  nwr/historic=folly,stone,standing_stone,stone_circle,well,stocks,pillory,pound,locomotive,ship,wreck,aircraft,cannon
  nwr/historic=industrial,windmill,watermill,lighthouse,cross,high_cross
  nwr/man_made=lighthouse,windmill,watermill,obelisk,cairn,survey_point
  nwr/leisure=garden
  nwr/railway=station,halt
  # Stiles and kissing gates on the paths (they come along with the paths anyway; this says so).
  n/barrier=stile,kissing_gate
  # Scenery, good and bad: water, coast, woodland, open country; industry and car parks
  # (see scenicClass in src/engine/scenic.ts).
  w/waterway=river,canal,stream
  nwr/natural=water,wood,heath,fell,moor,grassland,bare_rock,scree,beach,coastline,cave_entrance,arch,spring,cape,cliff
  wr/landuse=forest,industrial,landfill,quarry,railway,construction,brownfield,depot
  wr/man_made=wastewater_plant,works
  wr/power=plant,substation
  wr/leisure=nature_reserve,park
  # Ground to warn about: sand and mud the tide covers, and firing ranges.
  wr/wetland=tidalflat
  wr/tidal=yes
  wr/military=danger_area,range
)

parts=()
for region in $regions; do
  # (A run that stopped part way can be taken up again in the same work folder, if the filters have not changed since.)
  if [ -s "$work/$region.filtered.osm.pbf" ]; then
    echo "== $region: already here"
    parts+=("$work/$region.filtered.osm.pbf")
    continue
  fi
  echo "== $region: downloading"
  curl -fsSL --retry 5 -A "trails-tile-builder" -o "$work/$region.osm.pbf" "$base/$region-latest.osm.pbf"
  echo "== $region: keeping paths and places"
  osmium tags-filter "$work/$region.osm.pbf" "${filters[@]}" -o "$work/$region.filtered.osm.pbf" --overwrite
  rm "$work/$region.osm.pbf"
  parts+=("$work/$region.filtered.osm.pbf")
done

# The Isle of Man is in neither extract. Geofabrik cuts one of its own; failing that it is small
# enough to ask an Overpass server for whole, and those are tried a few times round, being often busy.
echo "== isle of man: downloading"
iom='[out:xml][timeout:180][maxsize:1073741824];(node(54.03,-4.86,54.43,-4.28);way(bn);node(w);rel(bw);rel(bn););out body;'
got=
if [ -s "$work/iom.filtered.osm.pbf" ]; then
  got=kept
elif curl -fsSL --retry 2 -m 300 -A "trails-tile-builder" -o "$work/iom.osm.pbf" "${OSM_IOM:-https://download.geofabrik.de/europe/isle-of-man-latest.osm.pbf}" \
  && osmium fileinfo "$work/iom.osm.pbf" > /dev/null 2>&1; then
  got=extract
else
  for round in 1 2 3 4; do
    for host in overpass.private.coffee overpass.openstreetmap.fr overpass-api.de; do
      if curl -fsS -m 300 -A "trails-tile-builder" --data-urlencode "data=$iom" -o "$work/iom.osm" "https://$host/api/interpreter" \
        && tail -c 100 "$work/iom.osm" | grep -q '</osm>'; then
        got=overpass
        break 2
      fi
    done
    echo "   no server would answer (round $round): waiting before asking again"
    sleep $((round * 45))
  done
fi
[ -n "$got" ] || { echo "Could not download the Isle of Man: stopping rather than build a set without it." >&2; exit 1; }
if [ "$got" = overpass ]; then
  osmium sort "$work/iom.osm" -o "$work/iom.osm.pbf" --overwrite
  rm "$work/iom.osm"
fi
if [ "$got" != kept ]; then
  osmium tags-filter "$work/iom.osm.pbf" "${filters[@]}" -o "$work/iom.filtered.osm.pbf" --overwrite
  rm "$work/iom.osm.pbf"
fi
parts+=("$work/iom.filtered.osm.pbf")

echo "== joining regions and attaching positions to ways"
osmium merge "${parts[@]}" -o "$work/merged.osm.pbf" --overwrite
# Ways cut off at the edge of an extract refer to nodes that are not in it.
osmium add-locations-to-ways --ignore-missing-nodes "$work/merged.osm.pbf" -o "$work/located.osm.pbf" --overwrite
rm "${parts[@]}" "$work/merged.osm.pbf"

echo "== cutting into tiles"
cd "$here"
# Relations first: a lake or wood drawn as several ways is only known to be one by its relation.
{
  osmium cat "$work/located.osm.pbf" -t relation -f opl,add_metadata=false
  osmium cat "$work/located.osm.pbf" -t node -t way -f opl,add_metadata=false,locations_on_ways=true
} | NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/build-tiles.ts "$out" "$(date -u +%F)"
rm "$work/located.osm.pbf"
