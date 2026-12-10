#!/bin/sh
# shot.sh <port> "<query>" <out.png> [extra screenshot.mjs args...]: a screenshot with the page's interface hidden (canvas only).
# The t87 report's before/after pictures; run from the worktree root (tools/screenshot.mjs).
port=$1; q=$2; out=$3; shift 3
HIDE="(async () => { document.querySelectorAll('body > :not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const t = window.tanky; return t ? { calls: t.renderer.info.render.calls, tris: t.renderer.info.render.triangles, imp: t.props.impostorDistance, w: t.rig.viewWidth } : null; })()"
PORT=$port node tools/screenshot.mjs "$q" "$out" --eval "$HIDE" "$@" 2>&1 | grep -v '^/'
