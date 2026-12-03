import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overlayModel, resultTitle } from '../src/ui/play_overlay.js';

test('the lobby overlay: Play, waiting, match in progress, hidden while playing, the end screen', () => {
  const connecting = overlayModel({ connected: false, state: null });
  assert.equal(connecting.card.button.disabled, true);
  const idle = overlayModel({ connected: true, state: 'idle' });
  assert.deepEqual(idle.card.button, { label: 'Play', action: 'play', disabled: false });
  assert.equal(overlayModel({ connected: true, state: 'idle', joining: true }).card.button.disabled, true);
  assert.match(overlayModel({ connected: true, state: 'waiting', side: 0 }).card.text, /Waiting for the other player/);
  const full = overlayModel({ connected: true, state: 'full' });
  assert.equal(full.card, null, 'a third visitor keeps viewing the island');
  assert.equal(full.banner, 'Match in progress');
  assert.deepEqual(overlayModel({ connected: true, state: 'playing', side: 1 }), { card: null, banner: null });
  assert.match(overlayModel({ connected: false, state: 'playing', side: 1 }).banner, /Reconnecting/);

  // ended, without Task 7's HUD: a card of its own with [Rematch]
  const end = overlayModel({ connected: true, state: 'ended', side: 1, rematch: [false, false], result: { winner: 1, reason: 'eliminated' } });
  assert.equal(end.card.title, 'You win');
  assert.deepEqual(end.card.button, { label: 'Rematch', action: 'rematch', disabled: false });
  const asked = overlayModel({ connected: true, state: 'ended', side: 1, rematch: [false, true], result: { winner: 0, reason: 'plateau' } });
  assert.equal(asked.card.title, 'You lose');
  assert.equal(asked.card.button.disabled, true);
  assert.match(asked.card.text, /Waiting for the other player/);
  // with Task 7's HUD: its end screen, only a banner once asked
  assert.deepEqual(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], endHud: true }), { card: null, banner: null });
  assert.match(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [true, false], endHud: true }).banner, /Waiting/);

  assert.equal(overlayModel({ connected: true, state: 'ended', side: 0, rematch: [false, false], result: null }).card.title, '', 'no "Draw" before the result is known');
  assert.equal(resultTitle({ winner: null, reason: 'draw' }, 0), 'Draw');
  assert.equal(resultTitle(null, 0), 'Draw');
});
