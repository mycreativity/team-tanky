// The emotes on the page (#503): the clips keep to their rules, the service sends and shows, the end card counts, and the Tour of Duty tells of them. The server: emotes_server.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CLIPS, CLIP_MS, HIT_MS } from '../src/ui/emote_clips.js';
import { PARTS, SCALE } from '../src/ui/emote_parts.js';
import { createEmotes, framesOf } from '../src/ui/emotes.js';
import { EMOTES, EMOTE_EVERY, knowsEmote, stopOfEmote } from '../src/journey/data/emotes.js';
import { createEmoteService } from '../src/journey/emotes.js';
import { createFakeLink } from '../src/journey/debug/fake_link.js';
import { COUNT_MS, countOf } from '../src/journey/screens/result/model.js';
import { newsView, pagesOf, pageView, plan, underOf } from '../src/journey/screens/road/model.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { STOPS } from '../src/journey/data/road.js';

const C = catalogOf();
/** The opacity of `frames` at `ms`, as the browser would have it (linear between two is near enough). */
function opacityAt(frames, ms) {
  const at = ms / CLIP_MS, i = Math.max(1, frames.findIndex((f) => f.offset >= at)), a = frames[i - 1], b = frames[i];
  return a.opacity + (b.opacity - a.opacity) * (b.offset > a.offset ? Math.min(1, (at - a.offset) / (b.offset - a.offset)) : 1);
}

test('every emote has a clip, a still, its parts and a sound; the parts lie in the picture', () => {
  assert.deepEqual(Object.keys(CLIPS).sort(), EMOTES.map((e) => e.id).sort());
  const sounds = JSON.parse(fs.readFileSync('assets/audio/manifest.json', 'utf8'));
  for (const { id } of EMOTES) {
    assert.ok(fs.statSync(`assets/ui/emotes/${id}.webp`).size < 25000, id);
    const s = JSON.stringify(sounds).includes(`"emote_${id}"`);
    assert.ok(s && fs.existsSync(`assets/audio/emote_${id}_a1.m4a`), `the sound of ${id}`);
    for (const l of CLIPS[id].layers) assert.ok(PARTS[l.part], `${id}: ${l.part}`);
  }
  assert.ok(SCALE > 0 && fs.statSync('assets/ui/emotes/parts.webp').size < 250000);
});

test('only transform and opacity move; it stands within 0.3 s, holds, and is gone within 2.5 s', () => {
  assert.ok(CLIP_MS <= 2500 && HIT_MS <= 300);
  for (const [id, clip] of Object.entries(CLIPS)) {
    const layers = clip.layers.map((l) => ({ ...l, frames: framesOf(l.keys, 1, l.flip) }));
    for (const { frames } of layers) for (const f of frames) assert.deepEqual(Object.keys(f).sort(), ['easing', 'offset', 'opacity', 'transform']);
    for (const { frames, part } of layers) assert.ok(frames.every((f, i) => i === 0 || f.offset >= frames[i - 1].offset), `${id} ${part}: in order`);
    const seen = (ms) => layers.filter((l) => opacityAt(l.frames, ms) > 0.9).length;
    assert.ok(seen(HIT_MS) >= 2, `${id} has hit at ${HIT_MS} ms`);
    for (const ms of [500, 1000, 1500, 1900]) assert.ok(seen(ms) >= 1, `${id} holds at ${ms} ms`);
    for (const { frames, part, in: group } of layers) assert.equal(group ? framesOf(clip.groups[group], 1).at(-1).opacity : frames.at(-1).opacity, 0, `${id} ${part} is gone at the end`);
    assert.ok(clip.still > 0 && clip.still < 2000);
  }
});

test('the pictures are read and decoded once, and a failed read is tried again', async () => {
  let reads = 0, fail = true;
  const art = createEmotes({ doc: {}, fetch: async () => { reads++; return { ok: !fail, status: 503, blob: async () => 'blob' }; }, decode: async () => ({}) });
  const { warn } = console; console.warn = () => {};
  assert.equal(await art.load(), false);
  console.warn = warn;
  assert.equal(art.play({}, 'skull'), null, 'nothing to show, and no error');
  fail = false;
  assert.deepEqual(await Promise.all([art.load(), art.load()]), [true, true]);
  await art.load();
  assert.equal(reads, 2);
});

function page({ wants = true, emotes = ['salute', 'locked'] } = {}) {
  const link = createFakeLink(), sent = [], timers = [];
  link.emote = (id) => { sent.push(id); return true; };
  const env = { wants, link, sent, timers, played: [], store: { get: () => ({ player: { emotes } }) } };
  env.s = createEmoteService({ link, store: env.store, art: { load: async () => true, play: (box, id, o) => { env.played.push([box, id, o.still]); return {}; } }, wants: () => env.wants, calm: () => !!env.calm,
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clearTimeout: (n) => { if (n) timers[n - 1] = null; } });
  env.run = () => { const t = timers.findLast(Boolean); timers.length = 0; t[0](); return t[1]; };
  return env;
}

test('the page sends only what the player has, one at a time, and plays its own when the server says so', () => {
  const env = page(), { s } = env, seen = [], ready = [];
  s.onShow((m) => { seen.push(m.id); return true; });
  s.onReady((on) => ready.push(on));
  assert.equal(s.send('skull'), false);
  assert.equal(s.send('locked'), true);
  assert.equal(s.send('salute'), false, 'the first is still on its way');
  assert.deepEqual([env.sent, seen, ready], [['locked'], [], [false]]);
  env.link.say('emote', { battle: 'b', mine: true, id: 'locked' });
  assert.deepEqual([seen, s.ready], [['locked'], false]);
  assert.equal(env.run(), EMOTE_EVERY * 1000);
  assert.deepEqual([s.ready, ready], [true, [false, true]]);
  s.send('salute');
  assert.ok(env.run() < 2000, 'no answer: the button works again');
  assert.equal(s.ready, true);
});

test("the opponent's emotes can be switched off, yours stay; the end card is asked before the battle under it", () => {
  const env = page(), { s } = env, battle = [], card = [];
  s.onShow((m) => { battle.push(m.id); return true; });
  const off = s.onShow((m) => { if (m.battle !== 'b') return false; card.push(m.id); return true; });
  env.link.say('emote', { battle: 'b', mine: false, id: 'salute' });
  env.link.say('emote', { battle: 'c', mine: false, id: 'skull' });
  env.link.say('emote', { battle: 'b', mine: false, id: 'later_one' });
  assert.deepEqual([card, battle, s.ready], [['salute'], ['skull'], true]);
  env.wants = false;
  env.link.say('emote', { battle: 'b', mine: false, id: 'salute' });
  env.link.say('emote', { battle: 'b', mine: true, id: 'salute' });
  assert.deepEqual(card, ['salute', 'salute'], 'only your own');
  off();
  env.link.say('emote', { battle: 'b', mine: true, id: 'locked' });
  assert.deepEqual(battle, ['skull', 'locked']);
  env.calm = true;
  s.play('box', 'skull');
  assert.deepEqual(env.played, [['box', 'skull', true]], 'reduced motion: the still');
});

test('J09h: both buttons count 3, 2, 1 and work; not for who is gone, nor without the battlefield', () => {
  assert.equal(COUNT_MS, 3000);
  assert.deepEqual([0, 1, 999, 1001, 2001, 2999, 3000, 9000].map((ms) => countOf(500, 500 + ms)), [3, 3, 3, 2, 1, 1, 0, 0]);
  assert.deepEqual(['wants', 'asked', 'gone', 'silent', 'off'].map((s) => countOf(500, 600, s)), [3, 3, 0, 0, 0]);
  assert.equal(countOf(null, 600), 0);
});

test('the Tour of Duty: an emote has a stop, a page that plays it, and its news on one screen', () => {
  const at = (rp) => plan(C, { rp, rank: 1, emotes: [] }), stop = (p, id) => p.items.find((i) => i.key === stopOfEmote(id));
  assert.equal(underOf(stop(at(0), 'locked')), 'Locked on emote');
  const p = at(5000), page = pagesOf(p).find((q) => q.gift.id === 'skull'), v = pageView(page, p, { loadout: [] }, C.stops);
  assert.deepEqual([v.type, v.name, v.yours, v.button], ['Emote', 'Iron skull', 'Yours', { label: 'Play it', play: 'skull' }]);
  const far = at(200), w = pageView(pagesOf(far).find((q) => q.gift.id === 'skull'), far, { loadout: [] }, C.stops);
  assert.deepEqual([w.yours, w.button, w.or, w.toGo], [null, null, null, STOPS.find((s) => s.id === 'iron-skull').points - 200]);
  assert.deepEqual(newsView({ parts: 0, units: [], stickers: [], camos: [], emotes: ['locked', 'crushed'] }).big.map((g) => g.id), ['locked', 'crushed']);
  assert.deepEqual([knowsEmote(0, 'salute'), knowsEmote(4, 'skull'), knowsEmote(4, 'none')], [false, true, false]);
});

test('a battle taken up again without a search (J03f) loads the emotes too', async () => {
  (await import('node:module')).register('./helpers/three_loader.mjs', import.meta.url);
  const { createHost } = await import('../src/journey/host.js');
  let loads = 0;
  const host = createHost({ canvas: {}, page: { quality: {} }, renderer: {}, audio: {}, emotes: { load: () => { loads++; } }, load: async () => ({ startBattle: async () => ({}) }) });
  await host.start(); // trip.js rejoin(): no preload() before it
  assert.equal(loads, 1);
  delete globalThis.wolframHost; delete globalThis.tankyHost;
});

test('the tap beside the open choice only closes it; the next one is for the map again', async () => {
  const { createEmoteBar } = await import('../src/ui/emote_bar.js');
  const downs = [];
  const el = () => {
    const on = {}, e = { children: [], dataset: {}, style: { setProperty() {} }, classList: { toggle() {}, add() {} }, setAttribute() {}, toggleAttribute() {},
      append(...c) { e.children.push(...c); }, remove() {}, contains: (t) => t === e, addEventListener: (type, fn) => { on[type] = fn; }, click: () => on.click?.({}),
      getBoundingClientRect: () => ({ left: 0, right: 0 }), querySelector: () => el() };
    return e;
  };
  const made = [];
  const doc = { body: el(), createElement: () => { const e = el(); made.push(e); return e; }, createElementNS: () => el(), addEventListener: (type, fn) => { if (type === 'pointerdown') downs.push(fn); }, removeEventListener() {}, querySelector: () => null };
  globalThis.Image = class {};
  const emotes = { owned: () => ['salute'], ready: true, onReady() {}, onShow() {}, send() {} };
  const bar = createEmoteBar({ hud: el(), emotes, doc });
  const open = made.find((e) => e.className === 'emote-open');
  const down = (target) => { for (const fn of downs) fn({ target }); };
  const map = el();
  down(map);
  assert.equal(bar.swallows(), false, 'nothing open');
  open.click();
  down(map);
  assert.equal(bar.swallows(), true);
  assert.equal(bar.swallows(), false, 'once');
  open.click();
  down(map); // a drag: no tap is asked about
  down(map);
  assert.equal(bar.swallows(), false, 'the touch after it is the map\'s');
  delete globalThis.Image;
});
