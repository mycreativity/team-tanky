#!/usr/bin/env bash
# Deploys the game to jarvis (https://team-tanky.home.mycreativity.nl).
#
#   tools/deploy.sh [commit]      default: HEAD
#
# Copies the files the browser loads, taken from a git commit (never the working tree, so
# uncommitted work is not deployed), to ~/docker-containers/team-tanky/site on jarvis, puts
# the stack's compose file and nginx config next to it, and (re)starts the container.
# SSH target: $JARVIS (default "jarvis"; for example JARVIS=jasper@192.168.0.11).
set -euo pipefail

commit="${1:-HEAD}"
host="${JARVIS:-jarvis}"
stack='~/docker-containers/team-tanky'
served=(index.html style.css src vendor assets levels)

cd "$(git rev-parse --show-toplevel)"
rev="$(git rev-parse --short "$commit")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

git archive "$commit" "${served[@]}" | tar -x -C "$tmp"
echo "$rev" > "$tmp/version.txt"
chmod 755 "$tmp" # mktemp makes it 700; rsync -a copies that, and nginx's workers could not enter it

ssh "$host" "mkdir -p $stack/site $stack/config"
rsync -az --delete "$tmp/" "$host:$stack/site/"
rsync -az deploy/docker-compose.yaml "$host:$stack/docker-compose.yaml"
rsync -az deploy/nginx.conf "$host:$stack/config/nginx.conf"
ssh "$host" "cd $stack && docker compose up -d && docker compose exec -T team-tanky nginx -s reload"

echo "deployed $rev to https://team-tanky.home.mycreativity.nl"
