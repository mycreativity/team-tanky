// Tabs for the docked sheets (issue #107): the settings sheet, the debug panel and How to play. A row of
// segmented buttons (role tablist) in the sheet's head and one pane per tab in its body; only the chosen
// pane shows. The chosen tab is remembered for the session (sessionStorage, so a debug panel that reloads
// the page for a quality level comes back on the same tab; memory when storage is missing or throws).
// The body marks `data-more` while there is more below it to scroll to (style.css fades its foot).
// pickTab is pure (Node tests); createTabs is DOM only.

/** The tab to show: the remembered one when it is still a tab, else `fallback` (the first tab by default). */
export function pickTab(names, remembered, fallback = names[0]) {
  return names.includes(remembered) ? remembered : fallback;
}

const memory = new Map(); // key -> tab, when sessionStorage is missing
function recall(key) {
  try { const v = globalThis.sessionStorage?.getItem(key); if (v) return v; } catch { /* private mode */ }
  return memory.get(key) ?? null;
}
function remember(key, name) {
  memory.set(key, name);
  try { globalThis.sessionStorage?.setItem(key, name); } catch { /* kept in memory */ }
}

/**
 * @param {{names: string[], key: string, label: string, body: HTMLElement}} opts
 *   names: the tabs in order (their labels); key: where the choice is remembered; label: the tablist's
 *   accessible name; body: the scrolling element the panes go in
 * @returns {{list: HTMLElement, panes: Record<string, HTMLElement>, select(name: string): void,
 *   current(): string, refresh(): void}} refresh: measure the body again (after it was shown or filled)
 */
export function createTabs({ names, key, label, body }) {
  const list = document.createElement('div');
  list.className = 'sheet-tabs';
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', label);
  const id = key.replace(/[^a-z0-9]+/gi, '-');
  const buttons = {}, panes = {};
  for (const name of names) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sheet-tab';
    b.setAttribute('role', 'tab');
    b.id = `${id}-tab-${name.toLowerCase()}`;
    b.textContent = name;
    b.dataset.tab = name;
    const pane = document.createElement('div');
    pane.className = 'sheet-pane';
    pane.setAttribute('role', 'tabpanel');
    pane.id = `${id}-pane-${name.toLowerCase()}`;
    pane.dataset.tab = name;
    pane.setAttribute('aria-labelledby', b.id);
    b.setAttribute('aria-controls', pane.id);
    b.addEventListener('click', () => select(name));
    buttons[name] = b;
    panes[name] = pane;
    list.append(b);
    body.append(pane);
  }
  // left and right arrows move between the tabs (the tablist pattern)
  list.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = names[(names.indexOf(current) + step + names.length) % names.length];
    select(next);
    buttons[next].focus({ preventScroll: true });
  });

  const refresh = () => {
    const more = body.scrollTop + body.clientHeight < body.scrollHeight - 2;
    if (more !== ('more' in body.dataset)) body.toggleAttribute('data-more', more);
  };
  body.addEventListener('scroll', refresh, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(refresh).observe(body);

  let current = null;
  function select(name) {
    current = pickTab(names, name);
    for (const n of names) {
      const on = n === current;
      buttons[n].setAttribute('aria-selected', String(on));
      buttons[n].tabIndex = on ? 0 : -1;
      panes[n].hidden = !on;
    }
    body.scrollTop = 0;
    remember(key, current);
    refresh();
  }
  select(pickTab(names, recall(key)));
  return { list, panes, select, current: () => current, refresh };
}
