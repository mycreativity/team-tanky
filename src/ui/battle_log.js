// The battle log (issue #137): a live list at the bottom left of what happens in the match, from the events the page
// already gets (the sandbox's drained sim events and the online snapshots' events: play.events in main.js), so the fog of
// war already applies: the sandbox filters them with vision.js eventVisibleTo and maskEvent (as the server does for the
// online match) before they get here, and a destroyed unit's killer is named only when the event still carries it.
// The model is pure (no DOM; Node tests it); the view at the bottom (createBattleLog) is the page's.
//
// A line is {at, time, actor, text}: `actor` is the bold part ("Your Bison", "Enemy Hare"), `text` the rest ("destroyed a
// Hare"), `time` the match clock "m:ss" counting down as the match HUD's (from `time`, the elapsed match seconds), `at` the seconds the page drew it. Lines
// expire LINE_TTL seconds after they came; the newest are kept, at most `max` shown (fewer on a small screen: maxLines).
// Events (the capture points are gone since #53, so there is no capture line): a unit or a building destroyed (by whom,
// when the event says), a building finished, a unit built, your HQ or Workshop under attack (one line a
// ATTACK_GAP seconds), a Workshop upgraded. Enemy lines come only for what the events tell (the fog's work).

import { STRUCTURE_ID } from '../sim/structures.js';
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
      const victim = e.kind === 'hq' ? 'HQ' : e.id >= STRUCTURE_ID ? structureName(e.kind) : unitName(e.kind);
      const target = `${owner(own)} ${victim}`;
      let by = null; // the killer: an HQ's turret (id < 0), a building, or a tank
      if (e.by < 0) by = { own: -1 - e.by === side, name: DEFENCE_NAME };
      else if (e.by >= STRUCTURE_ID) { const s = structure(e.by); if (s) by = { own: s.side === side, name: structureName(s.kind) }; }
      else if (e.by >= 0) { const k = kindOf?.(e.by); if (k) by = { own: !own, name: unitName(k) }; } // a tank kills across sides
      if (!by) return { actor: target, text: 'was destroyed' };
      return { actor: `${owner(by.own)} ${by.name}`, text: `destroyed ${own ? 'your' : `${article(victim)}`} ${victim}` };
    }
    case 'finished': return { actor: `${owner(own)} ${structureName(e.kind)}`, text: 'is built' };
    case 'upgraded': return { actor: `${owner(own)} Workshop`, text: `is upgraded to level ${e.level}` };
    case 'built': return { actor: own ? 'You' : 'Enemy', text: `built ${article(unitName(e.kind))} ${unitName(e.kind)}` };
    default: return null;
  }
}

/** The name of your HQ or Workshop that `e` damages ('HQ' | 'Workshop' with its key), else null. */
function attacked(e, side, structures) {
  if (e.type !== 'hit' || !(e.damage > 0)) return null;
  if (e.id === -1 - side) return { key: e.id, name: 'HQ' };
  if (e.id >= STRUCTURE_ID) {
    const s = structures.find((k) => k.id === e.id);
    if (s && s.side === side && s.kind === 'workshop') return { key: e.id, name: 'Workshop' };
  }
  return null;
}

/**
 * The log's model. feed(events, ctx) per drawn frame with ctx {side, now (seconds, any steady clock), time (match
 * seconds elapsed), structures, kindOf}; lines[] the live ones, oldest first. feed returns true when the list changed.
 */
export function createLogModel() {
  let lines = [];
  const lastAttack = new Map(); // building key -> `now` of its last line
  return {
    get lines() { return lines; },
    reset() { lines = []; lastAttack.clear(); },
    /** Drops the lines older than LINE_TTL at `now`; true when any went. */
    expire(now) {
      const n = lines.length;
      lines = lines.filter((l) => now - l.at < LINE_TTL);
      return lines.length !== n;
    },
    feed(events, { side, now, time, structures = [], kindOf }) {
      if (side !== 0 && side !== 1) return false;
      let changed = this.expire(now);
      for (const e of events) {
        let l = lineOf(e, side, structures, kindOf);
        if (!l) {
          const a = attacked(e, side, structures);
          if (!a || now - (lastAttack.get(a.key) ?? -Infinity) < ATTACK_GAP) continue;
          lastAttack.set(a.key, now);
          l = { actor: `Your ${a.name}`, text: 'is under attack' };
        }
        lines.push({ at: now, time: clockText(RULES.matchTime - time), ...l });
        changed = true;
      }
      if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
      return changed;
    },
  };
}

/** The opacity of line `i` of `n` (oldest first): the newest 1, each older 0.1 less. */
export const lineOpacity = (i, n) => Math.max(0.3, 1 - OPACITY_STEP * (n - 1 - i));

// ---- the view -------------------------------------------------------------------------------------------------
const SWIPE_PX = 40; // a horizontal drag this far hides (over the log) or opens (from the tab)

/**
 * The log's DOM (#battle-log, a fixed layer with no pointer events: taps reach the map) and its edge tab. `open` /
 * `setOpen` the remembered choice (settings 'battleLog'). The swipe left is watched on the document without stopping
 * anything, so the map under it sees the same touch.
 * @returns {{element: HTMLElement, update(events, ctx, size): void, reset(): void, setOpen(open: boolean): void}}
 */
export function createBattleLog({ open, setOpen }) {
  const model = createLogModel();
  const element = document.createElement('div');
  element.id = 'battle-log';
  const list = document.createElement('div');
  list.className = 'battle-log-lines';
  list.setAttribute('role', 'log');
  const tab = document.createElement('button');
  tab.type = 'button';
  tab.className = 'battle-log-tab';
  tab.textContent = '›';
  tab.title = 'Show the battle log';
  tab.setAttribute('aria-label', 'Show the battle log');
  element.append(list, tab);
  document.body.appendChild(element);

  let isOpen = open(), max = MAX_LINES, shown = '', active = false;
  const apply = () => { element.dataset.state = isOpen && active ? 'open' : isOpen ? 'idle' : 'closed'; };
  function choose(v) { if (v === isOpen) return; isOpen = v; setOpen(v); apply(); }

  // The tab: a tap or a swipe right opens it.
  let tabStart = null;
  tab.addEventListener('pointerdown', (e) => { tabStart = { id: e.pointerId, x: e.clientX }; try { tab.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ } }); // captured: the move follows the finger off the 12 px tab
  tab.addEventListener('pointermove', (e) => { if (tabStart?.id === e.pointerId && e.clientX - tabStart.x >= SWIPE_PX) { tabStart = null; choose(true); } });
  tab.addEventListener('pointerup', () => { tabStart = null; });
  tab.addEventListener('click', () => choose(true));

  // A swipe left that starts over the open log hides it.
  let drag = null;
  document.addEventListener('pointerdown', (e) => {
    if (!isOpen || !active) return;
    const r = list.getBoundingClientRect();
    drag = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (dx <= -SWIPE_PX && Math.abs(dy) < -dx) { drag = null; choose(false); }
  }, true);
  for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { drag = null; }, true);

  function render() {
    const ls = model.lines.slice(-max);
    const key = ls.map((l) => l.at + l.actor + l.text).join('|');
    if (key === shown) return;
    shown = key;
    list.replaceChildren(...ls.map((l, i) => {
      const row = document.createElement('div');
      row.className = 'battle-log-line';
      row.style.opacity = String(lineOpacity(i, ls.length));
      const t = document.createElement('span'); t.className = 'battle-log-time'; t.textContent = l.time;
      const a = document.createElement('b'); a.textContent = l.actor;
      row.append(t, ' ', a, ' ', l.text);
      return row;
    }));
  }

  apply();
  return {
    element,
    /** Once per drawn frame: `events` this frame's, ctx as the model's feed (side null: no match, the log hides). */
    update(events, ctx, size) {
      active = ctx.side === 0 || ctx.side === 1;
      max = maxLines(size.width, size.height);
      if (active) { if (events.length) model.feed(events, ctx); else model.expire(ctx.now); } else model.reset();
      apply();
      render();
    },
    reset() { model.reset(); shown = ''; list.replaceChildren(); },
    setOpen(v) { isOpen = v; apply(); },
  };
}
