// The Cable tile of the Mule menu (issue #236): tap it, then two of your own buildings, and a Mule lays a cable between them (jobs.js orderJoin;
// online {type: 'join', a, b}), so that one cut does not switch everything off. Pure state; the pages ask it what a tap on a building means.
//   tool.on          the tile is pressed
//   tool.first       the building tapped first (highlighted), or null
//   tool.toggle()    the tile was tapped
//   tool.tap(id)     a tap on own building `id`: {join: [a, b]} for the second one, {first: id} for the first, {cancel: true} for the same one again; null when off
//   tool.cancel()    a tap elsewhere, Escape, a menu that closed
//   tool.line        the line to show: what to tap next ('' when off)

export const CABLE_LINES = { first: 'Tap two of your buildings to join them', second: 'Now tap the building to join it to' };

export function createCableTool() {
  let on = false, first = null;
  return {
    get on() { return on; },
    get first() { return first; },
    get line() { return !on ? '' : first === null ? CABLE_LINES.first : CABLE_LINES.second; },
    toggle() { on = !on; first = null; return on; },
    cancel() { const was = on; on = false; first = null; return was; },
    tap(id) {
      if (!on) return null;
      if (first === null) { first = id; return { first: id }; }
      if (first === id) { on = false; first = null; return { cancel: true }; }
      const join = [first, id];
      on = false; first = null;
      return { join };
    },
  };
}
