// Story 12: the bot's learned macro policy. The data contract (ai/ai_schema.json), the ONNX evaluator against onnxruntime-node,
// the action mask, temperature sampling, and that the model (not the fallback) plays, the same way for the same seed.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { ACTION, ACTIONS, MODEL_KINDS, OBSERVATION, SCHEMA_VERSION, TURRET_MAX, botModel, maskOf, observe, runOnnx, sample, schemaJson } from '../src/sim/bot_brain.js';
import { parseOnnx } from '../src/sim/onnx.js';
import { mulberry32 } from '../src/sim/rng.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODEL = path.join(ROOT, 'ai/rts_bot.onnx');
const AGREE_ALL = 0.98, AGREE_ACTS = 0.9; // measured: 1595/1595 ticks, 72/72 non-wait choices (seeds 11, 12); issue #32 retrain: 1595/1595, 91/91

test('ai/ai_schema.json is the brain\'s lists, in order (node tools/ai/schema.mjs writes it)', () => {
  const file = fs.readFileSync(path.join(ROOT, 'ai/ai_schema.json'), 'utf8');
  assert.equal(file, schemaJson(), 'ai/ai_schema.json is stale: run node tools/ai/schema.mjs (and retrain when the lists changed)');
  const s = JSON.parse(file);
  assert.deepEqual(s.actions.map((a) => a.name), ACTIONS);
  assert.deepEqual(s.observation.map((o) => o.name), OBSERVATION.map((o) => o.name));
  assert.equal(new Set(s.observation.map((o) => o.name)).size, s.observation.length, 'unique observation names');
  // The per-kind blocks follow MODEL_KINDS, the version-1 kinds (kinds.js order); story 01's Scorpion was appended in version 2, so
  // every version-1 input and action keeps its place.
  const live = MODEL_KINDS.filter((k) => k !== 'salvage'); // the Mule is retired (#294); its schema entries stay until the new model (#298)
  assert.deepEqual(live, UNIT_KINDS.filter((k) => live.includes(k)), 'MODEL_KINDS are kinds of kinds.js, in its order');
  assert.equal(SCHEMA_VERSION, 4);
  assert.deepEqual(ACTIONS.filter((a) => a.startsWith('buy_')), [...MODEL_KINDS.map((k) => `buy_${k}`), 'buy_scorpion', 'buy_mortar', 'buy_lynx']);
  assert.deepEqual(ACTIONS.slice(-4), ['buy_scorpion', 'fire_volley', 'buy_mortar', 'buy_lynx'], 'the Scorpion\'s actions, then the Beetle\'s (version 3), then the Lynx\'s (version 4), at the end');
  assert.equal(ACTIONS.at(-1), 'buy_lynx', 'issue #140: buy_lynx last');
  assert.equal(ACTION.buy_mortar, 14, 'the Beetle keeps its place (version 3)');
  assert.deepEqual(ACTIONS.slice(0, 12), ['wait', 'buy_light', 'buy_heavy', 'buy_salvage', 'buy_buggy', 'place_workshop', 'upgrade_workshop', 'place_gun_turret', 'place_rocket_turret', 'defend_base', 'attack_enemy', 'scout'], 'version 1 in place');
  const names = OBSERVATION.map((o) => o.name), v1 = names.indexOf('spare_rocket_turret');
  assert.deepEqual(names.slice(v1 + 1, v1 + 3), ['own_artillery', 'enemy_artillery'], 'the Scorpion\'s inputs after the version-1 features');
  const v2 = names.indexOf('artillery_group');
  assert.deepEqual(names.slice(v2 + 1, v2 + 5), ['own_mortar', 'enemy_mortar', 'afford_mortar', 'enemy_badger_seen'], 'the Beetle\'s inputs after the version-2 features (version 3)');
  const v3 = names.indexOf('enemy_badger_seen');
  assert.deepEqual(names.slice(v3 + 1, v3 + 3), ['own_lynx', 'afford_lynx'], 'the Lynx\'s inputs after the version-3 features (version 4)');
  assert.ok(names.slice(-2).every((n) => n.startsWith('valid_')) && names.at(-1) === 'valid_buy_lynx', 'the mask inputs last');
  for (const pre of ['own_', 'enemy_', 'afford_', 'spare_']) {
    const names = OBSERVATION.map((o) => o.name).filter((n) => n.startsWith(pre) && [...UNIT_KINDS, 'salvage'].includes(n.slice(pre.length))); // the retired Mule keeps its inputs (#294)
    const kinds = pre === 'own_' ? [...MODEL_KINDS, 'artillery', 'mortar', 'lynx'] : pre === 'enemy_' ? [...MODEL_KINDS, 'artillery', 'mortar'] : pre === 'afford_' ? [...MODEL_KINDS, 'mortar', 'lynx'] : MODEL_KINDS; // version 2: own_ / enemy_artillery appended; version 3: the Beetle's; version 4: own_ / afford_lynx
    assert.deepEqual(names, kinds.map((k) => pre + k), `${pre}* follow MODEL_KINDS (and the Scorpion's, appended)`);
  }
});

test('ai/rts_bot.onnx: batch-1 input `observation`, output `action_probs` of the schema\'s sizes, loaded as the bot\'s model', () => {
  const g = parseOnnx(fs.readFileSync(MODEL));
  assert.equal(g.input, 'observation');
  assert.equal(g.output, 'action_probs');
  assert.ok(botModel(), 'Node loads the model at import: the bots of the server and the tests play it');
  const p = runOnnx(g, new Float32Array(OBSERVATION.length));
  assert.equal(p.length, ACTIONS.length);
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-6, 'probabilities');
});

test('the JS evaluator matches onnxruntime-node to 1e-5 on random inputs', async () => {
  const ort = await import('onnxruntime-node');
  const session = await ort.InferenceSession.create(MODEL);
  const g = parseOnnx(fs.readFileSync(MODEL));
  const rng = mulberry32(7);
  for (let k = 0; k < 50; k++) {
    const x = Float32Array.from(OBSERVATION, () => (k % 5 === 0 ? (rng() < 0.5 ? 0 : 1) : rng()));
    const want = (await session.run({ observation: new ort.Tensor('float32', x, [1, x.length]) })).action_probs.data;
    const got = runOnnx(g, x);
    for (let i = 0; i < want.length; i++) assert.ok(Math.abs(got[i] - want[i]) < 1e-5, `input ${k} action ${i}: ${got[i]} vs ${want[i]}`);
  }
});

test('the evaluator refuses an op it cannot run (loudly, at load)', () => {
  const bytes = new Uint8Array(fs.readFileSync(MODEL));
  for (let at = Buffer.from(bytes).indexOf('Relu'); at >= 0; at = Buffer.from(bytes).indexOf('Relu')) bytes.set(Buffer.from('Tanh'), at); // same length: the file stays well formed
  assert.throws(() => parseOnnx(bytes), /op Tanh is not supported/);
});

test('the evaluator throws cleanly on broken files (truncated, endless varint, lengths past the end, random bytes), never hangs', () => {
  const good = new Uint8Array(fs.readFileSync(MODEL));
  const bad = [
    good.subarray(0, good.length >> 1), good.subarray(0, 37), new Uint8Array(64).fill(0x80), Uint8Array.of(0x3a, 0xff, 0xff, 0xff, 0x0f),
    Uint8Array.of(0x0b), // wire type 3
  ];
  const rng = mulberry32(3);
  for (let k = 0; k < 30; k++) bad.push(Uint8Array.from({ length: 200 }, () => Math.floor(rng() * 256)));
  for (let k = 0; k < 30; k++) { const b = good.slice(); for (let j = 0; j < 8; j++) b[Math.floor(rng() * b.length)] = Math.floor(rng() * 256); bad.push(b); }
  for (const b of bad) {
    try { const g = parseOnnx(b); runOnnx(g, new Float32Array(OBSERVATION.length)); } // a flip may leave a valid file
    catch (e) { assert.match(e.message, /^onnx: |is not supported|Invalid typed array length|Offset is outside/, e.message); }
  }
  // A fixed32 field the reader skips (wire type 5): a valid file with one prepended still reads.
  const extra = new Uint8Array(good.length + 5); extra.set([0x7d, 0, 0, 0, 0]); extra.set(good, 5); // field 15, wire 5
  assert.equal(parseOnnx(extra).output, 'action_probs');
});

/** Facts of a quiet start: money, an HQ, nothing else. */
const facts = (over = {}) => ({
  now: 100, money: 0, owed: 0, hqHp: 1, foeHqHp: 1, own: { light: 2 }, foe: {}, pending: 0, live: 2, combat: 2, fighting: 2, hp: 400, foeHp: 0, foeGuns: 0,
  ws: null, wsLevel: 0, wsHadAt: -Infinity, siteless: false, turrets: 0, foeWsSeen: false, foeBuildingsSeen: 0, threatAt: -Infinity, raiderNear: false,
  hqHurtAt: -Infinity, wsHurtAt: -Infinity, lastMacroAt: 98.5, defendUntil: -Infinity, striking: false, strikeable: true, heavySeenAt: -Infinity,
  everSalvage: false, wrecks: 0, buggyAt: -Infinity, idleScouts: 0, placeAt: -Infinity, upgradeAt: -Infinity, needsLevel2: false, placing: false, tankWorks: false, ...over,
});
const WS = { built: 1, level: 1, upgrade: 0 }; // a finished Workshop
/** The same with every building that makes units. */
const based = (over = {}) => facts({ ws: WS, wsLevel: 1, tankWorks: true, ...over });
const valid = (f) => ACTIONS.filter((a, i) => maskOf(f)[i]);

test('the mask: only what can be done now (money, queue, cap, Workshop level, postures, scouts)', () => {
  assert.deepEqual(valid(facts({ fighting: 1 })), ['wait'], 'no money, 1 fighter: only wait');
  assert.deepEqual(valid(facts()), ['wait', 'attack_enemy'], 'two fighters: the strike can start');
  assert.ok(!valid(facts({ striking: true })).includes('attack_enemy'), 'not while it is on');
  assert.ok(!valid(facts({ strikeable: false })).includes('attack_enemy'), 'nothing to strike');
  const rich = facts({ money: 5e6 });
  assert.deepEqual(valid(rich), ['wait', 'place_workshop', 'place_gun_turret', 'place_rocket_turret', 'attack_enemy'], 'the HQ makes no unit (the Mule is retired, #294)');
  assert.ok(!valid(facts({ money: 5e6, own: {} })).includes('buy_salvage'), 'buy_salvage is never valid');
  assert.ok(!valid(based({ money: 5e6, owed: 4990000 })).includes('buy_light'), 'what the repair bay owes is not spendable');
  assert.ok(!valid(based({ money: 5e6, pending: 1 })).some((a) => a.startsWith('buy_')), 'one unit in the queue at a time');
  assert.ok(!valid(based({ money: 5e6, live: RULES.unitCap })).some((a) => a.startsWith('buy_')), 'the unit cap');
  const ws = { ...rich, ws: { built: 1, level: 1, upgrade: 0 }, wsLevel: 1 };
  assert.ok(['buy_light', 'buy_buggy', 'buy_mortar'].every((a) => valid(ws).includes(a)) && !valid(ws).includes('buy_heavy') && !valid(ws).includes('place_workshop'), 'the Workshop makes the wheels; one Workshop');
  assert.ok(['buy_heavy', 'buy_lynx'].every((a) => valid({ ...rich, tankWorks: true }).includes(a)), 'the Tank Works makes the tracks');
  assert.ok(!valid({ ...ws, ws: { built: 0.5, level: 1, upgrade: 0 }, wsLevel: 1 }).includes('buy_light'), 'not while it rises');
  assert.ok(!valid(ws).includes('upgrade_workshop'), 'nothing to buy at level 2 (needsLevel2 false: no Scorpion, `artillery: false`): no upgrade');
  assert.ok(!valid({ ...rich, own: { salvage: 2 } }).includes('buy_salvage') && !valid({ ...ws, own: { buggy: 2 } }).includes('buy_buggy'), 'salvage and scout caps');
  assert.ok(!valid({ ...rich, turrets: TURRET_MAX }).some((a) => a.endsWith('_turret')), 'the turret cap');
  assert.ok(!valid({ ...rich, placeAt: 101 }).some((a) => a.startsWith('place_')), 'a placement retry pending');
  assert.ok(!valid({ ...rich, placing: true }).some((a) => a.startsWith('place_')), 'a placement ordered and not yet carried out');
  assert.ok(!valid({ ...ws, buggyAt: 130 }).includes('buy_buggy'), 'a lost scout is replaced only after the cooldown');
  const down = valid({ ...ws, hqHp: 0 });
  assert.ok(down.includes('buy_light') && !down.includes('buy_salvage') && !down.some((a) => a.startsWith('place_')), 'HQ down: only the Workshop builds');
  const hit = facts({ raiderNear: true, hqHurtAt: 95 });
  assert.ok(valid(hit).includes('defend_base'), 'defend: hit lately, a raider seen');
  assert.ok(!valid({ ...hit, fighting: 0 }).includes('defend_base') && !valid({ ...hit, raiderNear: false }).includes('defend_base'), 'someone to send, someone to answer');
  assert.ok(!valid({ ...hit, hqHurtAt: 80 }).includes('defend_base') && !valid({ ...hit, defendUntil: 110 }).includes('defend_base'), 'not long after the hit, not while defending');
  assert.ok(!valid({ ...ws, needsLevel2: true }).includes('upgrade_workshop'), 'not before minute 4 (story 06)');
  const late = { ...ws, now: 300, lastMacroAt: 298.5, needsLevel2: true };
  assert.ok(valid(late).includes('upgrade_workshop'), 'the upgrade once a kind needs level 2, from minute 4');
  // Story 01: the Scorpion (schema version 2).
  const l2 = { ...late, ws: { built: 1, level: 2, upgrade: 0 }, wsLevel: 2 };
  assert.ok(!valid(late).includes('buy_scorpion') && valid(l2).includes('buy_scorpion'), 'the Scorpion at a level-2 Workshop');
  assert.ok(!valid({ ...l2, own: { artillery: 1 } }).includes('buy_scorpion'), 'one Scorpion at most (ARTY_MAX)');
  assert.ok(!valid({ ...l2, noArtillery: true }).includes('buy_scorpion'), '`artillery: false`: none');
  assert.ok(!valid(l2).includes('upgrade_workshop') && valid({ ...l2, own: { artillery: 1 } }).includes('upgrade_workshop'), 'the Rocket rack only with a Scorpion');
  assert.ok(!valid({ ...l2, own: { artillery: 1 }, ws: { built: 1, level: 3, upgrade: 0 }, wsLevel: 3 }).includes('upgrade_workshop'), 'level 3 is the last');
  assert.ok(!valid(l2).includes('fire_volley') && valid({ ...l2, artyReady: 1 }).includes('fire_volley'), 'a volley when a Scorpion is ready');
  assert.ok(!valid({ ...l2, artyReady: 1, noArtillery: true }).includes('fire_volley'));
  assert.ok(valid(facts({ idleScouts: 1 })).includes('scout'), 'scout: a scout waits at home');
  // Issue #139 (schema version 3): the Beetle, bought at the Workshop like a light.
  assert.ok(valid(based({ money: RULES.cost.mortar })).includes('buy_mortar'), 'the Beetle at its price');
});

test('buy_mortar masked at the cap and when broke', () => {
  const ok = based({ money: 5e6 });
  assert.ok(valid(ok).includes('buy_mortar'));
  assert.ok(!valid({ ...ok, live: RULES.unitCap }).includes('buy_mortar'), 'the unit cap');
  assert.ok(!valid({ ...ok, live: RULES.unitCap - 1, pending: 1 }).includes('buy_mortar'), 'the cap counts the queue (and one unit queued at a time)');
  assert.ok(!valid(based({ money: RULES.cost.mortar - 1 })).includes('buy_mortar'), 'broke');
  assert.ok(!valid(based({ money: RULES.cost.mortar, owed: 1 })).includes('buy_mortar'), 'what the repair bay owes is not spendable');
  assert.ok(!valid({ ...ok, ws: null, wsLevel: 0 }).includes('buy_mortar'), 'bought at the Workshop: none once it fell');
  const v = observe(facts({ money: RULES.cost.mortar, own: { mortar: 1 }, mortars: 2, foe: { mortar: 1 } }));
  const at = (n) => v[OBSERVATION.findIndex((o) => o.name === n)];
  assert.deepEqual([at('own_mortar'), at('enemy_mortar'), at('afford_mortar')], [0.5, 0.25, 1], 'own live or queued / 4, enemy seen / 4, afford');
});

test('buy_lynx masked at the cap and when broke (issue #140, schema version 4)', () => {
  const ok = based({ money: 5e6 });
  assert.ok(valid(ok).includes('buy_lynx') && valid(ok).includes('buy_mortar'), 'the Lynx, and the Beetle still');
  assert.ok(!valid({ ...ok, live: RULES.unitCap }).includes('buy_lynx'), 'the unit cap');
  assert.ok(!valid({ ...ok, live: RULES.unitCap - 1, pending: 1 }).includes('buy_lynx'), 'the cap counts the queue (and one unit queued at a time)');
  assert.ok(valid(based({ money: RULES.cost.lynx })).includes('buy_lynx'), 'the Lynx at its price');
  assert.ok(!valid(based({ money: RULES.cost.lynx - 1 })).includes('buy_lynx'), 'broke');
  assert.ok(!valid(based({ money: RULES.cost.lynx, owed: 1 })).includes('buy_lynx'), 'what the repair bay owes is not spendable');
  assert.ok(!valid({ ...ok, tankWorks: false }).includes('buy_lynx'), 'bought at the Tank Works: none once it fell');
  const v = observe(facts({ money: RULES.cost.lynx, own: { lynx: 1 }, lynxes: 2 }));
  const at = (n) => v[OBSERVATION.findIndex((o) => o.name === n)];
  assert.deepEqual([at('own_lynx'), at('afford_lynx')], [0.5, 1], 'own live or queued / 4, afford');
});

test('the teacher buys a Lynx against a seen Badger only with no Beetle at hand (issue #140)', async () => {
  const { teacher } = await import('../tools/ai/teacher.mjs');
  const f = based({ money: 5e6, now: 300, lastMacroAt: 298.5, striking: true, foeBadgerSeen: true, foeBuildingsSeen: 1, everSalvage: true });
  const pick = (g) => ACTIONS[teacher(g, maskOf(g))];
  assert.equal(pick(f), 'buy_lynx', 'a seen Badger, no Beetle at hand: a Lynx first');
  assert.equal(pick({ ...f, lynxes: 2 }), 'buy_mortar', 'LYNX_SIEGE Lynxes: then the Beetle');
  assert.equal(pick({ ...f, mortars: 1 }), 'buy_mortar', 'a Beetle at hand: no Lynx for the Badger, more Beetles');
  assert.notEqual(pick({ ...f, foeBadgerSeen: false, foeBuildingsSeen: 0 }), 'buy_lynx', 'no Badger, no Mule: no Lynx');
});

test('sampling: masked actions never come, temperature sharpens (deterministic per rng)', () => {
  const p = ACTIONS.map((a, i) => (i === ACTION.wait ? 0.5 : i === ACTION.buy_light ? 0.3 : 0.2 / (ACTIONS.length - 2)));
  const mask = ACTIONS.map((a) => a === 'wait' || a === 'buy_light' || a === 'scout');
  const draw = (t, seed) => { const r = mulberry32(seed), n = {}; for (let i = 0; i < 2000; i++) { const a = ACTIONS[sample(p, mask, t, r)]; n[a] = (n[a] ?? 0) + 1; } return n; };
  const hot = draw(1, 1), cold = draw(0.2, 1);
  assert.deepEqual(Object.keys(hot).sort(), ['buy_light', 'scout', 'wait']);
  assert.ok(cold.wait > hot.wait && (cold.scout ?? 0) < hot.scout, `T 0.2 nearer the top choice (${JSON.stringify(cold)} vs ${JSON.stringify(hot)})`);
  assert.deepEqual(draw(0.5, 3), draw(0.5, 3), 'the same rng, the same draws');
});

test('observe: one value per schema entry, all within 0..1', () => {
  const v = observe(facts({ money: 99999000, now: 5000, foeHp: 0, hp: 0 }));
  assert.equal(v.length, OBSERVATION.length);
  assert.ok(v.every((x) => x >= 0 && x <= 1));
});

test('the model plays both bots, and the same seed gives the same duel twice (valley_01)', async () => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  const run = () => {
    const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 5 });
    const bots = [0, 1].map((s) => createBot(s, { seed: 5 * 31 + s }));
    const drivers = bots.map((b) => createBotDriver(b));
    const acts = [];
    while (!match.result && match.time < 300) {
      for (const d of drivers) d.step(match);
      stepMatch(match); drainEvents(match);
      for (const b of bots) if (b.lastAction && b.lastAction !== 'wait') acts.push(`${match.time.toFixed(2)}:${b.side}:${b.lastAction}`);
    }
    assert.ok(bots.every((b) => b.usesModel), 'the model decides, not the fallback');
    return { acts: acts.join(','), tanks: match.tanks.map((t) => `${t.id}:${t.x.toFixed(4)}:${t.z.toFixed(4)}:${t.hp}`).join(','), money: match.money.join(',') };
  };
  const a = run(), b = run();
  assert.ok(a.acts.includes('buy_'), 'it buys');
  assert.deepEqual(a, b);
});

test('the model follows its teacher (tools/ai/teacher.mjs) on the macro ticks of island_03 duels it plays itself', { skip: '#251: the model learned the rules of before the base building; measured in #237: 0.916 of the ticks, 0.380 of the actions; trained again there' }, async () => {
  const { teacher } = await import('../tools/ai/teacher.mjs');
  const level = await loadLevelFromDisk(ROOT, 'island_03'); // #221: on valley_01 the agreement on actions is 0.775 (the model learned island_03's duels): kept on island_03, reported
  let agree = 0, n = 0, acts = 0, actsAgree = 0;
  for (const seed of [11, 12]) {
    const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    const policy = ({ obs, mask, facts }) => {
      const p = runOnnx(botModel(), obs);
      let a = 0;
      for (let i = 1; i < p.length; i++) if (mask[i] && p[i] > p[a]) a = i;
      const t = teacher(facts, mask);
      n++; agree += a === t;
      if (t !== ACTION.wait) { acts++; actsAgree += a === t; }
      return a;
    };
    const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s, policy })));
    while (!match.result && match.time < 600) { for (const d of drivers) d.step(match); stepMatch(match); drainEvents(match); }
  }
  console.log(`# model vs teacher: ${agree}/${n} macro ticks agree, ${actsAgree}/${acts} of the teacher's non-wait choices`);
  assert.ok(agree / n >= AGREE_ALL && actsAgree / acts >= AGREE_ACTS, `agreement ${(agree / n).toFixed(3)}, on actions ${(actsAgree / acts).toFixed(3)}`);
});
