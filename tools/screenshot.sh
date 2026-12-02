#!/bin/sh
# Headless screenshot of the page, for checking the look without a phone.
#   tools/screenshot.sh "<query>" <out.png> [width,height]
# Needs the web server on port 8080 (python3 -m http.server 8080 --bind 127.0.0.1 from the
# repo root). Writes to shots/<out.png> (shots/ is git-ignored). The window is 1600x900 by
# default.
#
# Runs tools/screenshot.mjs (Node 22 or later; Chrome over the DevTools protocol, the real
# GPU): the page runs in real time and the picture is taken once <html data-state="ready|error"> is
# set, which main.js does after all textures are loaded and the first frame is drawn.
# (Chrome's own --screenshot with a virtual time budget ran out of budget while the ground
# textures decoded, at any budget.) TIMEOUT=<ms> (default 90000) limits the wait, over up to
# three loads of the page (a busy python dev server sometimes drops a module request);
# exit 1 if the page never reported ready. Extra options of screenshot.mjs (--time,
# --eval) pass through.
set -eu
if [ $# -lt 2 ]; then
  echo "usage: tools/screenshot.sh \"<query>\" <out.png> [width,height]" >&2
  exit 1
fi
exec node "$(cd "$(dirname "$0")" && pwd)/screenshot.mjs" "$@"
