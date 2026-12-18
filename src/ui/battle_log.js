// The battle log (issue #137): a live list at the bottom left of what happens in the match, from the events the page
// already gets (the sandbox's drained sim events and the online snapshots' events: play.events in main.js), so the fog of
// war already applies: the sandbox filters them with vision.js eventVisibleTo and maskEvent (as the server does for the
// online match) before they get here, and a destroyed unit's killer is named only when the event still carries it.
// The model is pure (no DOM; Node tests it); the view at the bottom (createBattleLog) is the page's.
//
// A line is {at, time, actor, text}: `actor` is the bold part ("Your Bison", "Enemy Hare"), `text` the rest ("destroyed a
// Hare"), `time` the match clock "m:ss" counting down as the match HUD's (from `time`, the elapsed match seconds), `at` the seconds the page drew it. Lines
// expire LINE_TTL seconds after they came; the newest are kept, at most `max` shown (fewer on a small screen: maxLines). After the result they stay for the end card until a rematch.
// Events (the capture points are gone since #53, so there is no capture line): a unit or a building destroyed (by whom,
// when the event says), a building finished, a unit built, your HQ, Workshop or Tank Works under attack (one line a
// ATTACK_GAP seconds), a Workshop upgraded. Enemy lines come only for what the events tell (the fog's work).

import { STRUCTURES, STRUCTURE_ID } from '../sim/structures.js';
import { RULES } from '../sim/rules.js';
import { structureName, unitName, DEFENCE_NAME } from './names.js';

export const LINE_TTL = 12; // seconds a line stays
export const ATTACK_GAP = 8; // seconds between two "under attack" lines for the same building
export const MAX_LINES = 8;
const OPACITY_STEP = 0.1; // newest 1 .. 8th 0.3 (the brand file's Battle log)

/** How many lines fit a `width` x `height` screen (CSS px): 8 on a phone in landscape and up, fewer on a short or narrow one. */
export function maxLines(width, height) {
  if (height < 300) return 3;
  if (height < 360 || width < 560) return 5;
  return MAX_LINES;
}

/** Clock "m:ss" for `seconds` left. */
export function clockText(seconds) {
  const s = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const WAITS = { money: 'money', needs: 'the HQ', power: 'power' };
const owner = (own) => (own ? 'Your' : 'Enemy');
const article = (name) => (/^(HQ|[AEIOU])/i.test(name) ? 'an' : 'a');

/**
 * The line {actor, text} for event `e` as `side` reads it, or null (nothing to say). `structures` the known buildings
 * [{id, side, kind}]; `kindOf(id)` a unit's kind, or undefined for a shooter the page does not know.
 */
export function lineOf(e, side, structures, kindOf) {
  if (side !== 0 && side !== 1) return null;
  const own = e.side === side;
  const structure = (id) => structures.find((s) => s.id === id);
  switch (e.type) {
    case 'destroyed': {
      const victim = e.id >= STRUCTURE_ID ? structureName(e.kind) : unitName(e.kind);
      const target = `${owner(own)} ${victim}`;
      let by = null; // the killer: a building (an HQ by its launcher's name), or a tank
      if (e.by >= STRUCTURE_ID) { const s = structure(e.by); if (s) by = { own: s.side === side, name: s.kind === 'hq' ? DEFENCE_NAME : structureName(s.kind) }; }
      else if (e.by >= 0) { const k = kindOf?.(e.by); if (k) by = { own: !own, name: unitName(k) }; } // a tank kills across sides
      if (!by) return { actor: target, text: 'was destroyed' };
      return { actor: `${owner(by.own)} ${by.name}`, text: `destroyed ${own ? 'your' : `${article(victim)}`} ${victim}` };
    }
    case 'finished': return { actor: `${owner(own)} ${structureName(e.kind)}`, text: 'is built' };
    case 'placed': return { actor: `${owner(own)} ${structureName(e.kind)}`, text: e.kind === 'hq' && own ? 'is placed' : 'is started' };
    case 'jobWaits': return { actor: 'Your Mule', text: `waits for ${WAITS[e.reason] ?? 'a moment'}` };
    case 'jobEnded': {
      const what = e.kind === 'cable' || e.job === 'cable' || e.job === 'mend' ? 'cable' : structureName(e.kind);
      switch (e.reason) {
        case 'order': return { actor: 'Your Mule', text: `stopped the ${what}${e.refund > 0 ? ', money back' : ''}` };
        case 'blocked': return { actor: 'Your Mule', text: `cannot build the ${what} there` };
        case 'unreachable': return { actor: 'Your Mule', text: `cannot reach the ${what}` };
        case 'locked': return { actor: 'Your Mule', text: `cannot build the ${what} yet` };
        case 'power': return { actor: 'Your Mule', text: `stopped the ${what}: no power` };
        case 'gone': return { actor: 'Your Mule', text: `stopped the ${what}: it fell` };
        default: return null; // 'dead': the unit's loss has its own line
      }
    }
    case 'cableCut': return { actor: `${owner(own)} cable`, text: 'was cut' };
    case 'cableMended': return { actor: `${owner(own)} cable`, text: 'is mended' };
    case 'cableLaid': return { actor: `${owner(own)} cable`, text: 'is laid' };
    case 'upgraded': return { actor: `${owner(own)} ${structureName(e.kind ?? 'workshop')}`, text: `is upgraded to level ${e.level}` }; // the Workshop or the Tank Works (#249)
    case 'muleUpgraded': return own ? { actor: 'Your Mule', text: 'is upgraded: it builds turrets' } : null; // issue #242 (own side only, vision.js)
    case 'intercept': return e.hit ? { actor: `${owner(own)} ${unitName('airdefence')}`, text: own ? 'shot a shell down' : 'shot your shell down' } : null; // issue #246
    case 'built': return { actor: own ? 'You' : 'Enemy', text: `built ${article(unitName(e.kind))} ${unitName(e.kind)}` };
    default: return null;
  }
}

/** Your HQ, Workshop or Tank Works that `e` damages as {key, name}, else null. */
function attacked(e, side) {
  if (e.type !== 'hit' || !(e.damage > 0) || e.side !== side || !STRUCTURES[e.kind]?.vital) return null;
  return { key: e.id, name: structureName(e.kind) };
}

const NO_STRUCTURES = Object.freeze([]);
const SOURCES = new Set(['hq', 'plant']); // give power, never lose it

/**
 * The log's model. feed(events, ctx) per drawn frame with ctx {side, now (seconds, any steady clock), time (match
 * seconds elapsed), structures, kindOf}; lines[] the live ones, oldest first. feed returns true when the list changed;
 * `version` counts the changes (the view draws when it moves). Nothing is allocated on a frame that changes nothing.
 */
export function createLogModel() {
  const lines = [];
  const lastAttack = new Map(); // building key -> `now` of its last line
  let version = 0;
  const wasOn = new Map(); // own finished building id -> true while it had power
  return {
    get lines() { return lines; },
    get version() { return version; },
    reset() { if (lines.length) version++; lines.length = 0; lastAttack.clear(); wasOn.clear(); },
    /** "no power" lines (#236): an own finished building that had power and has none now. No event says it, so the page's list is watched. True when a line came. */
    power({ side, now, time, structures = NO_STRUCTURES }) {
      let changed = false;
      for (const s of structures) {
        if (s.side !== side || SOURCES.has(s.kind) || !(s.built >= 1) || s.ruin) continue;
        if (s.powered) { wasOn.set(s.id, true); continue; }
        if (!wasOn.get(s.id)) continue;
        wasOn.set(s.id, false);
        lines.push({ at: now, time: clockText(RULES.matchTime - time), actor: `Your ${structureName(s.kind)}`, text: 'has no power' });
        changed = true;
      }
      if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
      if (changed) version++;
      return changed;
    },
    /** Drops the lines older than LINE_TTL at `now`; true when any went. */
    expire(now) {
      let n = 0;
      while (n < lines.length && now - lines[n].at >= LINE_TTL) n++; // oldest first, so the expired ones are a prefix
      if (n) { lines.splice(0, n); version++; }
      return n > 0;
    },
    feed(events, { side, now, time, structures = NO_STRUCTURES, kindOf }) {
      if (side !== 0 && side !== 1) return false;
      let changed = false;
      for (const e of events) {
        let l = lineOf(e, side, structures, kindOf);
        if (!l) {
          const a = attacked(e, side);
          if (!a || now - (lastAttack.get(a.key) ?? -Infinity) < ATTACK_GAP) continue;
          lastAttack.set(a.key, now);
          l = { actor: `Your ${a.name}`, text: 'is under attack' };
        }
        lines.push({ at: now, time: clockText(RULES.matchTime - time), ...l });
        changed = true;
      }
      if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
      if (changed) version++;
      return changed;
    },
  };
}

/** The opacity of line `i` of `n` (oldest first): the newest 1, each older 0.1 less. */
export const lineOpacity = (i, n) => Math.max(0.3, 1 - OPACITY_STEP * (n - 1 - i));

/**
 * The log's state without a DOM (Node tests it): `isOn()` reads the Settings switch ('battleLog') on every update, so a change acts at once.
 * update(events, ctx, size) once per frame, ctx as the model's feed plus `ended` (the match has its result: the lines stay
 * for the end card, nothing expires, until a rematch). The log hides (state 'idle', lines dropped) outside a match and
 * starts over when the side changes (the sandbox's switch) or the match is new (reset()).
 * `state` is 'open' | 'closed' (switched off in Settings: nothing is drawn, no tab) | 'idle' (outside a match); `shown` the lines to draw.
 */
export function createLogController({ isOn }) {
  const model = createLogModel();
  let active = false, lastSide = null, max = MAX_LINES, changes = 0;
  const shown = [];
  let shownKey = '';
  const self = {
    get state() { return !active ? 'idle' : isOn() ? 'open' : 'closed'; },
    /** The lines to draw (the newest `max`, oldest first); the same array until `version` moves. */
    get shown() { return shown; },
    /** Moves when the drawn lines change (a new line, an expiry, a reset, the line count). */
    get version() { return changes; },
    reset() { model.reset(); },
    update(events, ctx, size) {
      active = ctx.side === 0 || ctx.side === 1;
      if (!active) { model.reset(); lastSide = null; } else {
        if (lastSide !== null && ctx.side !== lastSide) model.reset();
        lastSide = ctx.side;
        if (!ctx.ended) model.power(ctx);
        if (events.length) model.feed(events, ctx); else if (!ctx.ended) model.expire(ctx.now);
      }
      max = maxLines(size.width, size.height);
      const key = `${model.version}|${max}`;
      if (key !== shownKey) {
        shownKey = key;
        shown.length = 0;
        const ls = model.lines;
        for (let i = Math.max(0, ls.length - max); i < ls.length; i++) shown.push(ls[i]);
        changes++;
      }
    },
  };
  return self;
}

// ---- the view -------------------------------------------------------------------------------------------------

/**
 * The log's DOM (#battle-log, a fixed layer with no pointer events: taps reach the map). No edge tab and no swipe (#189):
 * the only switch is Settings' "Battle log" (the 'battleLog' setting, which `isOn` reads on every frame).
 * @returns {{element: HTMLElement, update(events, ctx, size): void, reset(): void}}
 */
export function createBattleLog({ isOn }) {
  const ctl = createLogController({ isOn });
  const element = document.createElement('div');
  element.id = 'battle-log';
  const list = document.createElement('div');
  list.className = 'battle-log-lines';
  list.setAttribute('role', 'log');
  element.append(list);
  document.body.appendChild(element);

  let drawn = -1;
  return {
    element,
    /** Once per drawn frame: `events` this frame's, ctx as the controller's update. */
    update(events, ctx, size) {
      ctl.update(events, ctx, size);
      if (element.dataset.state !== ctl.state) element.dataset.state = ctl.state;
      if (drawn === ctl.version) return;
      drawn = ctl.version;
      const ls = ctl.shown;
      list.replaceChildren(...ls.map((l, i) => {
        const row = document.createElement('div');
        row.className = 'battle-log-line';
        row.style.opacity = String(lineOpacity(i, ls.length));
        const t = document.createElement('span'); t.className = 'battle-log-time'; t.textContent = l.time;
        const a = document.createElement('b'); a.textContent = l.actor;
        row.append(t, ' ', a, ' ', l.text);
        return row;
      }));
    },
    reset() { ctl.reset(); },
  };
}
