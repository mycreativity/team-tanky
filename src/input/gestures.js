// Turns raw pointer events into taps, pans and zooms. Knows nothing about the DOM: the
// page feeds it pointer positions in CSS pixels and timestamps in milliseconds.
//
// Rules:
// - A tap is one pointer that moved less than TAP_SLOP pixels from where it went down,
//   was released within TAP_MAX_MS, and no second pointer was down at any time during
//   that touch. The tap is reported at the release position.
// - One pointer down and moving pans by the movement since the last event. Once it has
//   moved TAP_SLOP away it can no longer become a tap.
// - Two pointers pinch: the zoom factor is the new finger distance over the old one
//   (spreading gives a factor above 1, which means zoom in), around their midpoint. The
//   midpoint moving also pans.
// - A pointer that moves without being down (a mouse) is a hover.
// - Box mode (setBoxHeld(true), or shift on the pointer's down): a pointer that goes down then
//   drags a rectangle instead of panning: onBox({x0, y0, x1, y1}, done) on every move and once
//   more with done = true when it lifts or box mode ends (null rectangle when cancelled). No tap.
// - claim(x, y, type, t) -> bool, asked at a pointer down while no other is down (a second finger is a pinch, wherever it lands): true gives that pointer to
//   onClaim('move' | 'end' | 'cancel', x, y, t) for its whole life (decided once, so a thumb sliding off an outline at the screen's
//   edge never starts to pan); no pan, tap or pinch, and other pointers are ignored meanwhile (#235). 'yield' instead of true: the same,
//   but a second finger takes it back ('cancel') and the two pinch (a Condor's route, #375).
// - The wheel zooms around the cursor: scrolling up (deltaY < 0) zooms in.

const TAP_SLOP = 10; // pixels
const TAP_MAX_MS = 500;
const WHEEL_SCALE = 0.0015; // zoom factor per wheel delta unit, as an exponent

export function createGestures({ onPan, onZoom, onTap, onHover, onBox = () => {}, claim = null, onClaim = () => {} }) {
  const pointers = new Map(); // id -> {x, y, startX, startY, startT}
  let multi = false; // a second pointer has been down since the last time all were up
  let moved = false; // the single pointer went beyond the tap slop
  let boxHeld = false;
  let box = null; // {id, x0, y0, x1, y1} while a rectangle is dragged
  let yields = null; // {x, y, t}: where the claimed pointer is, when a second finger may take it back
  let claimed = null; // the id of a pointer that holds something (placing: the outline), decided once when it went down
  let pinchDist = 0, pinchMidX = 0, pinchMidY = 0;

  function startPinch() {
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(b.x - a.x, b.y - a.y);
    pinchMidX = (a.x + b.x) / 2;
    pinchMidY = (a.y + b.y) / 2;
  }

  function release(id) {
    pointers.delete(id);
    if (pointers.size === 0) { multi = false; moved = false; }
    else if (pointers.size >= 2) startPinch();
    // With one pointer left, its last position is kept, so the next move pans from
    // there instead of jumping by the distance to the lifted finger.
  }

  return {
    setBoxHeld(on) {
      boxHeld = on;
      if (!on && box) { const b = box; box = null; onBox(b, true); }
    },

    pointerDown(id, x, y, timeMs, shift = false, type = 'mouse') {
      if (claimed !== null && yields && id !== claimed) { // two fingers: the first lets go of what it held
        pointers.set(claimed, { x: yields.x, y: yields.y, startX: yields.x, startY: yields.y, startT: yields.t });
        claimed = null; yields = null;
        onClaim('cancel', 0, 0, 0);
      } else if (box || claimed !== null) return; // one rectangle at a time; and nothing else while a pointer holds the outline
      const own = claim && pointers.size === 0 ? claim(x, y, type, timeMs) : false; // a second finger is a pinch, wherever it lands
      if (own) { claimed = id; yields = own === 'yield' ? { x, y, t: timeMs } : null; multi = false; moved = false; return; }
      if (boxHeld || shift) { pointers.clear(); multi = false; moved = false; box = { id, x0: x, y0: y, x1: x, y1: y }; onBox(box, false); return; }
      pointers.set(id, { x, y, startX: x, startY: y, startT: timeMs });
      if (pointers.size >= 2) { multi = true; startPinch(); }
    },

    pointerMove(id, x, y, timeMs) {
      if (claimed !== null) { if (id === claimed) { if (yields) { yields.x = x; yields.y = y; } onClaim('move', x, y, timeMs); } return; }
      if (box) {
        if (id === box.id) { box.x1 = x; box.y1 = y; onBox(box, false); }
        return;
      }
      const p = pointers.get(id);
      if (!p) { onHover(x, y); return; }
      const dx = x - p.x, dy = y - p.y;
      p.x = x;
      p.y = y;
      if (pointers.size === 1) {
        if (!moved) {
          // After a pinch the touch can no longer be a tap, so the remaining finger pans
          // at once. Otherwise the first pan includes the movement inside the tap slop.
          if (multi) moved = true;
          else if (Math.hypot(x - p.startX, y - p.startY) >= TAP_SLOP) {
            moved = true;
            onPan(x - p.startX, y - p.startY);
            return;
          }
        }
        if (moved && (dx !== 0 || dy !== 0)) onPan(dx, dy);
        return;
      }
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
      if (midX !== pinchMidX || midY !== pinchMidY) onPan(midX - pinchMidX, midY - pinchMidY);
      if (pinchDist > 0 && dist > 0 && dist !== pinchDist) onZoom(dist / pinchDist, midX, midY);
      pinchDist = dist;
      pinchMidX = midX;
      pinchMidY = midY;
    },

    pointerUp(id, x, y, timeMs) {
      if (claimed !== null) { if (id === claimed) { claimed = null; onClaim('end', x, y, timeMs); } return; }
      if (box) {
        if (id === box.id) { box.x1 = x; box.y1 = y; const b = box; box = null; onBox(b, true); }
        return;
      }
      const p = pointers.get(id);
      if (!p) return;
      const isTap = pointers.size === 1 && !multi && !moved &&
        Math.hypot(x - p.startX, y - p.startY) < TAP_SLOP && timeMs - p.startT < TAP_MAX_MS;
      release(id);
      if (isTap) onTap(x, y);
    },

    pointerCancel(id) {
      if (claimed !== null) { if (id === claimed) { claimed = null; onClaim('cancel', 0, 0, 0); } return; }
      if (box) {
        if (id === box.id) { box = null; onBox(null, true); }
        return;
      }
      if (pointers.has(id)) release(id);
    },

    wheel(deltaY, x, y) {
      if (deltaY === 0) return;
      onZoom(Math.exp(-deltaY * WHEEL_SCALE), x, y);
    },
  };
}
