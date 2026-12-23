// Your look in the battle (#275): the look data (camo tones, the stickers' atlas cells), the clash rule of #124 (src/journey/data/looks.js
// battleLooks) over every pair, and the messages: both seats of a journey battle get the same `looks` in every full state, after the rule.
import './helpers/old_opening.js'; // tanks from the start, as journey_battles.test.js
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { testDb } from './helpers/db.js';
import { COUNTDOWN_MS } from '../server/journey/manager.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createBot } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION, encodeFull } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { CAMOS, NEW_CAMOS, CAMO_SHAPES, STICKERS, camoOf, CLASH, CLEAR, battleLooks, camoDistance, fileNumber, knownLook, lookMet, stickerCells } from '../src/journey/data/looks.js';
import { PROGRESS } from '../src/journey/data/progress.js';
import { STICKER_GRID } from '../src/ui/logos.js';
import { register } from 'node:module';

register('./helpers/three_loader.mjs', import.meta.url); // three from its own folder, as tests/tank_view.test.js
const { lookFor, applyLooks } = await import('../src/render/battle_looks.js');
const { sideLooks } = await import('../src/render/tank_view.js');

const level = fixtureLevel();
const nav = buildNavGrid(level);
const tokenOf = (name) => `secret_token_of_${name.toLowerCase()}_`.padEnd(24, 'x');
const last = (c, type) => c.got.findLast((m) => m.type === type);

test('the look data: three tones per camo, two cells per sticker in an atlas that holds them all', async () => {
  for (const c of CAMOS) {
    assert.equal(c.tones.length, 3, c.id);
    for (const t of c.tones) assert.match(t, /^#[0-9a-f]{6}$/, c.id);
  }
  const cells = STICKERS.map((s) => stickerCells(s.id));
  const all = cells.flatMap((c) => [c.colour, c.mono]);
  assert.equal(new Set(all).size, 2 * STICKERS.length, 'every cell is one sticker\'s');
  assert.ok(Math.max(...all) < STICKER_GRID[0] * STICKER_GRID[1]);
  for (const s of STICKERS) for (const kind of ['patch', 'stencil']) assert.ok(fs.existsSync(new URL(`../art/insignia/img/${kind}-${fileNumber(s)}.png`, import.meta.url)) || !fs.existsSync(new URL('../art/insignia/img', import.meta.url)), s.id); // #330
  assert.equal(stickerCells('no such sticker'), null);
  assert.deepEqual(knownLook({ sticker: 'no such', camo: 'plaid' }), { sticker: STICKERS[0].id, camo: CAMOS[0].id });
});

test('the clash rule: only the same camo or a near twin clashes; the camo shown instead is clearly different, the player\'s own first', async () => {
  const pairs = [];
  for (let i = 0; i < CAMOS.length; i++) for (let j = i + 1; j < CAMOS.length; j++) if (camoDistance(CAMOS[i].id, CAMOS[j].id) < CLASH) pairs.push(`${CAMOS[i].id}/${CAMOS[j].id}`);
  assert.ok(pairs.length >= 1 && pairs.length <= 6, `a handful of the ${CAMOS.length * (CAMOS.length - 1) / 2} pairs clash, not half: ${pairs}`);
  for (const a of CAMOS) for (const b of CAMOS) {
    const [one, two] = battleLooks([{ sticker: 'wolf', camo: a.id }, { sticker: 'wolf', camo: b.id }]);
    assert.deepEqual(one, { sticker: 'wolf', camo: a.id }, 'side 0 keeps its own');
    assert.equal(two.sticker, 'wolf', 'the same sticker is allowed');
    if (camoDistance(a.id, b.id) >= CLASH) { assert.deepEqual(two, { sticker: 'wolf', camo: b.id }, 'far enough apart: as it is, no mark'); continue; }
    assert.ok(camoDistance(one.camo, two.camo) >= CLEAR, `${a.id} / ${b.id} -> ${two.camo}: well over the line`);
    assert.equal(two.mark, true, 'a changed side gets the second cue');
    assert.deepEqual(two, battleLooks([{ camo: a.id, sticker: 'wolf' }, { camo: b.id, sticker: 'wolf' }])[1], 'the same every time');
    // one of its own when it has a clearly different one
    const own = CAMOS.filter((c) => camoDistance(c.id, a.id) >= CLEAR).map((c) => c.id).slice(-1);
    assert.equal(battleLooks([{ camo: a.id }, { camo: b.id, camos: [b.id, ...own] }])[1].camo, own[0], 'its own camo first');
    assert.ok(camoDistance(a.id, battleLooks([{ camo: a.id }, { camo: b.id, camos: [b.id] }])[1].camo) >= CLEAR, 'none of its own: the nearest clearly different one');
  }
  // every new player has woodland only: two of them still differ
  const [x, y] = battleLooks([{ sticker: 'anchor', camo: 'woodland' }, { sticker: 'anchor', camo: 'woodland' }]);
  assert.notEqual(x.camo, y.camo);
});

test('the camos of #472, not in the game yet: a name, number and known shape of their own, no twin of any other, and nobody can get one', () => {
  const all = [...CAMOS, ...NEW_CAMOS];
  for (const key of ['id', 'name', 'file']) assert.equal(new Set(all.map((c) => c[key])).size, all.length, key);
  for (const c of NEW_CAMOS) {
    assert.ok(CAMO_SHAPES.indexOf(c.shape) > 0, c.id);
    assert.equal(c.tones.length, 3, c.id);
    assert.equal(camoOf(c.id), c, 'the hangar and a battle can show it');
    assert.equal(c.get, undefined, 'no rule opens it');
    assert.ok(!STICKERS.some((s) => s.name === c.name), `${c.name}: also an insignia`);
    for (const o of all) if (o !== c) assert.ok(camoDistance(c.id, o.id) >= CLASH, `${c.id} / ${o.id}`);
  }
});

test('the second cue: a changed side\'s side plates show the side\'s own one-colour emblem; the colour sticker stays', async () => {
  const plain = lookFor({ sticker: 'wolf', camo: 'desert' }, 1), marked = lookFor({ sticker: 'wolf', camo: 'desert', mark: true }, 1);
  assert.equal(marked.colour, plain.colour);
  assert.equal(plain.mono, stickerCells('wolf').mono);
  assert.equal(marked.mono, stickerCells('mountain').mono, 'side 1\'s own emblem, the peak');
  assert.equal(lookFor({ sticker: 'wolf', camo: 'desert', mark: true }, 0).mono, stickerCells('anchor').mono);
});

test('looks are reset between battles: a battle without looks after one with them shows the sides\' own again', async () => {
  const load = async () => ({ isTexture: true });
  await applyLooks([{ sticker: 'wolf', camo: 'desert' }, { sticker: 'eagle', camo: 'snow' }], () => {}, load);
  assert.deepEqual(sideLooks().on, [true, true]);
  await applyLooks([{ sticker: 'anchor', camo: 'woodland' }, null], () => {}, load);
  assert.deepEqual(sideLooks().on, [true, false], 'the next battle\'s looks, not the last one\'s');
  assert.equal(sideLooks().sticker[0], stickerCells('anchor').colour);
  await applyLooks(null, () => {}, load);
  assert.deepEqual(sideLooks().on, [false, false], 'a battle without looks: as before');
});

async function setup(t) {
  const env = { t: 0, players: createPlayers(await testDb(t)) };
  env.journey = createJourney({
    players: env.players, now: () => env.t, random: mulberry32(5),
    send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: (lvl, opts = {}) => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1, ...opts }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', cap: 20 },
  });
  env.m = env.journey.battles;
  env.say = async (c, m) => { env.journey.take(c, JSON.stringify(m), '1.2.3.4'); await env.journey.settled(); };
  let id = 0;
  env.ask = async (c, what, args = {}) => { await env.say(c, { type: 'ask', id: ++id, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === id); };
  env.join = async (name, resume) => {
    const c = { got: [], name };
    await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: tokenOf(name), ...(resume && { resume }) });
    if (!c.got[0].player) await env.ask(c, 'player.create', { name });
    c.id = await env.players.idOf(tokenOf(name));
    return c;
  };
  env.pass = async (seconds) => { const end = env.t + seconds; while (env.t < end - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, end - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } };
  env.fight = async (a, b) => {
    for (const c of [a, b]) await env.ask(c, 'search.start', { vs: 'any' });
    const { battle } = last(a, 'found');
    for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle });
    await env.pass(COUNTDOWN_MS / 1000 + 0.1);
    return battle;
  };
  return env;
}

test('a journey battle: both seats get both looks, the same on both screens, after the clash rule; again after a reconnect', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  for (const c of [a, b]) await env.players.change(c.id, (p) => { p.stickers = [...p.stickers, 'wolf']; p.sticker = 'wolf'; }); // the same sticker, the same (start) camo
  const id = await env.fight(a, b);
  const fa = last(a, 'full'), fb = last(b, 'full');
  assert.ok(fa.looks && fb.looks, 'both fulls carry the looks');
  assert.deepEqual(fa.looks, fb.looks, 'the same on both screens');
  const side = { [last(a, 'found').side]: a, [last(b, 'found').side]: b };
  assert.deepEqual(fa.looks[0], { sticker: 'wolf', camo: 'woodland' }, 'side 0 as it chose');
  assert.equal(fa.looks[1].sticker, 'wolf');
  assert.notEqual(fa.looks[1].camo, 'woodland', 'side 1 shows another camo: the two can be told apart');
  assert.ok(camoDistance(fa.looks[0].camo, fa.looks[1].camo) >= CLEAR);
  assert.equal(fa.looks[1].mark, true);
  assert.equal((await env.players.read(side[1].id)).camo, 'woodland', 'what a player has does not change');
  // a look changed during the battle does not change the battle's
  await env.ask(a, 'look.set', { sticker: 'anchor' });
  await env.pass(1);
  env.journey.close(a);
  const back = await env.join('Marten');
  assert.equal((await env.ask(back, 'battle.back', { battle: id })).ok, true);
  await env.pass(0.5);
  assert.deepEqual(last(back, 'full').looks, fa.looks, 'a reconnect brings the same looks');
});

test('J07 (#279): `found` brings the looks the battle shows, after the clash rule, and a welcome while it runs brings them again', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'); // the same start camo: the clash rule changes side 1's
  const id = await env.fight(a, b);
  const full = last(a, 'full').looks;
  assert.deepEqual(last(a, 'found').looks, full, 'the found of one seat');
  assert.deepEqual(last(b, 'found').looks, full, 'and of the other');
  assert.equal(full[1].mark, true, 'the rule changed a camo, and J07 has the changed one');
  env.journey.close(a);
  const back = await env.join('Marten');
  assert.deepEqual(last(back, 'welcome').battle.looks, full, 'Running carries them (J03f, then J07 on the way back)');
  assert.equal(last(back, 'welcome').battle.id, id);
});

test('against the computer: its person\'s look goes into the battle too, with the same fields', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  await env.ask(a, 'search.start', { vs: 'computer' });
  const { battle, foe } = last(a, 'found');
  await env.ask(a, 'battle.ready', { battle });
  await env.pass(COUNTDOWN_MS / 1000 + 0.1);
  const { looks } = last(a, 'full'), mine = last(a, 'found').side;
  assert.equal(looks[mine].sticker, (await env.players.read(a.id)).sticker);
  assert.equal(looks[1 - mine].sticker, knownLook(foe).sticker);
});

test('the stand-in\'s look comes from what is open at its rank, never a locked one', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  for (let i = 0; i < 40; i++) {
    await env.ask(a, 'search.start', { vs: 'computer' });
    const { battle, foe } = last(a, 'found');
    assert.ok(foe.rank >= 1 && foe.rank <= PROGRESS.ranks.length);
    const sticker = STICKERS.find((l) => l.id === foe.sticker), camo = CAMOS.find((l) => l.id === foe.camo);
    assert.ok(sticker && lookMet(sticker, { rank: foe.rank }) && !('won' in sticker.get || 'battles' in sticker.get || 'destroyed' in sticker.get), `${foe.name} rank ${foe.rank}: ${foe.sticker}`);
    assert.ok(camo && lookMet(camo, { rank: foe.rank }) && (camo.get.start || camo.get.rank), `${foe.name} rank ${foe.rank}: ${foe.camo}`);
    await env.ask(a, 'battle.giveUp', { battle });
    for (const r of a.got.filter((m) => m.type === 'result')) await env.ask(a, 'result.seen', { battle: r.id });
    a.got.length = 0;
    await env.players.change(a.id, (p) => { p.rp += 400; }); // higher ranks too
  }
});

test('two battles after each other: the second carries its own looks, not the first one\'s', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  let id = await env.fight(a, b);
  const first = last(a, 'full').looks;
  await env.ask(a, 'battle.giveUp', { battle: id });
  for (const c of [a, b]) { for (const r of c.got.filter((m) => m.type === 'result')) await env.ask(c, 'result.seen', { battle: r.id }); c.got.length = 0; }
  for (const c of [a, b]) await env.players.change(c.id, (p) => { p.stickers = [...p.stickers, 'skull']; p.sticker = 'skull'; p.camos = [...p.camos, 'snow']; p.camo = 'snow'; });
  id = await env.fight(a, b);
  const second = last(a, 'full').looks;
  assert.notDeepEqual(second, first);
  assert.deepEqual(second.map((l) => l.sticker), ['skull', 'skull']);
  assert.equal(second[0].camo, 'snow');
  assert.notEqual(second[1].camo, 'snow', 'the clash rule again, for this battle');
});

test('protocol: `looks` goes to both seats and onlookers alike; a match without looks (the old game) sends none', async () => {
  const match = hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 });
  for (const side of [0, 1, null]) assert.equal('looks' in encodeFull(match, side), false);
  match.looks = [{ sticker: 'wolf', camo: 'desert' }, { sticker: 'eagle', camo: 'snow', mark: true }];
  for (const side of [0, 1, null]) assert.deepEqual(encodeFull(match, side).looks, match.looks);
  match.looks[1].mark = false;
  assert.deepEqual(encodeFull(match, 0).looks[1], { sticker: 'eagle', camo: 'snow' }, 'no mark: no field');
});
