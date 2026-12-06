// The options bar: buttons for what the selected units can be set to, bottom centre (style.css
// #options). One def per option; a unit kind that needs a new option adds a def, this code stays.
// The pure part (OPTION_DEFS, optionButtons, toggleTarget) has Node tests; createOptionsBar is the
// thin DOM layer, which writes the DOM only when the list of buttons or a state changes.
//
// Automatic (toggle) applies to the selected salvage tanks only; it shows on only when all of them
// are on. A tap sets all of them to the opposite of what is shown.

export const OPTION_DEFS = [{ id: 'auto', label: 'Automatic', toggle: true, appliesTo: (u) => u.kind === 'salvage' }];

/** The buttons for `units` (the selected ones): [{id, label, toggle, on, ids}], none when no def applies. */
export function optionButtons(units, defs = OPTION_DEFS) {
  const out = [];
  for (const def of defs) {
    const ids = [];
    let on = true;
    for (const u of units) {
      if (!def.appliesTo(u)) continue;
      ids.push(u.id);
      if (!(def.isOn ? def.isOn(u) : u[def.id])) on = false;
    }
    if (ids.length) out.push({ id: def.id, label: def.label, toggle: def.toggle, on, ids });
  }
  return out;
}

/** What a tap on `button` sets its units to. */
export const toggleTarget = (button) => !button.on;

/**
 * @param {HTMLElement} parent the game's buttons layer
 * @param {{onToggle(id: string, ids: number[], on: boolean): void}} opts
 */
export function createOptionsBar(parent, { onToggle }) {
  const element = document.createElement('div');
  element.id = 'options';
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', 'Options for the selected tanks');
  element.hidden = true;
  parent.appendChild(element);
  let sig = []; // per def: [count, on, hash of the ids], to see a change without allocating
  const now = OPTION_DEFS.map(() => [0, 1, 0]);
  return {
    element,
    /** Call every frame with the selected units; allocates and writes the DOM only when the buttons change. */
    update(selected) {
      let changed = sig.length !== now.length;
      OPTION_DEFS.forEach((def, i) => {
        const n = now[i];
        n[0] = 0; n[1] = 1; n[2] = 0;
        for (let k = 0; k < selected.length; k++) {
          const u = selected[k];
          if (!def.appliesTo(u)) continue;
          n[0]++; n[2] = (n[2] * 31 + u.id) | 0;
          if (!(def.isOn ? def.isOn(u) : u[def.id])) n[1] = 0;
        }
        const o = sig[i];
        if (!o || o[0] !== n[0] || o[1] !== n[1] || o[2] !== n[2]) changed = true;
      });
      if (!changed) return;
      sig = now.map((n) => n.slice());
      element.replaceChildren();
      for (const b of optionButtons(selected)) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'option-button';
        el.textContent = b.label;
        if (b.toggle) el.setAttribute('aria-pressed', String(b.on));
        el.addEventListener('click', () => onToggle(b.id, b.ids, toggleTarget(b)));
        element.appendChild(el);
      }
      element.hidden = !element.firstChild;
    },
  };
}
