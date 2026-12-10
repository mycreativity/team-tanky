#!/bin/sh
# measure.sh <port> "<query>" '<views JSON>' [rounds] [screenshot.mjs args...]: runs measure.js in the page; prints its JSON.
port=$1; q=$2; views=$3; rounds=${4:-9}; shift 4 2>/dev/null || shift 3
dir=$(cd "$(dirname "$0")" && pwd)
code=$(sed -e "s/__VIEWS__/$views/" -e "s/__ROUNDS__/$rounds/" "$dir/measure.js")
TIMEOUT=900000 PORT=$port node tools/screenshot.mjs "$q" /tmp/t87-measure.png --eval "$code" "$@" 2>&1 | grep '^eval:' | sed 's/^eval: //'
