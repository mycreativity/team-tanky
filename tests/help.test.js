// Story 15: every menu and options-bar button has a long-press text (ui/help.js), with its numbers from RULES.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELP_KEYS, helpText } from '../src/ui/help.js';
import { HOW_TO_PLAY } from '../src/ui/how_to_play.js';
import { BUY_KINDS } from '../src/ui/buy_panel.js';
import { OPTION_DEFS } from '../src/ui/options_bar.js';
import { STRUCTURES } from '../src/sim/structures.js';
import { RULES } from '../src/sim/rules.js';

test('every unit, building, option and [✕] has a help text', () => {
  const keys = [...BUY_KINDS.map((k) => `unit:${k}`), ...Object.keys(STRUCTURES).map((k) => `structure:${k}`), ...OPTION_DEFS.map((d) => `option:${d.id}`), 'close'];
  for (const k of keys) {
    assert.ok(HELP_KEYS.includes(k), k);
    assert.ok(helpText(k).length > 20, `${k}: ${helpText(k)}`);
  }
  assert.equal(helpText('nope'), '');
});

test('unit texts take their numbers from RULES', () => {
  const save = RULES.cost.light;
  RULES.cost.light = 123;
  try { assert.match(helpText('unit:light'), /Cost 123, hp \d+, range \d+ m/); } finally { RULES.cost.light = save; }
  assert.match(helpText('unit:bomber'), new RegExp(`hp ${RULES.bomber.hp}, blast damage ${RULES.bomber.bombDamage}, speed`), 'the Condor (#375): the damage of its one blast');
  assert.doesNotMatch(helpText('unit:uav'), /damage/, 'no gun, no damage line');
});

import { ROLE, STRUCTURE_ROLE, installHelp, describe, hideHelp, LONG_MS } from '../src/ui/help.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';

test('every unit kind and structure kind has a role line', () => {
  for (const k of UNIT_KINDS) assert.ok(ROLE[k]?.length > 10, `role of ${k}`);
  for (const k of Object.keys(STRUCTURES)) assert.ok(STRUCTURE_ROLE[k]?.length > 10, `role of ${k}`);
});

// A minimal DOM and timers, enough for installHelp and describe.
function fakeDom() {
  class El {
    constructor(tag) { Object.assign(this, { tagName: tag, children: [], parent: null, dataset: {}, attrs: {}, style: {}, hidden: false, textContent: '', id: '', offsetWidth: 120, offsetHeight: 30 }); }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    appendChild(c) { c.parent = this; this.children.push(c); return c; }
    remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
    get isConnected() { let e = this; while (e.parent) e = e.parent; return e === doc.body; }
    closest() { for (let e = this; e; e = e.parent) if (e.dataset.help) return e; return null; }
    contains(o) { for (; o; o = o.parent) if (o === this) return true; return false; }
    getBoundingClientRect() { return { left: 300, top: 200, width: 84, height: 64, bottom: 264 }; }
  }
  const find = (e, id) => (e.id === id ? e : e.children.reduce((a, c) => a ?? find(c, id), null));
  const listeners = {};
  const doc = {
    body: new El('body'), documentElement: { clientWidth: 844 },
    createElement: (t) => new El(t),
    getElementById: (id) => find(doc.body, id),
    addEventListener: (t, f) => { (listeners[t] ??= []).push(f); },
    fire(t, target, extra = {}) {
      const e = { target, clientX: 0, clientY: 0, pointerType: 'touch', stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }, ...extra };
      for (const f of listeners[t] ?? []) f(e);
      return e;
    },
  };
  let next = 1, pending = [];
  const timers = {
    setTimeout: (f, ms) => { pending.push({ id: next, f, ms }); return next++; },
    clearTimeout: (id) => { pending = pending.filter((p) => p.id !== id); },
    run: () => { const now = pending; pending = []; for (const p of now) p.f(); },
    get pending() { return pending; },
  };
  return { doc, timers, El };
}

test('installHelp: a long press shows the help, swallows that click, and the next click goes through', () => {
  const { doc, timers } = fakeDom();
  const saved = globalThis.document;
  globalThis.document = doc;
  try {
    const { tip } = installHelp(doc, timers);
    const b = doc.body.appendChild(doc.createElement('button'));
    describe(b, 'unit:light');
    assert.match(b.getAttribute('aria-describedby'), /^help-unit-light$/);
    assert.equal(doc.getElementById('help-unit-light').textContent, helpText('unit:light'), 'the aria text');
    doc.fire('pointerdown', b);
    assert.equal(timers.pending.length, 1);
    assert.equal(timers.pending[0].ms, LONG_MS);
    timers.run();
    assert.equal(tip.hidden, false);
    assert.equal(tip.textContent, helpText('unit:light'));
    doc.fire('pointerup', b);
    assert.equal(tip.hidden, true, 'letting go closes it');
    assert.equal(doc.fire('click', b).stopped, true, 'the click of that press is swallowed');
    timers.run();
    assert.equal(doc.fire('click', b).stopped, false, 'the next click goes through');
  } finally { globalThis.document = saved; }
});

test('installHelp: a short press, a move or a cancel shows nothing and leaves no timer; a disconnected button shows nothing; hideHelp hides', () => {
  const { doc, timers } = fakeDom();
  const { tip } = installHelp(doc, timers);
  const b = doc.body.appendChild(doc.createElement('button'));
  b.dataset.help = 'option:upgrade';
  doc.fire('pointerdown', b);
  doc.fire('pointerup', b);
  assert.ok(timers.pending.every((p) => p.ms === 0), 'the long-press timer is cleared');
  timers.run();
  assert.equal(tip.hidden, true);
  assert.equal(doc.fire('click', b).stopped, false, 'a short press clicks');
  doc.fire('pointerdown', b);
  doc.fire('pointermove', b, { clientX: 30, clientY: 0 });
  assert.equal(timers.pending.length, 0, 'a drag cancels');
  doc.fire('pointerdown', b);
  doc.fire('pointercancel', b);
  timers.run();
  assert.equal(tip.hidden, true);
  doc.fire('pointerdown', b);
  b.remove(); // its menu closed meanwhile
  timers.run();
  assert.equal(tip.hidden, true, 'nothing for a button that is gone');
  doc.body.appendChild(b);
  doc.fire('pointerdown', b);
  timers.run();
  assert.equal(tip.hidden, false);
  hideHelp();
  assert.equal(tip.hidden, true);
  assert.equal(doc.fire('contextmenu', b).prevented, true, 'no phone context menu on a long press');
});

test('#294: the HQ tooltip has no price and no build time (it stands from the start); no Mule, repair or cable help is left', async () => {
  const { helpText, HELP_KEYS } = await import('../src/ui/help.js');
  const t = helpText('structure:hq');
  assert.match(t, new RegExp(`Hp ${RULES.structure.hq.hp}`));
  assert.doesNotMatch(t, /Cost|builds in|undefined/);
  for (const k of HELP_KEYS) assert.doesNotMatch(helpText(k), /Mule|wreck|cable|[Rr]epair bay|undefined/, k);
});

test('#385: the help says that the extensions are part of the HQ: no health of their own, and none falls alone', () => {
  assert.match(helpText('structure:hq'), /extensions are part of it: one health/);
  for (const k of ['structure:extWheeled', 'structure:extTracked']) {
    assert.match(helpText(k), /a hit on it is a hit on the HQ/, k);
    assert.match(helpText(k), /Cost \d+K, builds in \d+ s\.$/, k);
    assert.doesNotMatch(helpText(k), /\bhp\b|One that falls/, k);
  }
  const base = HOW_TO_PLAY.find((c) => c.title === 'The base');
  assert.match(base.text, /extensions are part of it/);
});

test('#400: the help says that the player places every building, the extensions too, how near the HQ by the rules, and no rule that is gone (#309: also ahead of the HQ)', () => {
  const near = (kind) => new RegExp(`within ${RULES.build[STRUCTURES[kind].near]} m of (your HQ|it)`, 'i');
  for (const kind of ['extWheeled', 'extTracked', 'plant', 'gunTurret', 'rocketTurret']) {
    assert.match(helpText(`structure:${kind}`), near(kind), kind);
    assert.doesNotMatch(helpText(`structure:${kind}`), /\b(left|right)\b|ahead/, `${kind}: no fixed side`);
  }
  for (const kind of ['extWheeled', 'extTracked']) assert.match(helpText(`structure:${kind}`), /Place it against (your|the) HQ/, kind);
  const card = (title) => HOW_TO_PLAY.find((c) => c.title === title).text;
  assert.match(card('Your base'), /drag it or tap a spot.*Build/, 'how a building is placed (J08b)');
  assert.match(card('Who makes what'), new RegExp(`extensions stand within ${RULES.build.hallRadius} m of your HQ, turrets and Plants within ${RULES.build.hqRadius} m`));
});

test('the Owl (#390), its tile held: the words of J04q with the numbers of the rules, and what they claim', () => {
  assert.ok(helpText('unit:radar').startsWith('Owl. Radar vehicle, unarmed. Where it stands its mast comes up by itself in 4 s. Then it finds enemy units within 120 m, also in the fog, and the small map shows where they are, not what they are. A deployed Mantis and set-up Vipers in that circle add their own. A set-up Viper can fire at what it finds, up to 100 m away. It finds no drones and no Viper that hides. The enemy sees where a working radar stands. The mast goes down before it drives. Only one a side. Built at the wheeled extension.'));
  assert.equal(KINDS.radar.max, 1);
  assert.match(helpText('structure:extWheeled'), /builds the wheeled units: Hare, Fox, Jackal, Beetle, Scorpion, Mantis, Kestrel, Condor and Owl\. /);
});
