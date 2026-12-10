#!/bin/sh
# matrix.sh <port-after> <port-before> <outdir>: the t87 measurement matrix (island_01), one JSON per run.
A=$1; B=$2; O=$3; mkdir -p "$O"; T=$(dirname "$0")
LV='[[468,184,300],[468,184,600],[550,290,900],"overview"]'
PV='[[468,184,350],[468,184,600],[550,290,900],"overview"]'
for p in high medium low; do
  q="level=island_01&view=468,184,600&debug&preset=$p"; [ $p = high ] && q="$q&q=trees:impostors"
  "$T/measure.sh" $A "$q" "$LV" 11 > "$O/laptop-$p.json"
  "$T/measure.sh" $A "$q" "$PV" 11 844,390 --scale 3 > "$O/phone-$p.json"
done
"$T/measure.sh" $B "level=island_01&view=468,184,600&debug&preset=high" "$LV" 11 > "$O/laptop-high-main.json"
"$T/measure.sh" $B "level=island_01&view=468,184,600&debug&preset=medium" "$PV" 11 844,390 --scale 3 > "$O/phone-medium-main.json"
