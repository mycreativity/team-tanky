// What the player journey lends to the battle (#267). Hangar and battle are one page with one canvas and one WebGL
// renderer: src/main.js is imported once, for the first battle, and between battles it is parked (no frames, no sound,
// its interface hidden by journey.css). The next battle is a new match in the same scene, as a rematch is.
//
//   const host = createHost({canvas, params, loading, connect, onResult, onRestart, onOutdated, toHangar, beforeReload})
//                                beforeReload: main.js calls it before a reload of its own (another preset), so trip.js can mark the battle
//                                emotes: emotes.js of the journey (#503), for the bar of the battle
//                                onSpeed(battle, record): how fast a battle ran (#384), for the server
//   host.renderer, host.page     the page's renderer and its quality (render/preset_choice.js); the hangar draws with both
//   host.preload()               J06 (#279): the battle's code, and the files of every level into the HTTP cache (which one it will be, `found` says); nothing is built
//   await host.start(level)      imports and builds the battle on that level behind the loading bar; a second call changes nothing
//   host.level                   the level of start(), null before it: another one needs a new page (#500, trip.js)
//   host.enter(), host.park()    the battle takes the canvas, or gives it back
//   host.parked, host.battle     battle: what startBattle resolved, null before start()
//
// `globalThis.wolframHost` is the battle's side of it. main.js reads it when it is imported, so it is set here, before.
// Whoever comes on screen sets the state both scenes share (size, pixel ratio, clear colour, shadow settings, camo tones,
// sun): the battle does it in enter(), the hangar in its resume().

import { createRenderer } from '../render/stage.js';
import { DEFAULT_LEVEL, LEVELS } from '../net/levels.js';
import { pageQuality } from '../render/preset_choice.js';
import { createAudio } from '../audio/engine.js';
import { getSetting, onSettingChange } from '../ui/settings.js';

/** In place of the battle's own start screen (ui/play_overlay.js): the journey draws those screens itself. */
export const noOverlay = () => ({ set() {}, model: null, pictures: () => Promise.resolve() });

export function createHost({
  canvas, params, loading, connect, onResult, onRestart, onOutdated, toHangar, beforeReload, onSpeed, emotes = null,
  load = () => import('../main.js'), // a test passes its own
  levels = LEVELS.map((l) => l.name), fetchFn = (url) => globalThis.fetch(url, { priority: 'low' }),
  page = pageQuality(params),
  renderer = createRenderer(canvas, { antialias: page.quality.effects !== 'on' }), // fixed for the renderer's life, as in createStage
  audio = createAudio({ phone: page.phone, settings: { getSetting, onSettingChange } }),
}) {
  const lent = { page, renderer, audio, loading, connect, overlay(a) { asks = a; return noOverlay(); }, onResult, onRestart, onOutdated, toHangar, beforeReload, onSpeed, emotes, parked: true };
  globalThis.wolframHost = globalThis.tankyHost = lent; // the old name for branches from before #477
  let starting = null, battle = null, asks = null, loaded = null, fetched = false;
  return {
    renderer, page, audio,
    get parked() { return lent.parked; },
    get battle() { return battle; },
    /** What the battle's own start screen would call: {onPlay, onPlayBot, onRematch, …}; null before start(). */
    get asks() { return asks; },
    preload() {
      emotes?.load(); // #503
      loaded ??= load().catch((err) => { loaded = null; throw err; });
      loaded.catch(() => {}); // start() says it
      if (fetched || battle) return;
      fetched = true;
      for (const level of levels) fetchFn(`levels/${level}/sizes.json`).then((r) => (r.ok ? r.json() : null)).then((list) => {
        for (const path of Object.keys(list?.files ?? {})) fetchFn(path).then((r) => r.arrayBuffer()).catch(() => {}); // only for the cache
      }).catch(() => { fetched = false; });
    },
    get level() { return starting ? lent.level : null; },
    start(level = DEFAULT_LEVEL) {
      if (!starting) lent.level = level; // main.js reads it
      emotes?.load(); // also the way back after a reload (J03f): no search, so no preload()
      starting ??= (loaded ?? load()).then((m) => m.startBattle()).then((b) => (battle = b), (err) => { starting = null; throw err; });
      return starting;
    },
    enter() {
      if (!battle || !lent.parked) return;
      lent.parked = false; // before enter(): it asks for the first frame
      document.documentElement.dataset.scene = 'battle';
      battle.enter();
    },
    park() {
      if (!battle || lent.parked) return;
      lent.parked = true;
      document.documentElement.dataset.scene = 'hangar';
      battle.park();
    },
  };
}
