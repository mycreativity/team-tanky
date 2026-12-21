// Umami page views and events (#332). Cookieless, no names, ids or chat: only the screen, the battle's mode and level, and the platform.
// Every call is fire-and-forget: blocked or offline script = no-op, never a throw, never a wait.
import { isApp, isIOSApp } from './app.js';

export const UMAMI_HOST = 'https://umami.mycreativity.nl';
export const WEBSITE_ID = '1b0715df-214c-4f46-97b2-84327ccc0f3c';
export const LIVE_HOST = 'team-tanky.home.mycreativity.nl';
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
