#!/bin/sh
# Re-exports every Sculta part (tools/sculta/**/<part>.sculta; e.g. tools/sculta/units/<id>/lod0/, units/_shared/lod0/ and props/) to <part>.glb next to it, strict (watertight, no
# approximate booleans), every named part in the scene. Sculta is pinned and fetched by npx: it is needed only to
# edit a part, never to build or run the game (nothing in package.json). tools/blender/kit/tanks.py (props: desert.py) reads the GLBs.
#   sh tools/sculta/build.sh             every part
#   sh tools/sculta/build.sh road_wheel  one part (by name)
# A part's look: npx -y sculta-3d@0.4.7 eval --strict --scene --render part.png --view quad <part>.sculta
set -e
cd "$(dirname "$0")"
SCULTA="npx -y sculta-3d@0.4.7"
for f in $(find . -name '*.sculta' | sort); do
  name=$(basename "$f" .sculta)
  if [ -n "$1" ] && [ "$1" != "$name" ]; then continue; fi
  echo "== $f"
  out="${f%.sculta}.glb"
  tmp="${out}.tmp.glb"
  log=$(mktemp)
  # strict: a part that is not watertight or needed an approximate boolean exits non-zero and writes nothing
  if ! $SCULTA eval --strict --scene --out "$tmp" "$f" >"$log" 2>&1; then
    cat "$log"; rm -f "$log" "$tmp"
    echo "build.sh: $f failed; $out left as it was" >&2
    exit 1
  fi
  head -1 "$log"; rm -f "$log"
  mv "$tmp" "$out"
done
