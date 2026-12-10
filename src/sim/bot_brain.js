// The computer player's macro brain (story 12): what it buys, builds, upgrades, and when it strikes, defends and scouts.
// A small learned policy (ai/rts_bot.onnx, an MLP observation -> 64 -> 64 -> action_probs) chooses one action per macro tick;
// bot.js builds the facts, carries the action out and keeps all micro (driving, aiming, retreat). Pure and synchronous:
// the model is read and run by onnx.js, never by an async runtime, so a match stays the same for the same seed.
//
// The data contract (ai/ai_schema.json, the same for Unity): OBSERVATION and ACTIONS below, in this order. A test keeps the JSON equal
// to these lists. The lists use MODEL_KINDS, the kinds the committed model was trained on (schema version 1), not kinds.js: a kind added
// since (the Scorpion, story 01) is left out, so the model keeps its shape and is not retrained for it; the rule overlay in bot.js plays
// that kind. Adding a kind to the model: add it to MODEL_KINDS (its buy action and its count entries), bump SCHEMA_VERSION, re-record, retrain.

import { RULES } from './rules.js';
import { KINDS } from './kinds.js';
import { canAfford } from './money.js';
import { parseOnnx, runOnnx } from './onnx.js';

export const SCHEMA_VERSION = 1;
/** The unit kinds of the schema (and of ai/rts_bot.onnx): the trained ones, in kinds.js order. Not the Scorpion ('artillery'): see the header. */
export const MODEL_KINDS = ['light', 'heavy', 'salvage', 'buggy'];
export const MACRO_EVERY = 1.5; // seconds between two macro decisions
export const SALVAGE_MAX = 2; // salvage tanks alive at most (a mask)
export const BUGGY_MAX = 2; // scouts alive at most (a mask)
export const THREAT_FOR = 20; // seconds an enemy seen near the HQ counts as a threat (observation window)
export const RECENT = 60; // seconds of the 'recent' windows (HQ hit, Bison seen)
export const SAVE_HOLD = 120; // seconds after losing its Workshop that count as 'lost lately'
export const DEFEND_FOR = 15; // seconds the fighting units answer a hit on the base (defend_base)
export const SPARE = 50000; // money the `spare_*` inputs keep back (50K; issue #32: money x1000)
export const PHASES = [20, 60, 240, 300]; // seconds into the match: the phase inputs
export const COUNT_SCALE = 10; // unit counts are divided by this (fixed, not RULES.unitCap: a changed cap must not shift what the model sees)

const clamp = (v) => (v > 1 ? 1 : v < 0 || !(v === v) ? 0 : v);
const recent = (now, at, win) => clamp(1 - (now - at) / win); // 1 just now, 0 after `win` seconds (or never)
const STRUCT = () => RULES.structure;
/** The match time of the last hit on its HQ or Workshop. */
export const lastHit = (f) => Math.max(f.hqHurtAt, f.wsHurtAt);

/** The actions, in output order. */
export const ACTIONS = ['wait', ...MODEL_KINDS.map((k) => `buy_${k}`), 'place_workshop', 'upgrade_workshop', 'place_gun_turret', 'place_rocket_turret', 'defend_base', 'attack_enemy', 'scout'];
export const ACTION = Object.fromEntries(ACTIONS.map((a, i) => [a, i]));
export const TURRET_OF = { place_gun_turret: 'gunTurret', place_rocket_turret: 'rocketTurret' };

/**
 * The observation, in input order: [name, what it is, f -> value in 0..1]. `f` is the facts bot.js gathers each macro tick (what a
 * player sees: own units, enemies in sight or remembered, both HQs' health, its own money and buildings). Times are match seconds.
 */
const FEATURES = [
  ['money', 'own money / 1000000 (1M; issue #32: money x1000, so the input is what /1000 was on the old scale)', (f) => f.money / 1_000_000],
  ['time', 'match time / RULES.matchTime', (f) => f.now / RULES.matchTime],
  ...PHASES.map((s) => [`phase_${s}s`, `1 once the match is ${s} s old`, (f) => +(f.now >= s)]),
  ['own_hq_hp', 'own HQ health share', (f) => f.hqHp],
  ['enemy_hq_hp', 'enemy HQ health share', (f) => f.foeHqHp],
  ...MODEL_KINDS.map((k) => [`own_${k}`, `own live ${k} units (also in a door) / COUNT_SCALE`, (f) => (f.own[k] ?? 0) / COUNT_SCALE]),
  ...MODEL_KINDS.map((k) => [`enemy_${k}`, `enemy ${k} units in sight or seen lately / COUNT_SCALE`, (f) => (f.foe[k] ?? 0) / COUNT_SCALE]),
  ['queue_busy', '1 when a unit is in the own build queue', (f) => +(f.pending > 0)],
  ['unit_room', '(RULES.unitCap - live - queued) / RULES.unitCap', (f) => (RULES.unitCap - f.live - f.pending) / RULES.unitCap],
  ['fighting', 'own gun units taking orders and not pulled back / COUNT_SCALE', (f) => f.fighting / COUNT_SCALE],
  ['combat', 'own gun units taking orders (also pulled back) / COUNT_SCALE', (f) => f.combat / COUNT_SCALE],
  ['army_ratio', 'own gun units health / (own + seen enemy); 0.5 when both are 0', (f) => (f.hp + f.foeHp > 0 ? f.hp / (f.hp + f.foeHp) : 0.5)],
  ['outnumbered', '1 when the enemy has more gun units (seen) than it has', (f) => +(f.foeGuns > f.combat)],
  ['ws_state', 'own Workshop: 0 none, 0.5 rising, 1 finished', (f) => (!f.ws ? 0 : f.ws.built >= 1 ? 1 : 0.5)],
  ['ws_level', 'own Workshop level / 2', (f) => (f.ws ? f.ws.level / 2 : 0)],
  ['ws_upgrading', '1 while the own Workshop is being upgraded', (f) => +!!(f.ws && f.ws.upgrade > 0)],
  ['ws_lost_long', '1 when its Workshop fell more than SAVE_HOLD s ago and none stands', (f) => +(!f.ws && f.wsHadAt > -Infinity && f.now - f.wsHadAt > SAVE_HOLD)],
  ['siteless', '1 when the last Workshop placement found no site', (f) => +f.siteless],
  ['turrets', 'own turrets / RULES.turretCap', (f) => (RULES.turretCap ? f.turrets / RULES.turretCap : 1)],
  ['enemy_ws_seen', '1 when a standing enemy Workshop was seen', (f) => +f.foeWsSeen],
  ['enemy_buildings_seen', 'standing enemy buildings seen (not the HQ) / 5', (f) => f.foeBuildingsSeen / 5],
  ['threat_near_hq', 'enemy seen near the own HQ: 1 just now, 0 after THREAT_FOR s', (f) => recent(f.now, f.threatAt, THREAT_FOR)],
  ['raider_near', '1 when a seen enemy is within reach of the own HQ or Workshop', (f) => +f.raiderNear],
  ['hq_hit_recent', 'own HQ hit: 1 just now, 0 after RECENT s', (f) => recent(f.now, f.hqHurtAt, RECENT)],
  ['base_hit_fresh', '1 when the own HQ or Workshop lost health since the previous macro tick', (f) => +(Math.max(f.hqHurtAt, f.wsHurtAt) > f.lastMacroAt)],
  ['defending', 'defence left / DEFEND_FOR', (f) => (f.defendUntil - f.now) / DEFEND_FOR],
  ['striking', '1 while the strike is on', (f) => +f.striking],
  ['heavy_seen_recent', 'an enemy Workshop unit (Bison) seen: 1 just now, 0 after RECENT s', (f) => recent(f.now, f.heavySeenAt, RECENT)],
  ['ever_salvage', '1 once it has had a salvage tank', (f) => +f.everSalvage],
  ['wrecks', 'salvageable wrecks on the map / 5', (f) => f.wrecks / 5],
  ['buggy_ready', '1 when a lost scout may be replaced', (f) => +(f.now >= f.buggyAt)],
  ['idle_scouts', 'own scouts waiting at home / BUGGY_MAX', (f) => f.idleScouts / BUGGY_MAX],
  ...MODEL_KINDS.map((k) => [`afford_${k}`, `1 when money minus repair owed pays a ${k}`, (f) => +canAfford(f.money - f.owed, k)]),
  ...MODEL_KINDS.map((k) => [`spare_${k}`, `1 when money minus repair owed minus SPARE pays a ${k}`, (f) => +canAfford(f.money - f.owed - SPARE, k)]),
  ['afford_workshop', '1 when money pays the Workshop', (f) => +(f.money >= STRUCT().workshop.cost)],
  ['spare_upgrade', '1 when money minus owed minus SPARE pays the upgrade', (f) => +(f.money - f.owed - SPARE >= STRUCT().workshop.upgradeCost)],
  ['spare_gun_turret', '1 when money minus owed minus SPARE pays a gun turret', (f) => +(f.money - f.owed - SPARE >= STRUCT().gunTurret.cost)],
  ['spare_rocket_turret', '1 when money minus owed minus SPARE pays a rocket turret', (f) => +(f.money - f.owed - SPARE >= STRUCT().rocketTurret.cost)],
];
// Last: which actions are valid now (maskOf), so the model knows what it may choose without learning the rules of the mask.
const VALID = ACTIONS.slice(1).map((a) => [`valid_${a}`, `1 when ${a} is valid now (the mask)`]);
export const OBSERVATION = [...FEATURES, ...VALID].map(([name, doc]) => ({ name, doc }));

/** ai/ai_schema.json's text: the data contract for every engine (tools/ai/schema.mjs writes it; a test keeps it current). */
export const schemaJson = () => `${JSON.stringify({
  version: SCHEMA_VERSION, macroEvery: MACRO_EVERY,
  model: { file: 'rts_bot.onnx', input: 'observation', output: 'action_probs', batch: 1, opset: 17 },
  sampling: 'p = action_probs; invalid actions masked; w = exp(log(p) / temperature); draw by w / sum(w); temperature per difficulty: RULES.bot',
  range: [0, 1], // every observation value, clamped
  observation: OBSERVATION.map((o, index) => ({ index, ...o })),
  actions: ACTIONS.map((name, index) => ({ index, name })),
}, null, 2)}\n`;

/** The observation vector of facts `f` (OBSERVATION order, each clamped to 0..1). */
export function observe(f, mask = maskOf(f)) {
  const v = new Float32Array(FEATURES.length + VALID.length);
  for (let i = 0; i < FEATURES.length; i++) v[i] = clamp(FEATURES[i][2](f));
  for (let i = 1; i < mask.length; i++) v[FEATURES.length + i - 1] = +mask[i];
  return v;
}

/** Which actions are valid now (impossible or a no-op are not): an array of booleans in ACTIONS order. `wait` always is. */
export function maskOf(f) {
  const free = f.money - f.owed, s = STRUCT();
  const room = f.pending === 0 && f.live + f.pending < RULES.unitCap; // one unit in the queue at a time, and the cap
  const buy = (k) => room && canAfford(free, k) && (KINDS[k].buyAt === 'workshop' ? (f.ws?.built >= 1 ? f.ws.level : 0) >= KINDS[k].needLevel : f.hqHp > 0)
    && !(k === 'salvage' && (f.own.salvage ?? 0) >= SALVAGE_MAX) && !(k === 'buggy' && ((f.own.buggy ?? 0) >= BUGGY_MAX || f.now < f.buggyAt)); // a lost scout is replaced only after the cooldown
  const turret = (k) => f.hqHp > 0 && f.turrets < RULES.turretCap && free >= s[k].cost && f.now >= f.placeAt && !f.placing;
  return ACTIONS.map((a) => {
    if (a === 'wait') return true;
    if (a.startsWith('buy_')) return buy(a.slice(4));
    if (a === 'place_workshop') return !f.ws && f.hqHp > 0 && free >= s.workshop.cost && f.now >= f.placeAt && !f.placing; // not while a placement is on its way
    if (a === 'upgrade_workshop') return !!(f.ws && f.ws.built >= 1 && f.ws.level === 1 && !(f.ws.upgrade > 0)) && f.needsLevel2
      && free >= s.workshop.upgradeCost && f.now >= f.upgradeAt;
    if (TURRET_OF[a]) return turret(TURRET_OF[a]);
    if (a === 'defend_base') return f.fighting > 0 && f.raiderNear && f.now < lastHit(f) + DEFEND_FOR && f.now >= f.defendUntil; // hit lately, a raider seen, not defending yet
    if (a === 'attack_enemy') return !f.striking && f.fighting >= 2 && f.strikeable;
    if (a === 'scout') return f.idleScouts > 0;
    return false;
  });
}

/** The action drawn from `probs` (ACTIONS order) with `mask` and temperature `temp` (log p / temp, renormalised); `rng` gives the draw. */
export function sample(probs, mask, temp, rng) {
  const t = Math.max(1e-3, temp), w = new Array(probs.length).fill(0);
  let max = -Infinity;
  for (let i = 0; i < probs.length; i++) if (mask[i]) max = Math.max(max, Math.log(Math.max(probs[i], 1e-30)) / t);
  let sum = 0;
  for (let i = 0; i < probs.length; i++) if (mask[i]) sum += (w[i] = Math.exp(Math.log(Math.max(probs[i], 1e-30)) / t - max));
  let r = rng() * sum;
  for (let i = 0; i < probs.length; i++) if (mask[i] && (r -= w[i]) < 0) return i;
  return ACTION.wait;
}

/** The tiny stand-in when the model could not be loaded: strike when it can, else a light, else wait. */
export const fallbackPolicy = (mask) => (mask[ACTION.attack_enemy] ? ACTION.attack_enemy : mask[ACTION.buy_light] ? ACTION.buy_light : ACTION.wait);

// The model: loaded at import in Node (fs, synchronously usable afterwards); the page hands the fetched bytes to loadBotModel.
let model = null, warned = false;
/** Reads the .onnx bytes (Uint8Array / ArrayBuffer) as the bot's model; returns it. Throws on a file the evaluator cannot run. */
export function loadBotModel(bytes) {
  const m = parseOnnx(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const n = runOnnx(m, new Float32Array(OBSERVATION.length)).length;
  if (n !== ACTIONS.length) throw new Error(`model has ${n} actions, the schema ${ACTIONS.length}`);
  return (model = m);
}
/** Logs (once) why no model could be loaded; the bot then plays fallbackPolicy. */
export function noBotModel(why) {
  if (!warned) { warned = true; console.warn(`bot: no macro model (ai/rts_bot.onnx): ${why}; playing the fallback`); }
}
/** The loaded model, or null (logged once: the bot then plays fallbackPolicy). */
export function botModel() {
  if (!model && !warned) { warned = true; console.warn('bot: no macro model (ai/rts_bot.onnx) loaded, playing the fallback'); }
  return model;
}
export { runOnnx };

if (globalThis.process?.versions?.node) {
  try {
    const { readFileSync } = await import('node:fs');
    loadBotModel(readFileSync(new URL('../../ai/rts_bot.onnx', import.meta.url)));
  } catch (e) { if (e.code !== 'ENOENT') console.warn(`bot: ai/rts_bot.onnx failed to load: ${e.message}`); }
}
