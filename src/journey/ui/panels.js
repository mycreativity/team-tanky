// Panels, dialogs, sheets, tabs, bars and the strip of the journey (#267). Style: ui.css.

import { h, cx } from './dom.js';
import { iconButton } from './steel.js';

/** tone 'glass' (over the hangar) | 'steel' (the rack, a dialog: with a bolt in every corner). */
export const panel = ({ tone = 'glass', class: name = '' } = {}, ...children) => h('div', { class: cx('j-panel', `j-panel-${tone}`, name) }, tone === 'steel' && [1, 2, 3, 4].map(() => h('i', { class: 'j-rivet', 'aria-hidden': 'true' })), ...children);

let ids = 0;
/** A question over the screen. `actions`: plates, the main one first. A tap beside it: onClose. The element goes to router.dialog. */
export function dialog({ title, text = null, body = null, actions = [], onClose = null }) {
  const id = `j-title-${++ids}`;
  const box = panel({ tone: 'steel', class: 'dialog-box' }, h('h2', { class: 'dialog-title', id }, title), text && h('p', { class: 'dialog-text' }, text), body, h('div', { class: 'dialog-actions' }, ...actions));
  const el = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id }, box);
  if (onClose) el.addEventListener('click', (e) => { if (e.target === el) onClose(); });
  return el;
}

/** A sheet from the right, the height of the screen. */
export function sheet({ title, body = [], onClose = null }) {
  const id = `j-title-${++ids}`;
  const el = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id },
    h('div', { class: 'sheet-box' }, h('header', { class: 'sheet-head' }, h('h2', { class: 'dialog-title', id }, title), iconButton({ name: 'close', label: 'Close', onTap: onClose })), h('div', { class: 'sheet-body' }, ...[body].flat())));
  if (onClose) el.addEventListener('click', (e) => { if (e.target === el) onClose(); });
  return el;
}

/** items [{id, label, disabled?}]. onChange(id) after a tap or an arrow key. el.select(id) sets it without onChange. */
export function tabs({ items, selected = items[0].id, onChange = () => {}, label = null, states = {} }) {
  const buttons = items.map((t) => h('button', { type: 'button', role: 'tab', class: cx('tab', states[t.id]), disabled: t.disabled, 'data-id': t.id, onclick: () => pick(t.id) }, t.label));
  const el = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label, onkeydown(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const open = buttons.filter((b) => !b.disabled);
    const next = open[(open.findIndex((b) => b.dataset.id === selected) + step + open.length) % open.length];
    e.preventDefault(); next.focus(); pick(next.dataset.id);
  } }, ...buttons);
  el.select = (id) => {
    selected = id;
    for (const b of buttons) { const on = b.dataset.id === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  };
  function pick(id) { if (id !== selected) { el.select(id); onChange(id); } }
  el.select(selected);
  return el;
}

/** A bar of 0 to 1. `set(value)`; the movement is the style's. label: what a screen reader says. */
export function progressBar({ value = 0, label }) {
  const fill = h('i');
  const el = h('div', { class: 'j-progress', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill);
  el.set = (v) => {
    const f = Math.min(1, Math.max(0, v || 0));
    fill.style.transform = `scaleX(${f})`;
    el.setAttribute('aria-valuenow', String(Math.round(f * 100)));
  };
  el.set(value);
  return el;
}

/** The line at the top while the connection is lost, or the server is in maintenance. */
export const STRIP_TEXT = { offline: 'No connection. Trying again…', maintenance: 'Back in a moment. We are working on the game.' };
export function strip({ text = STRIP_TEXT.offline } = {}) {
  const words = h('span', {}, text);
  const el = h('div', { class: 'j-strip', role: 'status' }, h('i', { 'aria-hidden': 'true' }), words);
  el.set = (conn) => { el.hidden = !STRIP_TEXT[conn]; if (STRIP_TEXT[conn]) words.textContent = STRIP_TEXT[conn]; };
  return el;
}

/** A short line at the foot that goes away by itself: an action that did not work. Saying it returns what takes it away again, if no other line came since (#493). */
export function createToast(root, { ms = 3500 } = {}) {
  let timer = 0, said = 0;
  const el = h('div', { class: 'j-toast', role: 'status', hidden: true });
  root.append(el);
  return (text, { ms: stay = ms } = {}) => {
    const mine = ++said;
    el.textContent = text; el.hidden = false; clearTimeout(timer); timer = setTimeout(() => { el.hidden = true; }, stay);
    return () => { if (said === mine) { el.hidden = true; clearTimeout(timer); } };
  };
}
