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
import { CAMOS, CAMO_SHAPES, KNOWN, KNOWN_BEFORE, leastKnown, STICKERS, camoOf, CLASH, CLEAR, LENT, battleLooks, camoDistance, fileNumber, knownLook, knownTo, lookMet, stickerCells, tilePicture } from '../src/journey/data/looks.js';
import { RANK_COUNT, catalogOf, looksOfRank } from '../src/journey/data/progress.js';
import { stopOfLook } from '../src/journey/data/road.js';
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

test('the clash rule (#275, #456): only the same camo or a near twin clashes; then side 1 wears another of its own, else side 0 one of its own, else side 1 is lent a plain one', async () => {
  const ids = CAMOS.map((c) => c.id), pairs = [];
  for (const [i, a] of ids.entries()) for (const b of ids.slice(i + 1)) if (camoDistance(a, b) < CLASH) pairs.push(`${a}/${b}`);
  assert.deepEqual(pairs.sort(), ['brush/dazzle', 'carbon/frostbite', 'city/rust', 'desert/meadow', 'desert/savanna', 'drizzle/fjord', 'forest/patchwork', 'leopard/patina', 'meadow/savanna', 'savanna/drybed', 'splinter/drizzle', 'swamp/forest', 'tiger/drybed',
    'woodland/city', 'woodland/rust', 'woodland/shadow'], `a handful of the ${ids.length * (ids.length - 1) / 2} pairs: a new camo that adds one must be chosen for it`);
  const look = (camo, camos) => ({ sticker: 'wolf', camo, camos });
  const clearOf = (id) => ids.filter((c) => camoDistance(c, id) >= CLEAR), dull = (id) => ids.filter((c) => camoDistance(c, id) < CLEAR);
  assert.ok(LENT.every((id) => { const c = CAMOS.find((x) => x.id === id); return !c.shape && (c.get.start || stopOfLook('camos', id)?.points <= 100); }), 'lent: the plain camos of the first ranks, nothing special');
  for (const a of ids) for (const b of ids) {
    const far = camoDistance(a, b) >= CLASH, clearA = clearOf(a), clearB = clearOf(b);
    const cases = { // side 0's camos, side 1's: what each has besides the one it wears
      both: [ids, ids], one: [[a], [b, clearA.at(-1)]], zero: [[a, clearB.at(-1)], [b]], neither: [[a], [b]], dull: [[a, ...dull(b)], [b, ...dull(a)]], unknown: [undefined, undefined],
    };
    for (const [name, [own0, own1]] of Object.entries(cases)) {
      const sides = [look(a, own0), look(b, own1)], got = battleLooks(sides), at = `${a} / ${b}, ${name}: ${JSON.stringify(got)}`;
      assert.deepEqual(got, battleLooks(sides), 'the same every time');
      assert.deepEqual(got.map((l) => l.sticker), ['wolf', 'wolf'], 'the same sticker is allowed');
      if (far) { assert.deepEqual(got, [{ sticker: 'wolf', camo: a }, { sticker: 'wolf', camo: b }], `far enough apart: as they are, no mark; ${at}`); continue; }
      assert.ok(camoDistance(got[0].camo, got[1].camo) >= CLEAR, `well over the line; ${at}`);
      const changed = name === 'zero' ? 0 : 1, kept = 1 - changed;
      assert.deepEqual(got[kept], { sticker: 'wolf', camo: [a, b][kept] }, `the other side keeps its own, without a mark; ${at}`);
      assert.equal(got[changed].mark, true, `the second cue goes with who changed; ${at}`);
      if (['both', 'one', 'zero'].includes(name)) assert.ok([own0, own1][changed].includes(got[changed].camo), `one of its own; ${at}`);
      else assert.ok(LENT.includes(got[changed].camo), `lent: a plain one; ${at}`);
      if (name === 'both') assert.ok(clearA.every((c) => camoDistance(c, b) >= camoDistance(got[1].camo, b)), `of its own the nearest to the one it picked; ${at}`);
    }
  }
  // two new players have Woodland only
  assert.deepEqual(battleLooks([look('woodland', ['woodland']), look('woodland', ['woodland'])]), [{ sticker: 'wolf', camo: 'woodland' }, { sticker: 'wolf', camo: 'desert', mark: true }]);
  assert.equal(battleLooks([look('woodland', ['woodland']), look('woodland', ['woodland', 'no such camo'])])[1].camo, 'desert', 'a camo this version does not know is nobody\'s own');
});

test('the camos of #472: a known shape of their own, and nearly no twin of any other camo', () => {
  const added = CAMOS.filter((c) => fileNumber(c) > 45);
  assert.equal(added.length, 25);
  for (const c of added) {
    assert.ok(CAMO_SHAPES.indexOf(c.shape) > 0, c.id);
    assert.equal(camoOf(c.id), c);
    assert.ok(!STICKERS.some((s) => s.name === c.name), `${c.name}: also an insignia`);
    for (const o of CAMOS) if (o !== c) assert.ok(camoDistance(c.id, o.id) >= 0.09, `${c.id} / ${o.id}`); // the pairs under CLASH: the test above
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
  assert.notEqual(fa.looks[1].camo, 'woodland', 'side 1 is lent another camo: the two can be told apart');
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

test('the clash rule (#456): when only side 0 has another camo of its own, side 0 wears it, on both screens; nobody\'s own choice changes', async (t) => {
  const env = await setup(t);
  const seen = new Set();
  for (let i = 0; i < 12 && seen.size < 2; i++) {
    const a = await env.join(`Marten${i}`), b = await env.join(`Raven${i}`);
    await env.players.change(a.id, (p) => { p.camos = [...p.camos, 'snow']; }); // Marten has two, Raven one; both wear Woodland
    await env.fight(a, b);
    const { side } = last(a, 'found'), { looks } = last(a, 'full');
    seen.add(side);
    assert.deepEqual(looks[side], { sticker: looks[side].sticker, camo: 'snow', mark: true }, `Marten on side ${side}: one of its own`);
    assert.deepEqual(looks[1 - side], { sticker: looks[1 - side].sticker, camo: 'woodland' }, 'Raven keeps its own, nothing is lent');
    for (const c of [a, b]) for (const m of ['found', 'full']) assert.deepEqual(last(c, m).looks, looks, `${c.name}: ${m}`);
    for (const c of [a, b]) assert.equal((await env.players.read(c.id)).camo, 'woodland', 'what a player chose stays');
    await env.ask(a, 'battle.giveUp', { battle: last(a, 'found').battle });
  }
  assert.equal(seen.size, 2, 'both sides seen');
});

test('J07 (#279): `found` brings the looks the battle shows, after the clash rule, and a welcome while it runs brings them again', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'); // the same start camo: neither has another, so side 1 is lent one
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
    assert.ok(foe.rank >= 1 && foe.rank <= RANK_COUNT);
    const sticker = STICKERS.find((l) => l.id === foe.sticker), camo = CAMOS.find((l) => l.id === foe.camo);
    assert.ok(sticker && looksOfRank('stickers', foe.rank, catalogOf()).includes(sticker.id) && !('won' in sticker.get || 'battles' in sticker.get || 'destroyed' in sticker.get), `${foe.name} rank ${foe.rank}: ${foe.sticker}`);
    assert.ok(camo && looksOfRank('camos', foe.rank, catalogOf()).includes(camo.id), `${foe.name} rank ${foe.rank}: ${foe.camo}`);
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

test('an app from before #472 is shown no camo it does not have: the nearest one it knows, and the two sides stay apart', () => {
  const old = new Set(CAMOS.slice(0, KNOWN_BEFORE.camos).map((c) => c.id));
  assert.ok(old.has('sunset') && !old.has('drybed'), 'new camos go at the end of the list');
  const mine = { sticker: 'wolf', camo: 'galaxy', camos: ['woodland', 'galaxy', 'desert'] };
  assert.equal(knownTo(mine), mine);
  assert.deepEqual(knownTo(mine, KNOWN_BEFORE).camos, ['woodland', 'desert']);
  for (const c of CAMOS) {
    const got = knownTo({ sticker: 'wolf', camo: c.id, camos: [c.id] }, KNOWN_BEFORE);
    assert.ok(old.has(got.camo) && (!old.has(c.id) || got.camo === c.id), `${c.id}: ${got.camo}`);
    for (const other of ['woodland', got.camo]) { const [a, b] = battleLooks([got, { sticker: 'wolf', camo: other, camos: [other] }]); assert.ok(camoDistance(a.camo, b.camo) >= CLASH && old.has(a.camo) && old.has(b.camo), c.id); }
  }
});

test('an app from before #472 is shown no insignia it does not have: the Anchor, also when only one of the two lists is behind', () => {
  assert.deepEqual([STICKERS[KNOWN_BEFORE.insignia - 1].get.wonWith, STICKERS[KNOWN_BEFORE.insignia].id, KNOWN], [undefined, 'roadhare', { camos: CAMOS.length, insignia: STICKERS.length }], 'new insignia go at the end of the list');
  for (const [i, s] of STICKERS.entries()) assert.equal(knownTo({ sticker: s.id, camo: 'galaxy' }, KNOWN_BEFORE).sticker, i < KNOWN_BEFORE.insignia ? s.id : 'anchor', s.id);
  assert.deepEqual(knownTo({ sticker: 'roadhare', camo: 'galaxy' }, { ...KNOWN, insignia: 100 }), { sticker: 'anchor', camo: 'galaxy' });
  assert.deepEqual([...STICKERS.slice(-3)].map((s) => knownTo({ sticker: s.id, camo: 'galaxy' }, { ...KNOWN, insignia: 117 }).sticker), ['foxfire', 'anchor', 'anchor'], 'an app from before the Armadillo\'s (#431)');
  assert.deepEqual([leastKnown([]), leastKnown([KNOWN, KNOWN_BEFORE, { camos: 50, insignia: 90 }])], [KNOWN, { camos: 45, insignia: 90 }]);
});

test('a tile of a list shows a small picture of an insignia, 120 px: 40 px on a phone of three pixels a point (#486)', () => {
  for (const l of [...STICKERS, ...CAMOS]) {
    const b = fs.readFileSync(new URL(`../${tilePicture(l)}`, import.meta.url));
    if (l.tones) { assert.equal(tilePicture(l), `assets/ui/journey/${l.file}`); continue; }
    assert.equal(b.toString('latin1', 12, 16), 'VP8X', l.id);
    assert.equal(Math.max(b.readUIntLE(24, 3), b.readUIntLE(27, 3)) + 1, 120, l.id);
    assert.ok(b.length < 8000, `${l.id}: ${b.length} bytes`);
  }
});

test('every look has its own picture, and no camo is a painted unit any more (#487)', () => {
  const dir = new URL('../assets/ui/journey/', import.meta.url);
  for (const l of [...CAMOS, ...STICKERS]) assert.ok(fs.existsSync(new URL(l.file, dir)), l.id);
  assert.deepEqual(fs.readdirSync(new URL('road/', dir)).filter((f) => f.startsWith('camo-')), [], 'the pictures of a Bison in every camo cost 0.3 MB and nothing shows them');
});
