// The speed record of a visit to the hangar (#445). Pure, as battle_speed.js, which it takes the stretches from.
//
// The stage (journey/stage/hangar.js) calls begin() and frame() round every frame it draws; `ms` is the time since the frame before
// only when both were drawn back to back, else 0: the hangar draws only while something moves, and a rest is no slow frame.
// A visit ends with flush(): when the hangar gives the canvas to a battle, and when the page is put away. A visit with less than a
// second of such frames gives no record.
import { createBattleSpeed, createLooker } from './battle_speed.js';
import { HANGAR_SCREENS, HANGAR_STRETCHES } from './speed_record.js';
import { UNIT_KINDS } from '../sim/kinds.js';

export const OPEN_MS = 3000; // the first seconds after the hall opened: kept apart, and in no other stretch
export const MIN_MS = 1000; // a visit with less counted gives no record

/**
 *   send(record)
 *   display()          {preset, chosen, layers} of this page
 *   device(withChip)   page_facts.js createDeviceReader
 *   version()          undefined while it is not known
 *   probe              card_probe.js, or null
 */
export function createHangarSpeed({ send, display, device, version = () => undefined, probe = null }) {
  const looker = createLooker(probe);
  let now, counted, since; // the visit: its stretches, the ms in them, when its first frame was drawn
  let openUntil = 0, openMs = null, rested = false;
  const fresh = () => {
    now = Object.fromEntries(HANGAR_STRETCHES.concat('open', 'speed').map((k) => [k, createBattleSpeed()]));
    counted = 0;
    since = null;
  };
  fresh();
  device(false);

  return {
    /** The hall is on screen: it took `took` ms from the start of the stage. */
    opened(time, took) { openUntil = time + OPEN_MS; openMs = Math.round(took); },
    /** As a frame starts, before anything is drawn. */
    begin() { looker.begin(); },
    /**
     * After a drawn frame at `time` (ms, the clock of requestAnimationFrame). `stretch`: 'arrive' | 'turn' | 'rest'; `screen`: the
     * frame of the camera; `kind`: the unit on the lift; `parked`: the parked units in the picture; `work`: the ms of this frame in
     * which the page's own script ran.
     */
    frame(time, ms, stretch, screen, kind, parked, work) {
      since ??= time;
      if (!(ms > 0)) { looker.after(); return; }
      counted += ms;
      const t = (time - since) / 1000;
      // what was on, in the two numbers a slow second has room for (battle_speed.js frame())
      const what = HANGAR_STRETCHES.indexOf(stretch) + 10 * HANGAR_SCREENS.indexOf(screen) + 100 * (UNIT_KINDS.indexOf(kind) + 1);
      if (time < openUntil) { looker.after(); now.open.frame(ms, t, what, parked, work); return; }
      looker.frame(now.speed, now[stretch], ms, t, what, parked, work);
    },
    /** The loop stands still: a good moment to ask the graphics card its name, but not while the hall opens. */
    rest(time) { if (rested || time < openUntil) return; rested = true; device(); },
    /** The end of a visit; `view`: {ratio, drawW, drawH, reduced} of the hangar's picture. */
    flush(view) {
      looker.drop();
      const visit = now, enough = counted >= MIN_MS;
      fresh();
      if (!enough) return;
      const record = { v: version() };
      for (const name of ['open', ...HANGAR_STRETCHES, 'speed']) {
        const s = visit[name].summary();
        if (s) record[name] = s;
      }
      if (record.open && openMs !== null) { record.openMs = openMs; openMs = null; }
      record.slow = visit.speed.slowest().map(({ view: what, units, ...second }) => ({
        ...second, stretch: HANGAR_STRETCHES[what % 10], screen: HANGAR_SCREENS[Math.floor(what / 10) % 10], ...(what >= 100 && { kind: UNIT_KINDS[Math.floor(what / 100) - 1] }), parked: units,
      }));
      record.display = { ...display(), ...view };
      record.device = device();
      send(JSON.parse(JSON.stringify(record))); // without what is undefined
    },
  };
}
