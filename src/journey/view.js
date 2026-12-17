// The DOM side of the router (#267): screens, dialogs and sheets as layers in #journey, the keyboard's focus, and the hangar behind them.

export function createView({ root, store, stage = null }) {
  const layer = (kind) => root.querySelector(kind === 'screen' ? '.j-screens' : '.j-over');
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
      if (entry.kind === 'screen' && entry.module.stage) {
        stage?.frame(entry.module.stage.frame ?? 'hub');
        stage?.quiet(!!entry.module.stage.quiet);
      }
      if (entry.focus) entry.focus.focus({ preventScroll: true }); // back from a dialog: where the player was
      else if (entry.kind !== 'screen') { entry.from = document.activeElement; el.tabIndex = -1; el.focus({ preventScroll: true }); }
      entry.focus = null;
    },
    hide(entry) {
      if (entry.hidden) return;
      const { el } = entry.screen;
      entry.focus = el.contains(document.activeElement) ? document.activeElement : null;
      entry.hidden = el.hidden = true;
    },
    remove(entry) {
      entry.screen.el.remove();
      if (entry.from?.isConnected) entry.from.focus({ preventScroll: true });
      if (entry.kind !== 'screen') root.classList.remove('has-over');
    },
  };
}
