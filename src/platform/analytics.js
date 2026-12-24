// Umami page views and events (#332). Cookieless, no names, ids or chat: only the screen, the battle's mode and level, and the platform.
// Every call is fire-and-forget: blocked or offline script = no-op, never a throw, never a wait.
import { isApp, isIOSApp } from './app.js';

export const UMAMI_HOST = 'https://umami.mycreativity.nl';
export const WEBSITE_ID = '1b0715df-214c-4f46-97b2-84327ccc0f3c';
export const LIVE_HOST = 'wolfram-valley.home.mycreativity.nl';
const QUEUE_MAX = 20; // calls made before the script has loaded; the rest is dropped

/** The live site and the app track; a dev localhost in a browser and node tests never do. */
export function tracking(g = globalThis) {
  return isApp(g) || g.location?.hostname === LIVE_HOST;
}

export function platform(g = globalThis) {
  return isIOSApp(g) ? 'ios' : isApp(g) ? 'android' : 'web';
}

export function createAnalytics(g = globalThis) {
  const on = tracking(g) && !!g.document?.createElement;
  const where = platform(g);
  let queue = [], dead = !on, loaded = false;

  const send = (fn) => { try { fn(g.umami); } catch { /* analytics never breaks the game */ } };
  function run(fn) {
    if (dead) return;
    if (loaded && g.umami) send(fn);
    else if (queue.length < QUEUE_MAX) queue.push(fn);
  }

  if (on) {
    try {
      const s = g.document.createElement('script');
      s.async = true;
      s.src = `${UMAMI_HOST}/script.js`;
      s.setAttribute('data-website-id', WEBSITE_ID);
      s.setAttribute('data-auto-track', 'false');
      s.onload = () => { loaded = true; const q = queue; queue = []; for (const fn of q) send(fn); };
      s.onerror = () => { dead = true; queue = []; }; // blocked or offline: nothing ever again
      (g.document.head ?? g.document.documentElement).append(s);
    } catch { dead = true; }
  }

  return {
    /** A virtual page view of a journey screen or dialog: /screen/<route>, no params. */
    screen(route) {
      if (!route) return;
      run((u) => u.track((props) => ({ ...props, url: `/screen/${route}`, title: route, data: { platform: where } })));
    },
    event(name, data = {}) { run((u) => u.track(name, { ...data, platform: where })); },
  };
}

const shared = createAnalytics();
export const screen = shared.screen;
export const event = shared.event;

const KEY = 'wolfram.analytics';
const KEEP = 20;

/** battle-start / battle-end, once per battle id. The record {mode, ended} lives in sessionStorage, so a reload neither sends the start
 *  again nor forgets the mode, and a result that arrives with the welcome still ends a battle started here. A battle this page did not
 *  enter itself (no `entered`: another device, J03f) has no record and sends nothing. */
export function trackBattles(store, storage = globalThis.sessionStorage, send = event) {
  let memory = {};
  const load = () => { try { return JSON.parse(storage.getItem(KEY)) ?? {}; } catch { return memory; } };
  const save = (rec) => { memory = rec; try { storage.setItem(KEY, JSON.stringify(rec)); } catch { /* memory only */ } };
  store.on((s) => (s.battle?.phase === 'running' && s.battle.entered ? s.battle : null), (b) => {
    const rec = load();
    if (!b || rec[b.id]) return;
    const mode = b.vs === 'computer' ? 'ai' : 'online';
    save({ ...Object.fromEntries(Object.entries(rec).slice(1 - KEEP)), [b.id]: { mode } });
    send('battle-start', { mode, level: b.level, ...(mode === 'ai' && { difficulty: b.difficulty ?? 'normal' }) });
  });
  store.on((s) => s.results, (results) => {
    for (const r of results ?? []) {
      const rec = load(), me = rec[r.id];
      if (!me || me.ended) continue;
      save({ ...rec, [r.id]: { ...me, ended: true } });
      send('battle-end', { mode: me.mode, result: r.reason === 'left' && r.outcome === 'loss' ? 'left' : r.outcome, duration: r.seconds });
    }
  });
}
