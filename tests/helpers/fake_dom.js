// A page small enough for the tests of the messages (#492): elements that keep what is written to them, and count it. No layout: `box` says what a read gives.

/** @returns {{doc: object, writes(): number, reset(): void}} */
export function fakeDom() {
  let writes = 0;
  const counted = (o) => new Proxy(o, { set(t, k, v) { writes++; t[k] = v; return true; } });
  function make(tag) {
    const classes = new Set(), attrs = {}, on = {};
    const el = counted({
      tag, id: '', hidden: false, textContent: '', children: [], dataset: counted({}), style: counted({}), offsetHeight: 18, offsetWidth: 100, onclick: null,
      get className() { return [...classes].join(' '); }, set className(v) { classes.clear(); for (const c of v.split(' ')) if (c) classes.add(c); },
      classList: { add: (...c) => { writes++; c.forEach((x) => classes.add(x)); }, remove: (...c) => { writes++; c.forEach((x) => classes.delete(x)); }, contains: (c) => classes.has(c),
        toggle: (c, yes = !classes.has(c)) => { writes++; if (yes) classes.add(c); else classes.delete(c); } },
      setAttribute(k, v) { writes++; attrs[k] = v; }, getAttribute: (k) => attrs[k] ?? null,
      append(...c) { writes++; el.children.push(...c); }, replaceChildren(...c) { writes++; el.children = c; },
      appendChild(c) { el.append(c); return c; },
      insertBefore(c, before) { writes++; const i = el.children.indexOf(before); el.children.splice(i < 0 ? el.children.length : i, 0, c); },
      addEventListener(type, fn) { (on[type] ??= []).push(fn); },
      click() { el.onclick?.({}); for (const fn of on.click ?? []) fn({ stopPropagation() {} }); },
      find(name) { for (const c of el.children) { if (!c.tag) continue; if (c.classList.contains(name)) return c; const f = c.find(name); if (f) return f; } return null; },
      querySelector: (s) => el.find(s.slice(1)),
    });
    return el;
  }
  const byId = {}, body = make('body');
  const doc = { body, defaultView: null, createElement: make, createElementNS: (ns, tag) => make(tag), getElementById: (id) => (byId[id] ??= make('div')) };
  return { doc, writes: () => writes, reset() { writes = 0; } };
}

/** Timers that run by hand: pass(ms). */
export function fakeTimers() {
  let now = 0, n = 0;
  const all = new Map();
  return {
    setTimer(fn, ms) { all.set(++n, { fn, at: now + ms }); return n; },
    clearTimer(id) { all.delete(id); },
    pass(ms) { now += ms; for (const [id, t] of [...all]) if (t.at <= now) { all.delete(id); t.fn(); } },
    get waiting() { return all.size; },
  };
}
