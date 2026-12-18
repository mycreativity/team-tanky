// What stays of the online lobby beside the battle (#283: the old start screen and its waiting card are gone): the end card's
// level choice, Task 7's match HUD in step with the lobby, the lobby mark of the page without the journey, the leave question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createLobbyMark, endChoices, syncMatchHud } from '../src/ui/play_overlay.js';
import { LEVELS as GAME_LEVELS, levelPicture } from '../src/net/levels.js';
import { afterLeave, leaveRowModel, leaveQuestion, LEAVE_TEXT } from '../src/ui/leave_match.js';

// The choice row is generic: it shows for two or more levels. The game lists one (the valley).
const LEVELS = [{ name: 'island_01', label: 'Large' }, { name: 'island_02', label: 'Small' }, { name: 'island_03', label: 'Tiny' }];

test('a game with one level: no arena choice on the end card', () => {
  assert.equal(endChoices({ levels: GAME_LEVELS.slice(0, 1), endChoice: 'valley_01', connected: true }), null);
});

test('every live level has a proper name, its size as a note, a line about the match and a picture', () => {
  for (const l of GAME_LEVELS) {
    assert.ok(l.title && l.title !== l.label, l.name);
    assert.ok(l.label && l.blurb, l.name);
    assert.equal(levelPicture(l.name), `assets/levels/${l.name}.jpg`);
    assert.ok(fs.existsSync(new URL(`../${levelPicture(l.name)}`, import.meta.url)), `the picture of ${l.name} (tools/level_pictures.mjs)`);
  }
});

test('the end screen\'s level choice: the current level pressed; greyed once asked, once decided, or offline', () => {
  const open = endChoices({ levels: LEVELS, endChoice: 'island_02', connected: true });
  assert.deepEqual(open.map((c) => [c.label, c.selected, c.disabled]), [['Large', false, false], ['Small', true, false], ['Tiny', false, false]]);
  assert.ok(endChoices({ levels: LEVELS, endChoice: 'island_03', endLocked: true, connected: true }).every((c) => c.disabled), 'decided by the other player');
  assert.ok(endChoices({ levels: LEVELS, endChoice: 'island_03', asked: true, connected: true }).every((c) => c.disabled), 'asked');
  assert.ok(endChoices({ levels: LEVELS, endChoice: 'island_03', connected: false }).every((c) => c.disabled), 'offline');
  assert.equal(endChoices({ levels: [] }), null);
});

// A stand-in for Task 7's createMatchHud (feat/gameplay-demo src/ui/match_hud.js) as it behaves:
// the end screen hides only through update() with no result, and update() remembers the result
// it last showed, writing the DOM only when that changes.
function fakeMatchHud() {
  const button = { textContent: 'Fight again', disabled: false };
  const endElement = { hidden: true, querySelector: (sel) => (sel === '.match-end-rematch' ? button : null) };
  const element = { hidden: false };
  let shownKey;
  return {
    element, endElement, button,
    update({ side = 0, result = null } = {}) {
      const key = result ? `${result.winner}|${result.reason}|${side}` : '';
      if (key === shownKey) return;
      shownKey = key;
      endElement.hidden = !result;
    },
  };
}

test("Task 7's end card is put away when the lobby resets to idle, so [Play] is not covered", () => {
  const hud = fakeMatchHud();
  const result = { winner: 0, reason: 'base' };
  // the match ended: frame() shows the result through the HUD
  assert.equal(syncMatchHud(hud, { seated: true, state: 'ended', side: 0, rematch: [false, false], connected: true }), true);
  hud.update({ time: 60, side: 0, result });
  assert.equal(hud.endElement.hidden, false, 'end card shown');
  assert.equal(hud.element.hidden, false);
  // both phones away for longer than abandonTime: the lobby resets, the welcome is idle, no side
  const lobby = { seated: false, state: 'idle', side: null, rematch: null, connected: true };
  assert.equal(syncMatchHud(hud, lobby), false);
  assert.equal(hud.endElement.hidden, true, 'no old "You win" card over [Play]');
  assert.equal(hud.element.hidden, true, 'no clock on the lobby');
  // the next match ending with the same result shows the card again (the HUD's memory was reset)
  syncMatchHud(hud, { seated: true, state: 'playing', side: 0, connected: true });
  hud.update({ side: 0, result: null });
  hud.update({ side: 0, result });
  assert.equal(hud.endElement.hidden, false);
  // a seated 'waiting' (a reconnect after the reset) and a third visitor's 'full' put it away too
  for (const s of [{ seated: true, state: 'waiting', side: 1 }, { seated: false, state: 'full', side: null }]) {
    const h = fakeMatchHud();
    h.update({ side: 0, result });
    syncMatchHud(h, { ...s, connected: true });
    assert.equal(h.endElement.hidden, true, s.state);
  }
  assert.equal(syncMatchHud(null, lobby), false, 'no HUD (before Task 7): nothing to do');
});

test("Task 7's [Fight again] reads Waiting… once asked, is disabled while the connection is lost, and resets", () => {
  const hud = fakeMatchHud();
  syncMatchHud(hud, { seated: true, state: 'ended', side: 1, rematch: [false, false], connected: true });
  assert.deepEqual({ ...hud.button }, { textContent: 'Fight again', disabled: false });
  syncMatchHud(hud, { seated: true, state: 'ended', side: 1, rematch: [false, true], connected: true });
  assert.deepEqual({ ...hud.button }, { textContent: 'Waiting…', disabled: true });
  syncMatchHud(hud, { seated: true, state: 'playing', side: 1, rematch: null, connected: true }); // the rematch began
  assert.deepEqual({ ...hud.button }, { textContent: 'Fight again', disabled: false });
  syncMatchHud(hud, { seated: true, state: 'ended', side: 1, rematch: [true, false], connected: false });
  assert.deepEqual({ ...hud.button }, { textContent: 'Fight again', disabled: true }, 'the other asked; this one is offline');
});

test('Leave the battle (J08h, J08i): only with a seat, Stay is the first and yellow button, the parts sentence only behind the journey', () => {
  assert.equal(leaveRowModel({ seated: false }).hidden, true, 'a visitor has nothing to leave');
  assert.deepEqual(leaveRowModel({ seated: true }), { hidden: false, failed: false });
  assert.equal(leaveRowModel({ seated: true, failed: true }).failed, true, 'offline: it says so and stays');
  assert.equal(leaveRowModel({ seated: false, failed: true }).failed, false);
  // after [Leave]: sent closes the question; offline keeps it and says so; a seat already gone is no failure
  assert.deepEqual(afterLeave('sent'), { failed: false, close: true });
  assert.deepEqual(afterLeave('offline'), { failed: true, close: false });
  assert.deepEqual(afterLeave('not-seated'), { failed: false, close: true });
  assert.equal(LEAVE_TEXT.title, 'Leave the battle?');
  assert.equal(leaveQuestion(), 'You lose this battle and cannot come back to it.');
  assert.equal(leaveQuestion({ parts: true }), 'You lose this battle and cannot come back to it. You keep the parts you earned with your damage.');
  assert.match(leaveQuestion({ failed: true }), /Not connected/);
  assert.equal(LEAVE_TEXT.stay, 'Stay');
});

test('the lobby mark (?journey=0): <html data-lobby> follows the lobby; ?bot=now takes a seat once per idle lobby', () => {
  const doc = { documentElement: { dataset: {} } };
  let plays = 0;
  const quiet = createLobbyMark({ onPlay: () => plays++ }, { doc });
  quiet.set({ connected: false, state: null });
  assert.equal(doc.documentElement.dataset.lobby, 'connecting');
  quiet.set({ connected: true, state: 'idle' });
  assert.deepEqual([doc.documentElement.dataset.lobby, plays, quiet.model], ['idle', 0, null], 'a page that only watches');
  const auto = createLobbyMark({ onPlay: () => plays++ }, { doc, autoPlay: true });
  auto.set({ connected: true, state: 'idle', held: true });
  assert.equal(plays, 0, 'held by the app\'s live update');
  auto.set({ connected: true, state: 'idle' });
  auto.set({ connected: true, state: 'idle', joining: true });
  auto.set({ connected: true, state: 'idle' });
  assert.equal(plays, 1, 'once');
  auto.set({ connected: true, state: 'playing' });
  auto.set({ connected: true, state: 'idle' });
  assert.equal(plays, 2, 'again after the match');
});
