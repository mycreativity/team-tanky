#!/bin/sh
# Headless screenshot of the page, for checking the look without a phone.
#   tools/screenshot.sh "<query>" <out.png> [width,height]
# Needs the web server on port 8080 (python3 -m http.server 8080 from the repo root).
# Writes to shots/<out.png> (shots/ is git-ignored). The window is 1600x900 by default.
#
# Headless Chrome sometimes ends the virtual time budget (8000 ms, BUDGET=<ms> changes
# it) before the page has run, which gives an empty sky-coloured image. The page marks
# <html data-state="ready|error"> once it has drawn or shown an error, so the DOM is
# dumped in the same run and the shot is retried until that mark is there.
set -eu
if [ $# -lt 2 ]; then
  echo "usage: tools/screenshot.sh \"<query>\" <out.png> [width,height]" >&2
  exit 1
fi
query=$1
out=$2
size=${3:-1600,900}
budget=${BUDGET:-8000}
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$root/shots"
case "$out" in
  /*) path=$out ;;
  *) path="$root/shots/$(basename "$out")" ;;
esac
for attempt in 1 2 3 4 5; do
  # Chrome's own logging goes to stderr and is mostly noise; keep it out of the way.
  if "$chrome" --headless=new --hide-scrollbars --enable-unsafe-swiftshader \
    --run-all-compositor-stages-before-draw \
    --window-size="$size" --virtual-time-budget="$budget" \
    --screenshot="$path" --dump-dom "http://localhost:8080/?$query" 2>/dev/null |
    grep -q 'data-state="'; then
    echo "$path"
    exit 0
  fi
  echo "attempt $attempt: page not ready, retrying" >&2
done
echo "$path (warning: the page never reported ready)" >&2
exit 1
