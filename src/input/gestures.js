// Turns raw pointer events into taps, pans, selection boxes and wheel zooms. Knows nothing about the DOM: the
// page feeds it pointer positions in CSS pixels and timestamps in milliseconds.
//
// Rules:
// - A tap is one pointer that moved less than TAP_SLOP pixels from where it went down,
//   was released within TAP_MAX_MS, and no second pointer was down at any time during
//   that touch. The tap is reported at the release position.
// - One pointer down and moving pans by the movement since the last event. Once it has
//   moved TAP_SLOP away it can no longer become a tap.
// - Two pointers draw a selection box (issue #141; two fingers never zoom): the rectangle between
//   the two fingers. It starts once either finger moved TAP_SLOP from where it was when the second
//   one came down (a late second finger after a pan starts from where both are then), and from
//   then on onBox({x0, y0, x1, y1}, false) on every move. The first finger to lift finishes it:
//   onBox(rect, true). Both lifting before it started (a two-finger tap) gives nothing: no box,
//   no tap. A third pointer, or a cancel of either finger (iOS takes the touch), drops it:
//   onBox(null, true) if it had started. After two fingers a finger left down is ignored (no pan,
//   no tap) until all are up, but a new finger beside it makes a pair again: a new box.
// - reset() forgets every pointer (a missed pointerup: the window lost focus, the page was hidden,
//   a native sheet took the touch); a box being dragged is dropped with onBox(null, true).
// - A pointer that moves without being down (a mouse) is a hover.
// - Shift on the pointer's down (a mouse): that pointer drags a rectangle instead of panning,
//   onBox as above, finished when it lifts (null rectangle when cancelled). No tap.
// - The wheel zooms around the cursor: scrolling up (deltaY < 0) zooms in.

const TAP_SLOP = 10; // pixels
const TAP_MAX_MS = 500;
const WHEEL_SCALE = 0.0015; // zoom factor per wheel delta unit, as an exponent

export function createGestures({ onPan, onZoom, onTap, onHover, onBox = () => {} }) {
  const pointers = new Map(); // id -> {x, y, startX, startY, startT, baseX, baseY}
  let multi = false; // a second pointer has been down since the last time all were up: the touch is spent (no pan, no tap)
  let moved = false; // the single pointer went beyond the tap slop
  let box = null; // {id, x0, y0, x1, y1} while a shift rectangle is dragged
  let two = null; // [idA, idB] while two fingers are down and nothing else; armed: the box is shown
  let armed = false;

  const rect = () => {
    const a = pointers.get(two[0]), b = pointers.get(two[1]);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  };
  /** Ends the two-finger box: finished with its rectangle (`keep`) or dropped. */
  function endTwo(keep) {
    if (two && armed) onBox(keep ? rect() : null, true);
    two = null; armed = false;
  }
  function release(id) {
    pointers.delete(id);
    if (pointers.size === 0) { multi = false; moved = false; }
  }

  return {
    pointerDown(id, x, y, timeMs, shift = false) {
      if (box) return; // one rectangle at a time
      if (shift && !pointers.size) { box = { id, x0: x, y0: y, x1: x, y1: y }; onBox(box, false); return; }
      pointers.set(id, { x, y, startX: x, startY: y, startT: timeMs, baseX: x, baseY: y });
      if (pointers.size === 2) { // a new pair (also a finger beside one left over from a box): a new box
        multi = true;
        two = [...pointers.keys()];
        for (const p of pointers.values()) { p.baseX = p.x; p.baseY = p.y; } // the box arms on movement from here
      } else if (pointers.size > 2) { multi = true; endTwo(false); } // three fingers or a palm: no box
    },

    pointerMove(id, x, y, timeMs) {
      if (box) {
        if (id === box.id) { box.x1 = x; box.y1 = y; onBox(box, false); }
        return;
      }
      const p = pointers.get(id);
      if (!p) { onHover(x, y); return; }
      const dx = x - p.x, dy = y - p.y;
      p.x = x;
      p.y = y;
      if (two) {
        if (!armed && Math.hypot(x - p.baseX, y - p.baseY) >= TAP_SLOP) armed = true;
        if (armed && (dx !== 0 || dy !== 0)) onBox(rect(), false);
        return;
      }
      if (multi) return; // a finger left over after two: spent until all are up
      if (!moved) {
        if (Math.hypot(x - p.startX, y - p.startY) < TAP_SLOP) return;
        moved = true; // the first pan includes the movement inside the tap slop
        onPan(x - p.startX, y - p.startY);
        return;
      }
      if (dx !== 0 || dy !== 0) onPan(dx, dy);
    },

    pointerUp(id, x, y, timeMs) {
      if (box) {
        if (id === box.id) { box.x1 = x; box.y1 = y; const b = box; box = null; onBox(b, true); }
        return;
      }
      const p = pointers.get(id);
      if (!p) return;
      if (two) { p.x = x; p.y = y; endTwo(true); release(id); return; }
      const isTap = pointers.size === 1 && !multi && !moved &&
        Math.hypot(x - p.startX, y - p.startY) < TAP_SLOP && timeMs - p.startT < TAP_MAX_MS;
      release(id);
      if (isTap) onTap(x, y);
    },

    reset() {
      if (box || (two && armed)) onBox(null, true);
      box = null; two = null; armed = false;
      pointers.clear();
      multi = false; moved = false;
    },

    pointerCancel(id) {
      if (box) {
        if (id === box.id) { box = null; onBox(null, true); }
        return;
      }
      if (!pointers.has(id)) return;
      if (two) endTwo(false);
      release(id);
    },

    wheel(deltaY, x, y) {
      if (deltaY === 0) return;
      onZoom(Math.exp(-deltaY * WHEEL_SCALE), x, y);
    },
  };
}
