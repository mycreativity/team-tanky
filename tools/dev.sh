#!/usr/bin/env bash
# The game on this laptop with the database on jarvis: an SSH tunnel, then server/main.js. Ctrl+C stops both.
#
#   tools/dev.sh              http://localhost:8080
#   PORT=8142 tools/dev.sh
#
# The database's address and password come from the app that runs on jarvis; they are not stored or printed.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=${JARVIS:-jarvis} TUNNEL=${TUNNEL_PORT:-55434}

ip=$(ssh "$HOST" "docker inspect postgres --format '{{.NetworkSettings.Networks.data.IPAddress}}'")
url=$(ssh "$HOST" 'docker exec "$(docker ps -q --filter name=bd9ktncdmhugdbv5jhssqscv | head -1)" printenv DATABASE_URL')
[[ -n $ip && $url == *@postgres:5432/* ]] || { echo "No database found on $HOST: does the game run there?" >&2; exit 1; }

server=
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L "127.0.0.1:$TUNNEL:$ip:5432" "$HOST" & tunnel=$!
trap 'kill $server $tunnel 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
for _ in $(seq 50); do nc -z 127.0.0.1 "$TUNNEL" 2>/dev/null && break; kill -0 $tunnel 2>/dev/null || exit 1; sleep 0.2; done

DATABASE_URL=${url/@postgres:5432/@127.0.0.1:$TUNNEL} PORT=${PORT:-8080} node server/main.js & server=$!
wait $server
