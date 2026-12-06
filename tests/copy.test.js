// No player-facing copy names the computer opponent (it stays unannounced).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HINTS } from '../src/ui/hints.js';
import { HOW_TO_PLAY, ROLES, GOAL, RINGS_NOTE } from '../src/ui/how_to_play.js';
import { reasonText } from '../src/ui/match_hud.js';
import { REASONS } from '../src/ui/play_overlay.js';
import { TEXTS } from '../src/ui/moments.js';
import { OPTION_DEFS } from '../src/ui/options_bar.js';
import { LABEL } from '../src/ui/edge_markers.js';

test('no player-facing copy names the computer opponent', () => {
  const strings = [
    ...Object.values(HINTS).map((h) => h.text),
    ...HOW_TO_PLAY.flatMap((c) => [c.title, c.text]),
    ROLES, GOAL, RINGS_NOTE,
    ...Object.values(REASONS),
    TEXTS.goal, ...Object.values(TEXTS.lines), ...Object.values(TEXTS.stats),
    ...TEXTS.opening.flatMap((o) => [o.team, o.place]),
    ...OPTION_DEFS.map((d) => d.label),
    ...Object.values(LABEL),
  ];
  for (const reason of ['base', 'damage', 'draw', 'ended', 'other']) {
    for (const side of [0, 1]) for (const winner of [0, 1, null]) for (const time of [100, 900]) {
      strings.push(reasonText({ winner, reason }, side, time));
    }
  }
  assert.ok(strings.length > 40 && strings.every((s) => typeof s === 'string' && s.length > 0));
  for (const s of strings) assert.ok(!/\b(bot|computer|AI)\b/i.test(s), `names the opponent: ${s}`);
});
