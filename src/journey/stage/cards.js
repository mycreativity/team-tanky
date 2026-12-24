// The unit cards' pictures (#322): a unit in any sticker and camo, drawn by the page's renderer on a transparent ground. There are too many
// combinations to render beforehand. The unit stands on the lift's place (frames.js), the nose straight on, before the hangar's camera, but in a light of its own
// from the front left: the hangar's comes from the door behind, which leaves the side the player sees dark on a small card.
//
//   const cards = createCards({renderer, load, atlas})     atlas: Promise of the stickers' texture
//   await cards.draw(kind, {sticker, camo})                a data URL (CARD_W x CARD_H), or null when it cannot be drawn
//   cards.has(kind, look)                                  the same when it was drawn before, else undefined
//
// Who calls decides when (hangar.js cards(): one a frame, never while the battle has the renderer).

import * as THREE from 'three';
import { PLATE, FOCAL, EYE, YAW, PITCH, TABLE } from './frames.js';
import { createLightUniforms, createLookUniforms } from './materials.js';
import { isStrike } from '../../sim/kinds.js';

export const CARD_W = 288, CARD_H = 200; // more than three pixels a point for the rack's places (80 x 56)
export const KEEP = 160; // pictures kept; the one not asked for longest goes
const MARGIN = 0.02; // of the card's width and height, on every side

const AIM = new THREE.Vector3(TABLE.x, 1, TABLE.z);
/** The corners of a light of w x h metres at `at`, facing the unit. */
function facing(at, w, h) {
  const c = new THREE.Vector3(...at), n = AIM.clone().sub(c).normalize();
  const right = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, n);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => c.clone().addScaledVector(right, a * w / 2).addScaledVector(up, b * h / 2));
}
const KEY = [-1.5, 9, 0.5], TOP = [6, 13, -10.5], FILL = [12, 3, 0];

/** The cards' light in the hangar's uniforms: a key from the front left, one from above, a weak fill from the right (chosen with the owner, #320). */
function cardLight() {
  const u = createLightUniforms();
  u.uQ_door.value = facing(KEY, 7, 5); u.uL_door.value.set(17, 16.2, 15);
  u.uQ_hall.value = facing(TOP, 9, 9); u.uL_hall.value.set(5, 5.2, 5.6);
  u.uQ_fill.value = facing(FILL, 7, 4); u.uL_fill.value.set(3, 3.2, 3.6);
  u.uL_side.value.set(0, 0, 0);
  u.uBounce.value = 0.3; u.uEnv.value.set(0.16, 0.17, 0.18); u.uHaze.value.w = 0;
  u.uUnit.value.set(1.25, 1); // the key light is in the door's place: all of it
  return u;
}

/** The cut [x, y, w, h] with the card's shape round the box [x0, y0, x1, y1]: the unit fills it and stands at its foot. */
export function cardCut([x0, y0, x1, y1], aspect = CARD_W / CARD_H) {
  const room = 1 - 2 * MARGIN;
  const w = Math.max((x1 - x0) / room, (y1 - y0) / room * aspect), h = w / aspect;
  return [(x0 + x1) / 2 - w / 2, y1 + MARGIN * h - h, w, h];
}

/** The bytes of a WebGL target (bottom row first, colour times alpha) as a picture's (top row first, plain colour). */
export function toPicture(bytes, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4, o = (y * w + x) * 4, a = bytes[i + 3];
      if (!a) continue;
      for (let c = 0; c < 3; c++) out[o + c] = bytes[i + c] * 255 / a;
      out[o + 3] = a;
    }
  }
  return out;
}

/** `makeUnit(model, {look, light})` and `wear(look, {sticker, camo})`: hangar.js's own, so a card's unit is the turntable's. `mayDraw`: false while the battle has the renderer. */
export function createCards({ renderer, load, atlas, makeUnit, wear, mayDraw = () => true }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(2 * Math.atan(PLATE.h / 2 / FOCAL) * 180 / Math.PI, PLATE.w / PLATE.h, 0.2, 300);
  camera.position.set(0, EYE, 0);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(PITCH, -YAW, 0);
  camera.updateMatrixWorld();
  const look = createLookUniforms(), light = cardLight();
  look.uFlag.value = look.uCamo2.value; // the pennant on an aerial: so small it would be a white speck
  for (const at of [KEY, TOP]) { // they only cast: the unit's shadow on itself (two, as in the hangar: the same programs)
    const l = new THREE.DirectionalLight(0xffffff, 0);
    l.position.set(...at);
    l.target.position.copy(AIM);
    l.castShadow = true;
    l.shadow.mapSize.set(512, 512);
    Object.assign(l.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 40 });
    l.shadow.camera.updateProjectionMatrix();
    l.shadow.radius = 1;
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.03;
    scene.add(l, l.target);
  }
  const root = new THREE.Group();
  root.position.set(TABLE.x, TABLE.top, TABLE.z);
  scene.add(root);

  const units = new Map(); // kind -> Promise<{group, cut}|null>; kept: a thrown-away material would compile again
  let target = null;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [CARD_W, CARD_H];

  function unitOf(kind) {
    if (!units.has(kind)) {
      const p = load(kind).then((model) => {
        if (!model) { units.delete(kind); return null; } // a later ask tries again
        const unit = makeUnit(model, { look, light });
        const turn = new THREE.Group();
        turn.rotation.y = -Math.PI / 2; // the nose at the player
        unit.group.position.x = -model.back;
        if (isStrike(kind)) { // the Vulture (#437): in a bank and nearer to its side, so its wings show; made small, or it stands out of the light
          turn.rotation.set(0.38, -Math.PI / 2 + 0.75, -0.1, 'YXZ');
          turn.scale.setScalar(0.24);
          turn.position.y = 0.4;
        }
        turn.add(unit.group);
        return { group: turn, cut: cutOf(turn) };
      });
      units.set(kind, p);
    }
    return units.get(kind);
  }
  /** Where the unit stands in the camera's picture, from every point of it (once per kind). */
  function cutOf(group) {
    root.add(group);
    camera.clearViewOffset();
    root.updateMatrixWorld(true);
    const box = [Infinity, Infinity, -Infinity, -Infinity], v = new THREE.Vector3();
    group.traverse((o) => {
      const pos = o.isMesh && o.geometry.getAttribute('position');
      for (let i = 0; pos && i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(camera);
        const x = (v.x + 1) / 2 * PLATE.w, y = (1 - v.y) / 2 * PLATE.h;
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      }
    });
    root.remove(group);
    return cardCut(box);
  }

  const clear = new THREE.Color();
  async function paint(kind, wanted) {
    const unit = await unitOf(kind);
    const texture = await atlas;
    if (!unit || !mayDraw()) return null;
    if (texture && look.uEmblems.value !== texture) { look.uEmblems.value = texture; look.uLogoOn.value = 1; }
    if (!target) {
      target = new THREE.WebGLRenderTarget(CARD_W, CARD_H, { samples: 4, stencilBuffer: false });
      target.texture.colorSpace = THREE.SRGBColorSpace;
      target.texture.internalFormat = 'RGBA8';
      target.isXRRenderTarget = true; // as the hangar's own target: compiled as for the canvas
    }
    // nothing waits from here on: the look's uniforms and the renderer are this card's
    wear(look, wanted);
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    const bytes = new Uint8Array(CARD_W * CARD_H * 4);
    try {
      root.add(unit.group);
      camera.setViewOffset(PLATE.w, PLATE.h, ...unit.cut);
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.shadowMap.needsUpdate = true; // the hangar draws shadows only when told (hangar.js claim())
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, CARD_W, CARD_H, bytes);
    } finally {
      root.remove(unit.group);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, alpha);
    }
    if (!bytes.some((b) => b)) return null; // nothing was drawn (a lost context): the old picture stays, and a later ask tries again
    canvas.getContext('2d').putImageData(new ImageData(toPicture(bytes, CARD_W, CARD_H), CARD_W, CARD_H), 0, 0);
    return canvas.toDataURL();
  }

  const asked = new Map(); // key -> Promise of a card that is being drawn: two screens may ask for the same one
  const made = new Map(); // key -> data URL, the last asked for at the end
  const keyOf = (kind, { sticker, camo }) => `${kind}|${sticker}|${camo}`;
  function has(kind, wanted) {
    const key = keyOf(kind, wanted), src = made.get(key);
    if (src) { made.delete(key); made.set(key, src); }
    return src;
  }
  return {
    has,
    draw(kind, wanted) {
      const key = keyOf(kind, wanted), old = has(kind, wanted) ?? asked.get(key);
      if (old) return Promise.resolve(old);
      const p = paint(kind, wanted).catch((err) => { console.warn(`no card of ${kind}:`, err); return null; }).then((src) => {
        asked.delete(key);
        if (src) made.set(key, src);
        if (made.size > KEEP) made.delete(made.keys().next().value);
        return src;
      });
      asked.set(key, p);
      return p;
    },
    dispose() { target?.dispose(); target = null; },
  };
}
