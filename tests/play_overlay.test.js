import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { endChoices, islandCards, matchLength, overlayModel, resultTitle, syncMatchHud } from '../src/ui/play_overlay.js';
import { DEFAULT_LEVEL, LEVELS as GAME_LEVELS, levelPicture } from '../src/net/levels.js';
import { afterLeave, leaveRowModel, LEAVE_TEXT } from '../src/ui/leave_match.js';

// The overlay's choice row is generic: it shows for two or more levels. The game lists one (Tiny).
const LEVELS = [{ name: 'island_01', label: 'Large' }, { name: 'island_02', label: 'Small' }, { name: 'island_03', label: 'Tiny' }];
const NAMED = [{ name: 'island_03', label: 'Tiny', title: 'Tableland', blurb: 'Short drives.' }];

const ONE = GAME_LEVELS.slice(0, 1);

test('a game with one level (Tableland, Tiny): one island card, presented, no choice; none on the end screen', () => {
  const start = overlayModel({ connected: true, state: 'idle', levels: ONE, choice: 'island_03' }).start;
  assert.equal(start.pick, false, 'one island is not a choice');
  assert.equal(start.cards.length, 1);
  assert.deepEqual(start.cards[0], {
    name: 'island_03', title: 'Tableland', size: 'Tiny', blurb: GAME_LEVELS[0].blurb, length: 'Up to 15 min',
    picture: 'assets/levels/island_03.jpg', selected: false, disabled: false,
  });
  assert.equal(start.note, null, 'nobody has chosen yet: no "This match is on…"');
  assert.equal(endChoices({ levels: ONE, endChoice: 'island_03', connected: true }), null);
  assert.equal(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], result: { winner: 0, reason: 'base' }, levels: ONE, endChoice: 'island_03' }).card.choices, null);
});

test('the live start screen: a choice of Tableland and the temporary test island (#222), Tableland pressed', () => {
  const start = overlayModel({ connected: true, state: 'idle', levels: GAME_LEVELS, choice: DEFAULT_LEVEL }).start;
  assert.equal(start.pick, true);
  assert.deepEqual(start.cards.map((c) => [c.name, c.title, c.size, c.selected]), [['island_03', 'Tableland', 'Tiny', true], ['island_04', 'Island 04', 'Test', false]]);
});

test('every live level has a proper name, its size as a note, a line about the match and a picture', () => {
  for (const l of GAME_LEVELS) {
    assert.ok(l.title && l.title !== l.label, l.name);
    assert.ok(l.label && l.blurb, l.name);
    assert.equal(levelPicture(l.name), `assets/levels/${l.name}.jpg`);
    assert.ok(fs.existsSync(new URL(`../${levelPicture(l.name)}`, import.meta.url)), `the picture of ${l.name} (tools/level_pictures.mjs)`);
  }
  assert.equal(matchLength(900), 'Up to 15 min');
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
  assert.equal(card.button.label, 'Fight again');
  assert.deepEqual(card.choices.map((c) => [c.name, c.selected, c.disabled]), [['island_01', false, true], ['island_02', false, true], ['island_03', true, true]]);
});

test('the lobby overlay: the start screen (connecting, idle, joining, waiting, on air), hidden while playing, the end screen', () => {
  const connecting = overlayModel({ connected: false, state: null, levels: LEVELS, choice: 'island_02' });
  assert.equal(connecting.card, null);
  assert.equal(connecting.start.status, 'Tuning in…');
  assert.equal(connecting.start.button.disabled, true);
  assert.equal(connecting.start.button2.disabled, true);
  assert.ok(connecting.start.cards.every((c) => c.disabled), 'cards greyed until the server answers');
  const idle = overlayModel({ connected: true, state: 'idle' });
  assert.deepEqual(idle.start.button, { label: 'Into battle', action: 'play', disabled: false });
  assert.deepEqual(idle.start.button2, { label: 'Fight the AI', action: 'playBot', disabled: false });
  assert.equal(idle.start.links, true, 'How to play and Settings under the buttons');
  assert.equal(idle.start.status, '');
  const joining = overlayModel({ connected: true, state: 'idle', joining: true });
  assert.equal(joining.start.button.disabled, true);
  assert.equal(joining.start.button2.disabled, true);
  assert.equal(joining.start.status, 'Taking your seat…');
  const reconnecting = overlayModel({ connected: false, state: 'idle' });
  assert.match(reconnecting.start.status, /Lost the signal/);
  assert.equal(reconnecting.start.button.disabled, true);
  const waiting = overlayModel({ connected: true, state: 'waiting', side: 0 });
  assert.equal(waiting.start.button, null);
  assert.equal(waiting.start.button2, null);
  assert.match(waiting.start.status, /Finding you an opponent/);
  const full = overlayModel({ connected: true, state: 'full', levels: LEVELS, matchLevel: 'island_01' });
  assert.equal(full.card, null);
  assert.equal(full.banner, null);
  assert.equal(full.start.status, 'On air');
  assert.equal(full.start.live, true, 'the live dot');
  assert.equal(full.start.button, null, 'a third visitor only watches');
  assert.equal(full.start.note, 'A match is on Large. Look around.');
  assert.deepEqual(overlayModel({ connected: true, state: 'playing', side: 1 }), { card: null, start: null, banner: null });
  assert.match(overlayModel({ connected: false, state: 'playing', side: 1 }).banner, /Lost the signal/);

  // ended, without Task 7's HUD: a card of its own with [Rematch]
  const end = overlayModel({ connected: true, state: 'ended', side: 1, rematch: [false, false], result: { winner: 1, reason: 'base' } });
  assert.equal(end.start, null);
  assert.equal(end.card.title, 'Victory');
  assert.deepEqual(end.card.button, { label: 'Fight again', action: 'rematch', disabled: false });
  const asked = overlayModel({ connected: true, state: 'ended', side: 1, rematch: [false, true], result: { winner: 0, reason: 'base' } });
  assert.equal(asked.card.title, 'Defeat');
  assert.equal(asked.card.button.disabled, true);
  assert.match(asked.card.text, /Waiting for the other team/);
  // with Task 7's HUD: its end screen, only a banner once asked
  assert.deepEqual(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], endHud: true }), { card: null, start: null, banner: null });
  assert.match(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [true, false], endHud: true }).banner, /Waiting/);

  assert.equal(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], result: null }).card.title, '', 'no "Stalemate" before the result is known');
  assert.equal(resultTitle({ winner: null, reason: 'draw' }, 0), 'Stalemate');
  assert.equal(resultTitle(null, 0), 'Stalemate');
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
  assert.deepEqual(overlayModel({ ...lobby, endHud: true }).start.button, { label: 'Into battle', action: 'play', disabled: false });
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

test('the island cards: a choice of two or three while the island is open; the match\'s island once it is set', () => {
  const s = { connected: true, state: 'idle', levels: LEVELS, choice: 'island_02' };
  const open = overlayModel(s).start;
  assert.equal(open.pick, true);
  assert.deepEqual(open.cards.map((c) => [c.name, c.title, c.selected, c.disabled]), [
    ['island_01', 'Large', false, false], ['island_02', 'Small', true, false], ['island_03', 'Tiny', false, false],
  ]);
  assert.equal(open.cards[0].size, null, 'no proper name: the size is the name, no note');
  assert.equal(overlayModel({ ...s, levels: LEVELS.slice(0, 2) }).start.cards.length, 2);
  assert.ok(overlayModel({ ...s, joining: true }).start.cards.every((c) => c.disabled), 'greyed while joining');
  assert.ok(overlayModel({ ...s, connected: false }).start.cards.every((c) => c.disabled), 'greyed while reconnecting');
  // the second player: the island was chosen by the first; shown, named, not changeable
  const joiner = overlayModel({ ...s, locked: true, matchLevel: 'island_03' }).start;
  assert.equal(joiner.pick, false, 'no choice');
  assert.deepEqual(joiner.cards.map((c) => c.name), ['island_03'], 'only the match\'s island');
  assert.equal(joiner.note, 'This match is on Tiny.');
  assert.equal(joiner.button.disabled, false, '[Play] stays');
  const named = overlayModel({ ...s, levels: NAMED, locked: true, matchLevel: 'island_03' }).start;
  assert.equal(named.note, 'This match is on Tableland.');
  assert.equal(named.cards[0].size, 'Tiny');
  const waiting = overlayModel({ ...s, state: 'waiting', side: 0, matchLevel: 'island_01' }).start;
  assert.equal(waiting.pick, false);
  assert.deepEqual(waiting.cards.map((c) => c.name), ['island_01']);
  assert.equal(waiting.note, 'This match is on Large.');
  assert.deepEqual(overlayModel({ ...s, state: 'playing', side: 0 }), { card: null, start: null, banner: null });
  const loading = overlayModel({ ...s, loading: true }).start;
  assert.equal(loading.status, 'Building the arena…');
  assert.equal(loading.button, null);
  assert.ok(loading.cards.every((c) => c.disabled));
  assert.equal(overlayModel({ ...s, state: 'playing', side: 1, loading: true }).start.status, 'Building the arena…');
  assert.deepEqual(islandCards({ levels: [] }), { pick: false, cards: [], note: null });
});

test('the waiting card carries a quiet progress mark and today\'s text, nothing about who or when', () => {
  const waiting = overlayModel({ connected: true, state: 'waiting', side: 0 });
  assert.equal(waiting.start.wait, true);
  assert.equal(waiting.start.status, 'Finding you an opponent… the crowd is restless.');
  assert.ok(!/computer|bot|second|minute|soon/i.test(JSON.stringify(waiting)), JSON.stringify(waiting));
  assert.notEqual(overlayModel({ connected: false, state: 'waiting', side: 0 }).start.wait, true, 'not while reconnecting');
  assert.notEqual(overlayModel({ connected: true, state: 'idle' }).start.wait, true);
});

test('Leave match in the settings sheet: only with a seat, and it asks first', () => {
  assert.equal(leaveRowModel({ seated: false }).hidden, true, 'a visitor has nothing to leave');
  assert.deepEqual(leaveRowModel({ seated: true }), { hidden: false, asking: false, label: 'Leave match', failed: false });
  assert.deepEqual(leaveRowModel({ seated: true, asking: true }), { hidden: false, asking: true, label: LEAVE_TEXT.ask, failed: false });
  assert.equal(leaveRowModel({ seated: true, asking: true, failed: true }).failed, true, 'offline: it says so and stays');
  assert.equal(leaveRowModel({ seated: false, asking: true }).asking, false);
  // after [Leave]: sent closes the sheet; offline keeps the question and says so; a seat already gone is no failure
  assert.deepEqual(afterLeave('sent'), { asking: false, failed: false, close: true });
  assert.deepEqual(afterLeave('offline'), { asking: true, failed: true, close: false });
  assert.deepEqual(afterLeave('not-seated'), { asking: false, failed: false, close: false });
  assert.equal(leaveRowModel({ seated: false, ...afterLeave('not-seated') }).hidden, true);
});

test('the start screen: brand B\'s voice, the level line, and a key art picture at random from the pool', async () => {
  const { KEY_ART, pickKeyArt, levelLine, START_BACKDROP, TAGLINE } = await import('../src/ui/play_overlay.js');
  assert.ok(START_BACKDROP === 'art' || START_BACKDROP === 'island');
  assert.equal(TAGLINE, 'Steel, smoke and one island.');
  assert.equal(KEY_ART.length, 5);
  for (const p of KEY_ART) assert.ok(fs.existsSync(new URL(`../${p}`, import.meta.url)), p);
  assert.equal(pickKeyArt(() => 0), KEY_ART[0]);
  assert.equal(pickKeyArt(() => 0.999), KEY_ART[4]);
  assert.notEqual(pickKeyArt(() => 0, KEY_ART[0]), KEY_ART[0], 'not the same picture twice in a row');
  assert.equal(pickKeyArt(() => 0.5, 'x', ['only']), 'only');
  const idle = overlayModel({ connected: true, state: 'idle', levels: GAME_LEVELS, choice: 'island_03' }).start;
  assert.equal(idle.view, 'menu');
  assert.equal(levelLine(idle.cards[0]), 'Tableland · 1 v 1 · Up to 15 min');
  assert.equal(levelLine(null), '');
  assert.equal(overlayModel({ connected: true, state: null }).start.view, 'menu', 'connecting: the menu, greyed');
  assert.equal(overlayModel({ connected: true, state: 'idle', loading: true }).start.view, 'menu');
  assert.equal(overlayModel({ connected: true, state: 'waiting', side: 0 }).start.view, 'waiting', 'the island shows behind the waiting card');
  assert.equal(overlayModel({ connected: true, state: 'full' }).start.view, 'watch', 'a third visitor looks around the island');
});

test('held (the app\'s live update: a broken server bundle, or "Updating…"): Enter the arena and Play the computer greyed while idle', () => {
  const held = overlayModel({ connected: true, state: 'idle', levels: GAME_LEVELS, choice: 'island_03', held: true }).start;
  assert.equal(held.button.disabled, true);
  assert.equal(held.button2.disabled, true);
  assert.equal(held.status, '');
  const free = overlayModel({ connected: true, state: 'idle', levels: GAME_LEVELS, choice: 'island_03' }).start;
  assert.equal(free.button.disabled, false, 'held defaults to false: the browser game is as before');
});
