import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endChoices, overlayModel, resultTitle, syncMatchHud } from '../src/ui/play_overlay.js';
import { LEVELS as GAME_LEVELS } from '../src/net/levels.js';

// The overlay's choice row is generic: it shows for two or more levels. The game lists one (Tiny).
const LEVELS = [{ name: 'island_01', label: 'Large' }, { name: 'island_02', label: 'Small' }, { name: 'island_03', label: 'Tiny' }];

test('the game\'s one level (Tiny): no island choice on the Play card or the end screen', () => {
  assert.equal(overlayModel({ connected: true, state: 'idle', levels: GAME_LEVELS, choice: 'island_03' }).card.choices, null);
  assert.equal(endChoices({ levels: GAME_LEVELS, endChoice: 'island_03', connected: true }), null);
  assert.equal(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], result: { winner: 0, reason: 'base' }, levels: GAME_LEVELS, endChoice: 'island_03' }).card.choices, null);
});

test('the end screen\'s level choice: the current level pressed; greyed once asked, once decided, or offline', () => {
  const open = endChoices({ levels: LEVELS, endChoice: 'island_02', connected: true });
  assert.deepEqual(open.map((c) => [c.label, c.selected, c.disabled]), [['Large', false, false], ['Small', true, false], ['Tiny', false, false]]);
  assert.ok(endChoices({ levels: LEVELS, endChoice: 'island_03', endLocked: true, connected: true }).every((c) => c.disabled), 'decided by the other player');
  assert.ok(endChoices({ levels: LEVELS, endChoice: 'island_03', asked: true, connected: true }).every((c) => c.disabled), 'asked');
  assert.ok(endChoices({ levels: LEVELS, endChoice: 'island_03', connected: false }).every((c) => c.disabled), 'offline');
  assert.equal(endChoices({ levels: [] }), null);
  // the overlay's own end card (no Task 7 HUD) carries it under [Rematch]
  const card = overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, true], result: { winner: 0, reason: 'base' }, levels: LEVELS, endChoice: 'island_03', endLocked: true }).card;
  assert.equal(card.button.label, 'Rematch');
  assert.deepEqual(card.choices.map((c) => [c.name, c.selected, c.disabled]), [['island_01', false, true], ['island_02', false, true], ['island_03', true, true]]);
});

test('the lobby overlay: Play, waiting, match in progress, hidden while playing, the end screen', () => {
  const connecting = overlayModel({ connected: false, state: null });
  assert.equal(connecting.card.button.disabled, true);
  const idle = overlayModel({ connected: true, state: 'idle' });
  assert.deepEqual(idle.card.button, { label: 'Enter the arena', action: 'play', disabled: false });
  assert.equal(overlayModel({ connected: true, state: 'idle', joining: true }).card.button.disabled, true);
  assert.deepEqual(idle.card.button2, { label: 'Play the computer', action: 'playBot', disabled: false });
  assert.equal(overlayModel({ connected: true, state: 'idle', joining: true }).card.button2.disabled, true);
  assert.equal(overlayModel({ connected: true, state: 'waiting', side: 0 }).card.button2, undefined);
  assert.match(overlayModel({ connected: true, state: 'waiting', side: 0 }).card.text, /Finding you an opponent/);
  const full = overlayModel({ connected: true, state: 'full' });
  assert.equal(full.card, null, 'a third visitor keeps viewing the island');
  assert.equal(full.banner, 'On air');
  assert.deepEqual(overlayModel({ connected: true, state: 'playing', side: 1 }), { card: null, banner: null });
  assert.match(overlayModel({ connected: false, state: 'playing', side: 1 }).banner, /Lost the signal/);

  // ended, without Task 7's HUD: a card of its own with [Rematch]
  const end = overlayModel({ connected: true, state: 'ended', side: 1, rematch: [false, false], result: { winner: 1, reason: 'base' } });
  assert.equal(end.card.title, 'A winner!');
  assert.deepEqual(end.card.button, { label: 'Rematch', action: 'rematch', disabled: false });
  const asked = overlayModel({ connected: true, state: 'ended', side: 1, rematch: [false, true], result: { winner: 0, reason: 'base' } });
  assert.equal(asked.card.title, 'Knocked out');
  assert.equal(asked.card.button.disabled, true);
  assert.match(asked.card.text, /Waiting for the other team/);
  // with Task 7's HUD: its end screen, only a banner once asked
  assert.deepEqual(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], endHud: true }), { card: null, banner: null });
  assert.match(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [true, false], endHud: true }).banner, /Waiting/);

  assert.equal(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], result: null }).card.title, '', 'no "Draw" before the result is known');
  assert.equal(resultTitle({ winner: null, reason: 'draw' }, 0), 'Nobody wins tonight');
  assert.equal(resultTitle(null, 0), 'Nobody wins tonight');
});

// A stand-in for Task 7's createMatchHud (feat/gameplay-demo src/ui/match_hud.js) as it behaves:
// the end screen hides only through update() with no result, and update() remembers the result
// it last showed, writing the DOM only when that changes.
function fakeMatchHud() {
  const button = { textContent: 'Rematch', disabled: false };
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
  assert.deepEqual(overlayModel({ ...lobby, endHud: true }).card.button, { label: 'Enter the arena', action: 'play', disabled: false });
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

test("Task 7's [Rematch] reads Waiting… once asked, is disabled while the connection is lost, and resets", () => {
  const hud = fakeMatchHud();
  syncMatchHud(hud, { seated: true, state: 'ended', side: 1, rematch: [false, false], connected: true });
  assert.deepEqual({ ...hud.button }, { textContent: 'Rematch', disabled: false });
  syncMatchHud(hud, { seated: true, state: 'ended', side: 1, rematch: [false, true], connected: true });
  assert.deepEqual({ ...hud.button }, { textContent: 'Waiting…', disabled: true });
  syncMatchHud(hud, { seated: true, state: 'playing', side: 1, rematch: null, connected: true }); // the rematch began
  assert.deepEqual({ ...hud.button }, { textContent: 'Rematch', disabled: false });
  syncMatchHud(hud, { seated: true, state: 'ended', side: 1, rematch: [true, false], connected: false });
  assert.deepEqual({ ...hud.button }, { textContent: 'Rematch', disabled: true }, 'the other asked; this one is offline');
});

test('the level choice under [Play]: Large / Small / Tiny while the level is open; hidden once set; "Building the arena…"', () => {
  const s = { connected: true, state: 'idle', levels: LEVELS, choice: 'island_02' };
  const open = overlayModel(s);
  assert.deepEqual(open.card.choices, [
    { name: 'island_01', label: 'Large', selected: false, disabled: false },
    { name: 'island_02', label: 'Small', selected: true, disabled: false },
    { name: 'island_03', label: 'Tiny', selected: false, disabled: false },
  ]);
  assert.deepEqual(open.card.button, { label: 'Enter the arena', action: 'play', disabled: false });
  assert.ok(overlayModel({ ...s, joining: true }).card.choices.every((c) => c.disabled), 'greyed while joining');
  assert.ok(overlayModel({ ...s, connected: false }).card.choices.every((c) => c.disabled), 'greyed while reconnecting');
  const joiner = overlayModel({ ...s, locked: true });
  assert.equal(joiner.card.choices, null, 'a joiner plays the match\'s level: no choice');
  assert.equal(joiner.card.button.disabled, false, 'but [Play] stays');
  assert.equal(overlayModel({ ...s, state: 'waiting', side: 0 }).card.choices, undefined, 'none while waiting');
  assert.deepEqual(overlayModel({ ...s, state: 'playing', side: 0 }), { card: null, banner: null });
  const loading = overlayModel({ ...s, locked: true, loading: true });
  assert.deepEqual(loading, { card: { title: 'Team Tanky', text: 'Building the arena…', button: null }, banner: null });
  assert.equal(overlayModel({ ...s, state: 'playing', side: 1, loading: true }).card.text, 'Building the arena…');
});

test('the waiting card carries a quiet progress mark and today\'s text, nothing about who or when', () => {
  const waiting = overlayModel({ connected: true, state: 'waiting', side: 0 });
  assert.equal(waiting.card.wait, true);
  assert.equal(waiting.card.text, 'Finding you an opponent… the crowd is restless.');
  assert.ok(!/computer|bot|second|minute|soon/i.test(JSON.stringify(waiting)), JSON.stringify(waiting));
  assert.notEqual(overlayModel({ connected: false, state: 'waiting', side: 0 }).card.wait, true, 'not while reconnecting');
  assert.notEqual(overlayModel({ connected: true, state: 'idle' }).card.wait, true);
});

test('a page reloaded mid-match announces nothing: the lobby\'s hide call leaves the moments model unprimed', async () => {
  const { createMoments } = await import('../src/ui/moments.js');
  const model = createMoments();
  const hud = { element: {}, endElement: null, update: (a) => model.update(a.time, a.side, a.result) };
  syncMatchHud(hud, { seated: false, state: null, side: null, connected: false }); // page load, before the welcome
  // the full state of a match in its last minute, 
  const s = model.update(570, 0, null);
  assert.equal(s.line, null, 'no "One minute left" for what happened before');
  assert.equal(s.banner, false);
});
