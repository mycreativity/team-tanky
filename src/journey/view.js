// The DOM side of the router (#267): screens, dialogs and sheets as layers in #journey, the keyboard's focus, and the hangar behind them.

export function createView({ root, store, stage = null }) {
  let from = null; // what had the focus before the dialog that has just gone
  let last = null; // ... before the screen that has just come on top: show() of that one runs before hide() of this one
  const layer = (kind) => root.querySelector(kind === 'screen' ? '.j-screens' : '.j-over');
  /** A dialog or sheet on top: everything under it is out of reach (Tab, a screen reader, a tap), the screens, the stage and the battle's
   *  own interface beside #journey; the page's notices and J08j stay (the list of journey.css's hangar rule). #283 review. */
  const KEEP = '#journey, #view, #loading, #rotate, #message, #update-notice, #new-version, #android-guide, .bs-lost, script, style, link';
  let covered = [];
  function cover(on) {
    for (const el of covered) el.inert = false;
    covered = [];
    if (!on) return;
    const doc = root.ownerDocument;
    const under = [root.querySelector('.j-screens'), root.querySelector('.j-stage'), ...(root.parentElement === doc?.body ? [...doc.body.children].filter((el) => !el.matches(KEEP)) : [])];
    for (const el of under) if (el && !el.inert) { el.inert = true; covered.push(el); }
  }
  return {
    add(entry) {
      const { el } = entry.screen;
      el.classList.add(`j-${entry.kind}`);
      el.hidden = true;
      entry.hidden = true;
      layer(entry.kind).append(el);
    },
    show(entry, isTop) {
      const { el } = entry.screen;
      const fresh = entry.hidden;
      entry.hidden = el.hidden = false;
      el.inert = !isTop; // under a dialog: in sight, not to be touched
      if (fresh) entry.screen.refresh?.(store.get());
      if (!isTop) return;
      root.classList.toggle('has-over', entry.kind !== 'screen');
      cover(entry.kind !== 'screen');
      root.classList.toggle('has-sheet', entry.kind === 'sheet');
      if (entry.kind === 'screen') stage?.still?.(!!entry.module.stage?.still); // a screen that covers the hangar whole: it stands still and draws nothing (#453)
      if (entry.kind === 'screen' && entry.module.stage && !entry.module.stage.still) {
        stage?.frame(entry.screen.frame?.() ?? entry.module.stage.frame ?? 'hub'); // a screen with more than one says which (the unit page's full screen)
        stage?.quiet(!!entry.module.stage.quiet);
      }
      const active = document.activeElement;
      if (fresh && entry.kind !== 'screen') entry.from = active;
      const back = entry.focus ?? from;
      entry.focus = from = null;
      last = active;
      if (active && active !== document.body && !root.contains(active)) return; // the install guide, the page's own notices
      if (back?.isConnected && el.contains(back)) back.focus({ preventScroll: true }); // where the player was
      if (!el.contains(document.activeElement)) { el.tabIndex = -1; el.focus({ preventScroll: true }); } // a new screen: its name is read, Tab starts in it
    },
    hide(entry) {
      if (entry.hidden) return;
      const { el } = entry.screen;
      entry.focus = el.contains(last) ? last : null;
      entry.hidden = el.hidden = true;
    },
    remove(entry) {
      entry.screen.el.remove();
      if (entry.kind === 'screen') return;
      from = entry.from ?? null; // show() of what is under it gives it back: until then that is inert
      root.classList.remove('has-over', 'has-sheet');
      cover(false);
    },
  };
}
