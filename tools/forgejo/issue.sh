#!/usr/bin/env bash
# Create an issue on Forgejo (mycreativity/team-tanky). It lands on the board "Team Tanky" within 5 minutes
# (board-sync.sql, cron on jarvis), in the column that matches its status label.
#
#   tools/forgejo/issue.sh "<title>" <body.md> "<label>,<label>,..."
#   e.g. tools/forgejo/issue.sh "Story 20: Night battles" /tmp/body.md "story,enhancement,model: Opus 5.5,status: queued,render"
#
# Prints the new issue number and its URL. Labels must already exist on the repository (see the wiki page Way-of-Working).
# Auth: the token in ~/.config/forgejo/claude-token, or else git's credential helper. The token is never printed.
set -euo pipefail
title=${1:?title}; body_file=${2:?body file}; labels=${3:-}
API=https://git.home.mycreativity.nl/api/v1/repos/mycreativity/team-tanky

auth=()
if [[ -r ~/.config/forgejo/claude-token ]]; then
  auth=(-H "Authorization: token $(<~/.config/forgejo/claude-token)")
else
  cred=$(printf 'protocol=https\nhost=git.home.mycreativity.nl\n\n' | git credential fill)
  auth=(-u "$(sed -n 's/^username=//p' <<<"$cred"):$(sed -n 's/^password=//p' <<<"$cred")")
fi

all=$(curl -fsS "${auth[@]}" "$API/labels?limit=100")
ids=$(jq -c --arg want "$labels" '
  ($want | split(",") | map(gsub("^ +| +$"; "")) | map(select(length > 0))) as $w
  | [ .[] | select(.name as $n | $w | index($n)) | .id ] as $ids
  | if ($ids | length) != ($w | length) then error("unknown label in: \($want)") else $ids end' <<<"$all")

jq -n --arg t "$title" --rawfile b "$body_file" --argjson l "$ids" '{title: $t, body: $b, labels: $l}' \
  | curl -fsS "${auth[@]}" -H 'Content-Type: application/json' --data-binary @- "$API/issues" \
  | jq -r '"#\(.number) \(.html_url)"'
