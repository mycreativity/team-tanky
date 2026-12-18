// The computer player's macro brain (story 12): what it buys, builds, upgrades, and when it strikes, defends and scouts.
// A small learned policy (ai/rts_bot.onnx, an MLP observation -> 64 -> 64 -> action_probs) chooses one action per macro tick;
// bot.js builds the facts, carries the action out and keeps all micro (driving, aiming, retreat). Pure and synchronous:
// the model is read and run by onnx.js, never by an async runtime, so a match stays the same for the same seed.
//
// The data contract (ai/ai_schema.json, the same for Unity): OBSERVATION and ACTIONS below, in this order. A test keeps the JSON equal
// to these lists. Schema version 2 (story 01): the Scorpion ('artillery') was added at the end, so the version-1 inputs and actions keep
// their places: the actions buy_scorpion and fire_volley (bot.js then moves its Scorpion behind the front, deploys it there and moves it along; it fires by itself: issues #160, #231; the input descriptions below are the schema's and stay), the inputs own_artillery
// and the rest of the Scorpion block after the version-1 features; upgrade_workshop also covers the Rocket rack (level 2 to 3, only with
// a Scorpion). Schema version 3 (issue #139): the Beetle ('mortar'), appended the same way: the action buy_mortar after fire_volley, the
// inputs own_mortar, enemy_mortar, afford_mortar and enemy_badger_seen after the version-2 features (bot.js drives it: escort, siege, flight). Schema version 4 (issue #140): the Lynx ('lynx'), appended after
// version 3: the action buy_lynx after buy_mortar, the inputs own_lynx and afford_lynx after enemy_badger_seen (a combat tank: bot.js
// fights it as a Jackal and holds it outside a seen Badger's reach). MODEL_KINDS
// are the version-1 kinds with a buy_<kind> action and count entries each. Adding a kind or an action: append it
// (its buy action and its inputs), bump SCHEMA_VERSION, `node tools/ai/schema.mjs`, re-record, retrain, commit the new model.
// Issue #294 removed the Mule ('salvage'), the wrecks and the repair bay. The schema and the trained model stay as they are until the new
// computer opponent (#298): buy_salvage is never valid, and bot.js feeds the Mule inputs constants (ever_salvage 1, as it learned with a Mule
// from the start; own_salvage, enemy_salvage and wrecks 0; owed is only what the base rules keep back).

import { RULES } from './rules.js';
import { KINDS } from './kinds.js';
import { allows, makesAt } from './loadout.js';
import { canAfford } from './money.js';
import { parseOnnx, runOnnx } from './onnx.js';

export const SCHEMA_VERSION = 4;
/** The unit kinds of the version-1 blocks (a buy_<kind> action and count inputs each), in kinds.js order. The Scorpion came later: see the header. */
export const MODEL_KINDS = ['light', 'heavy', 'salvage', 'buggy'];
/** The kind each buy action buys (buy_<kind>, buy_scorpion: the Scorpion, story 01, and buy_mortar: the Beetle, issue #139, buy_lynx: the Lynx, issue #140). */
export const BUY_KIND = { ...Object.fromEntries(MODEL_KINDS.map((k) => [`buy_${k}`, k])), buy_scorpion: 'artillery', buy_mortar: 'mortar', buy_lynx: 'lynx' };
export const ARTY_MAX = KINDS.artillery.max; // Scorpions alive or queued at most (kinds.js max: the sim refuses more; a mask)
export const UPGRADE_FROM = 240; // seconds into the match: the earliest Workshop upgrade (story 06: from minute 4; a mask)
export const MACRO_EVERY = 1.5; // seconds between two macro decisions
export const BUGGY_MAX = 2; // scouts alive at most (a mask)
export const THREAT_FOR = 20; // seconds an enemy seen near the HQ counts as a threat (observation window)
export const RECENT = 60; // seconds of the 'recent' windows (HQ hit, Bison seen)
export const SAVE_HOLD = 120; // seconds after losing its Workshop that count as 'lost lately'
export const DEFEND_FOR = 15; // seconds the fighting units answer a hit on the base (defend_base)
export const SPARE = 50000; // money the `spare_*` inputs keep back (50K; issue #32: money x1000)
export const PHASES = [20, 60, 240, 300]; // seconds into the match: the phase inputs
export const MORTAR_SCALE = 4; // Beetle counts (own_mortar, enemy_mortar) are divided by this (issue #139)
export const TURRET_MAX = 4; // turrets it has at most, and what the `turrets` input is divided by (fixed, not RULES.turretCap: the model learned with 4; issue #237)
export const LYNX_SCALE = 4; // Lynx counts (own_lynx) are divided by this (issue #140)
export const COUNT_SCALE = 10; // unit counts are divided by this (fixed, not RULES.unitCap: a changed cap must not shift what the model sees)

const clamp = (v) => (v > 1 ? 1 : v < 0 || !(v === v) ? 0 : v);
const recent = (now, at, win) => clamp(1 - (now - at) / win); // 1 just now, 0 after `win` seconds (or never)
const STRUCT = () => RULES.structure;
/** The match time of the last hit on its HQ or Workshop. */
export const lastHit = (f) => Math.max(f.hqHurtAt, f.wsHurtAt);

/** The actions, in output order. */
export const ACTIONS = ['wait', ...MODEL_KINDS.map((k) => `buy_${k}`), 'place_workshop', 'upgrade_workshop', 'place_gun_turret', 'place_rocket_turret', 'defend_base', 'attack_enemy', 'scout',
  'buy_scorpion', 'fire_volley', // version 2 (story 01): appended
  'buy_mortar', // version 3 (issue #139): appended
  'buy_lynx']; // version 4 (issue #140): appended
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
  ['turrets', 'own turrets / TURRET_MAX', (f) => f.turrets / TURRET_MAX],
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
  ['wrecks', 'salvageable wrecks on the map / 5 (always 0 since #294; the schema stays until #298)', (f) => f.wrecks / 5],
  ['buggy_ready', '1 when a lost scout may be replaced', (f) => +(f.now >= f.buggyAt)],
  ['idle_scouts', 'own scouts waiting at home / BUGGY_MAX', (f) => f.idleScouts / BUGGY_MAX],
  ...MODEL_KINDS.map((k) => [`afford_${k}`, `1 when money minus repair owed pays a ${k}`, (f) => +canAfford(f.money - f.owed, k)]),
  ...MODEL_KINDS.map((k) => [`spare_${k}`, `1 when money minus repair owed minus SPARE pays a ${k}`, (f) => +canAfford(f.money - f.owed - SPARE, k)]),
  ['afford_workshop', '1 when money pays the Workshop', (f) => +(f.money >= STRUCT().workshop.cost)],
  ['spare_upgrade', '1 when money minus owed minus SPARE pays the upgrade', (f) => +(f.money - f.owed - SPARE >= STRUCT().workshop.upgradeCost)],
  ['spare_gun_turret', '1 when money minus owed minus SPARE pays a gun turret', (f) => +(f.money - f.owed - SPARE >= STRUCT().gunTurret.cost)],
  ['spare_rocket_turret', '1 when money minus owed minus SPARE pays a rocket turret', (f) => +(f.money - f.owed - SPARE >= STRUCT().rocketTurret.cost)],
  // Version 2 (story 01): the Scorpion.
  ['own_artillery', 'own live Scorpions (also in a door) / ARTY_MAX', (f) => (f.own.artillery ?? 0) / ARTY_MAX],
  ['enemy_artillery', 'enemy Scorpions in sight or seen lately / 2', (f) => (f.foe.artillery ?? 0) / 2],
  ['artillery_ready', '1 when an own Scorpion is loaded, idle, safe and has a target in its range', (f) => +(f.artyReady > 0)],
  ['afford_scorpion', '1 when money minus repair owed pays a Scorpion', (f) => +canAfford(f.money - f.owed, 'artillery')],
  ['spare_upgrade_scorpion', '1 when money minus owed pays the upgrade and a Scorpion', (f) => +(f.money - f.owed >= STRUCT().workshop.upgradeCost + RULES.cost.artillery)],
  ['spare_rack', '1 when money minus owed minus SPARE pays the Rocket rack', (f) => +(f.money - f.owed - SPARE >= STRUCT().workshop.rackCost)],
  ['ws_rack', '1 when the own Workshop has the Rocket rack (level 3)', (f) => +!!(f.ws && f.ws.level >= 3)],
  ['threat_recent', 'enemy seen near the own HQ: 1 just now, 0 after RECENT s (story 01: a hit with no raider lately is a volley)', (f) => recent(f.now, f.threatAt, RECENT)],
  ['artillery_group', '1 when the target of a ready Scorpion is a seen group of enemy units (else their HQ or last building)', (f) => +!!f.artyGroup],
  // Version 3 (issue #139): the Beetle.
  ['own_mortar', 'own Beetles, live (also in a door) or queued / MORTAR_SCALE', (f) => (f.mortars ?? f.own.mortar ?? 0) / MORTAR_SCALE],
  ['enemy_mortar', 'enemy Beetles in sight or seen lately / MORTAR_SCALE', (f) => (f.foe.mortar ?? 0) / MORTAR_SCALE],
  ['afford_mortar', '1 when money minus repair owed pays a Beetle', (f) => +canAfford(f.money - f.owed, 'mortar')],
  ['enemy_badger_seen', '1 when a standing enemy gun turret (Badger) was seen', (f) => +!!f.foeBadgerSeen],
  // Version 4 (issue #140): the Lynx.
  ['own_lynx', 'own Lynxes, live (also in a door) or queued / LYNX_SCALE', (f) => (f.lynxes ?? f.own.lynx ?? 0) / LYNX_SCALE],
  ['afford_lynx', '1 when money minus repair owed pays a Lynx', (f) => +canAfford(f.money - f.owed, 'lynx')],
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

const FACTS_OF = new WeakMap(); // mask -> the facts observe() saw it with

/** The observation vector of facts `f` (OBSERVATION order, each clamped to 0..1). */
export function observe(f, mask = maskOf(f)) {
  FACTS_OF.set(mask, f); // issue #271: fallbackPolicy(mask) reads the loadout from these facts (bot.js observes before it plays)
  const v = new Float32Array(FEATURES.length + VALID.length);
  for (let i = 0; i < FEATURES.length; i++) v[i] = clamp(FEATURES[i][2](f));
  for (let i = 1; i < mask.length; i++) v[FEATURES.length + i - 1] = +mask[i];
  return v;
}

/** The level of the own finished building a kind is bought at, by that building (kinds.js buyAt); 0: none stands. */
const LEVEL_AT = {
  hq: (f) => +(f.hqHp > 0),
  workshop: (f) => (f.ws?.built >= 1 ? f.ws.level : 0),
  tankWorks: (f) => +!!f.tankWorks,
};
/** Whether facts `f` show a finished building that makes `kind`. */
export const canMake = (f, kind) => LEVEL_AT[KINDS[kind].buyAt](f) >= KINDS[kind].needLevel;

/** Which actions are valid now (impossible or a no-op are not): an array of booleans in ACTIONS order. `wait` always is. */
export function maskOf(f) {
  const free = f.money - f.owed, s = STRUCT();
  const room = f.pending === 0 && f.live + f.pending < RULES.unitCap; // one unit in the queue at a time, and the cap
  const buy = (k) => !!KINDS[k] && room && canAfford(free, k) && canMake(f, k) // the Mule ('salvage') is retired (#294): never valid
    && !(k === 'buggy' && ((f.own.buggy ?? 0) >= BUGGY_MAX || f.now < f.buggyAt)) // a lost scout is replaced only after the cooldown
    && !(k === 'artillery' && (f.noArtillery || (f.own.artillery ?? 0) >= ARTY_MAX))
    && !(k === 'mortar' && KINDS.mortar.max && (f.mortars ?? f.own.mortar ?? 0) >= KINDS.mortar.max); // kinds.js max (issue #139: the sim refuses more)
  const w = f.ws, upgradable = !!(w && w.built >= 1 && !(w.upgrade > 0)) && f.now >= f.upgradeAt && f.now >= UPGRADE_FROM;
  const turret = (k) => f.hqHp > 0 && f.turrets < Math.min(TURRET_MAX, RULES.turretCap) && free >= s[k].cost && f.now >= f.placeAt && !f.placing; // 
  return ACTIONS.map((a) => {
    if (a === 'wait') return true;
    if (BUY_KIND[a]) return buy(BUY_KIND[a]) && allows(f.loadout, BUY_KIND[a]); // issue #271: only within its loadout (loadout.js; null: every unit)
    if (a === 'place_workshop') return madeAt(f, 'workshop') && !f.ws && f.hqHp > 0 && free >= s.workshop.cost && f.now >= f.placeAt && !f.placing; // not while a placement is on its way
    if (a === 'upgrade_workshop') return upgradable && (w.level === 1 ? f.needsLevel2 && madeAt(f, 'workshop', 2) && free >= s.workshop.upgradeCost // level 2: something to buy there
      : w.level === 2 && (f.own.artillery ?? 0) > 0 && free >= s.workshop.rackCost); // the Rocket rack (story 01): only with a Scorpion to fire it
    if (TURRET_OF[a]) return turret(TURRET_OF[a]);
    if (a === 'defend_base') return f.fighting > 0 && f.raiderNear && f.now < lastHit(f) + DEFEND_FOR && f.now >= f.defendUntil; // hit lately, a raider seen, not defending yet
    if (a === 'attack_enemy') return !f.striking && f.fighting >= 2 && f.strikeable;
    if (a === 'scout') return f.idleScouts > 0;
    if (a === 'fire_volley') return !f.noArtillery && f.artyReady > 0;
    return false;
  });
}

/** Issue #271: true when the loadout of facts `f` (null: every unit) holds a kind made at `building` from `level` that this bot may buy
 * (not the Scorpion with `artillery: false`), so building or upgrading it buys something. */
const madeAt = (f, building, level = 1) => makesAt(f.noArtillery && f.loadout ? f.loadout.filter((k) => k !== BUY_KIND.buy_scorpion) : f.loadout, building, level);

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
// With a loadout (facts `f`, issue #271) it buys the first unit of the loadout it can buy now, else places or upgrades the Workshop
// that unit needs; without one it plays as it always did (a light). `f` defaults to the facts observe() saw `mask` with.
export function fallbackPolicy(mask, f = FACTS_OF.get(mask) ?? null) {
  if (mask[ACTION.attack_enemy]) return ACTION.attack_enemy;
  if (!f?.loadout) return mask[ACTION.buy_light] ? ACTION.buy_light : ACTION.wait;
  const buyOf = Object.fromEntries(Object.entries(BUY_KIND).map(([a, k]) => [k, ACTION[a]]));
  for (const k of f.loadout) if (buyOf[k] !== undefined && mask[buyOf[k]]) return buyOf[k];
  for (const k of f.loadout) {
    if (KINDS[k].buyAt !== 'workshop' || buyOf[k] === undefined || (f.noArtillery && k === BUY_KIND.buy_scorpion)) continue;
    if (mask[ACTION.place_workshop]) return ACTION.place_workshop;
    if (KINDS[k].needLevel >= 2 && mask[ACTION.upgrade_workshop]) return ACTION.upgrade_workshop;
  }
  return ACTION.wait;
}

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
