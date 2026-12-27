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
  nwr/tourism=viewpoint,attraction,picnic_site
  nwr/amenity=pub,cafe,restaurant,biergarten,ice_cream,parking,toilets,drinking_water
  nwr/shop=convenience,supermarket,bakery,farm,general,deli
  nwr/waterway=waterfall
  nwr/historic=castle,ruins,monument,archaeological_site,fort
  wr/natural=water,wood
  nwr/railway=station,halt
)

parts=()
for region in $regions; do
  echo "== $region: downloading"
  curl -fsSL --retry 5 -A "trails-tile-builder" -o "$work/$region.osm.pbf" "$base/$region-latest.osm.pbf"
  echo "== $region: keeping paths and places"
  osmium tags-filter "$work/$region.osm.pbf" "${filters[@]}" -o "$work/$region.filtered.osm.pbf" --overwrite
  rm "$work/$region.osm.pbf"
  parts+=("$work/$region.filtered.osm.pbf")
done

# The Isle of Man is in neither extract, and small enough to ask an Overpass server for whole.
echo "== isle of man: downloading"
iom='[out:xml][timeout:180][maxsize:1073741824];(node(54.03,-4.86,54.43,-4.28);way(bn);node(w);rel(bw);rel(bn););out body;'
got=
for host in overpass.openstreetmap.fr overpass.private.coffee overpass-api.de; do
  if curl -fsS -m 300 -A "trails-tile-builder" --data-urlencode "data=$iom" -o "$work/iom.osm" "https://$host/api/interpreter" \
    && tail -c 100 "$work/iom.osm" | grep -q '</osm>'; then
    got=yes
    break
  fi
done
[ -n "$got" ] || { echo "Could not download the Isle of Man: stopping rather than build a set without it." >&2; exit 1; }
osmium sort "$work/iom.osm" -o "$work/iom.osm.pbf" --overwrite
osmium tags-filter "$work/iom.osm.pbf" "${filters[@]}" -o "$work/iom.filtered.osm.pbf" --overwrite
rm "$work/iom.osm" "$work/iom.osm.pbf"
parts+=("$work/iom.filtered.osm.pbf")

echo "== joining regions and attaching positions to ways"
osmium merge "${parts[@]}" -o "$work/merged.osm.pbf" --overwrite
# Ways cut off at the edge of an extract refer to nodes that are not in it.
osmium add-locations-to-ways --ignore-missing-nodes "$work/merged.osm.pbf" -o "$work/located.osm.pbf" --overwrite
rm "${parts[@]}" "$work/merged.osm.pbf"

echo "== cutting into tiles"
cd "$here"
osmium cat "$work/located.osm.pbf" -f opl,add_metadata=false,locations_on_ways=true \
  | NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/build-tiles.ts "$out" "$(date -u +%F)"
rm "$work/located.osm.pbf"
