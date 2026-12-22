// The live hangar behind the screens (#272): the painted hall (assets/ui/journey/hangar.webp) with the units, the turntable and the
// flag in 3D in front of it, through the camera the picture was painted with (frames.js). The interface is the one of
// stage/placeholder.js and the plan's section 4:
//
//   show(kind, {by: 'stand' | 'drive' | 'lift', lod0})   Promise 'done' | 'replaced' | 'missing'; never throws
//   skip()                          ends a drive-in or a lift now
//   unitAt(clientX, clientY)        {kind, where: 'turntable' | 'parked'} of the unit under that point (#343), or null
//   turnable(el, {onAngle(deg)})    drag on `el` turns the unit, with a run-out; returns off()
//   setAngle(deg), setLook({sticker, camo}), setParked([kind | null]), setFlag(on)
//   preloadStickers([id])           the stickers' pictures fetched and decoded now, so a later setLook changes the flag in the same frame (#275)
//   cards([kind], {sticker, camo}, fn(kind, src))   the units' card pictures in that look (cards.js), one a frame; returns stop()
//   frame('hub' | 'unit' | 'look' | 'first' | 'dim', {now})   glides 250 ms (now: no glide); the parked units only in hub and dim
//   preload([kind]), quiet(on), suspend(), resume(), on('loading' | 'ready' | 'angle', fn), kind, busy
//
// Drawing: only while something moves (a drive-in, the lift, a turn and its run-out, a glide, the flag settling); then one last frame and
// nothing until the next change. The page's one renderer (host.js) is the battle's too: whoever comes on screen sets what both use
// (resume() here, enter() there). The hangar draws into a target of its own with 4 x MSAA (the canvas has none with effects:on) and copies
// it to the canvas; its tank materials have their own uniforms, so nothing the battle set is read and nothing of it is written.
//
// Debug (?screen=...&debug, tests): hold(ms) stops the clock of the running drive-in or lift at `ms`, for the pictures of J03d and J04h.

import * as THREE from 'three';
import { UNIT_KINDS, KINDS, isKind } from '../../sim/kinds.js';
import { stickerOf, stickerCells, camoOf, camoShape, CAMOS } from '../data/looks.js';
import { lidTone } from '../../render/camo_tones.js';
import { STICKERS_FILE } from '../../ui/logos.js';
import { PLATE, FOCAL, EYE, YAW, PITCH, TABLE, BAYS, frameRect, standing } from './frames.js';
import { driveAt, liftDown, liftUp, runOut, swayAt, ease, DRIVE, LIFT, FADE_MS, GLIDE_MS } from './motion.js';
import { createLightUniforms, createLookUniforms, unitMaterial } from './materials.js';
import { createTurntable } from './turntable.js';
import { createFlag } from './flag.js';
import { createFloorShadow } from './shadow.js';
import { loadUnit, shapeOf, keepLod0, dropAllLod0, lod0InMemory } from './models.js';
import { createHallSound } from './hall_sound.js';
import { createCards } from './cards.js';
import { h } from '../ui/dom.js';

const HANGAR = 'assets/ui/journey/hangar.webp';
const STICKER_PICTURES = 'assets/ui/journey/';
const DRAG_DEG_PER_PX = 0.5;
const HALL_OVER = (x, z) => ({ x: x - 2, y: 9, z: z + 1, w: 5, d: 5 }); // the hall's light over a parked unit (render_unit-park.patch)
const TABLE_HALL = { x: TABLE.x + 3, y: 11.5, z: TABLE.z - 6, w: 6, d: 10 };
const NUMBERS = { heavy: 23, light: 12, buggy: 31, mortar: 64, lynx: 31, artillery: 52 }; // the design's plates; others by their code
const numberOf = (kind) => NUMBERS[kind] ?? 10 + ((KINDS[kind]?.code ?? 1) * 37) % 90;
const rad = (deg) => deg * Math.PI / 180;

/** A unit's meshes from a loaded model: {group, turret, material, model, dispose}. Shares geometry with the model cache. */
function makeUnit(model, { look, light, fade = { value: 1 }, glow = { value: new THREE.Vector3() } }) {
  const material = unitMaterial({ kind: model.kind, mask: model.mask, digits: model.digits, look, light, fade, glow });
  material.userData.own.uNumber.value = numberOf(model.kind);
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = -model.foot;
  group.add(body);
  const mesh = (g, m4) => { const x = new THREE.Mesh(g, material); if (m4) { x.matrixAutoUpdate = false; x.matrix.copy(m4); } x.castShadow = x.receiveShadow = true; x.frustumCulled = false; return x; };
  body.add(mesh(model.hull, model.hullMatrix));
  let turret = null;
  if (model.turret) {
    turret = new THREE.Group();
    turret.add(mesh(model.turret));
    if (model.gun) { const g = mesh(model.gun); g.position.copy(model.gunAt); turret.add(g); }
    const mount = new THREE.Group(); // its place, and the way a raised one is turned before the stage turns `turret` itself
    mount.position.copy(model.turretAt);
    if (model.stand) { mount.rotation.y = model.stand.yaw; turret.rotation.z = model.stand.tilt; }
    mount.add(turret);
    body.add(mount);
  }
  for (const l of model.legs) body.add(mesh(l.geometry, l.matrix));
  return { group, turret, material, model, dispose() { material.dispose(); } };
}

/** The camo's tones and shape (#313) and the sticker's cells into the look's uniforms; what is not given stays. */
function wear(look, { sticker, camo }) {
  if (camo !== undefined && camo !== null) {
    const t = (camoOf(camo) ?? CAMOS[0]).tones;
    look.uPaint.value.set(t[0]); look.uCamo1.value.set(t[1]); look.uCamo2.value.set(t[2]);
    look.uLid.value.set(lidTone(t));
    look.uLookShape.value = camoShape(camo);
  }
  const cells = sticker != null ? stickerCells(sticker) : null;
  if (cells) { look.uEmblem.value = cells.mono; look.uSticker.value = cells.colour; }
}

/** The stage. `root`: its layer in #journey; `renderer`: the page's (host.js); `reduced`: no movement whatever the system says (&reduced=1); otherwise prefers-reduced-motion, followed live. `load`, `shape`: models.js's (tests give their own). */
export function createStage({ root, renderer, audio = null, reduced: forceReduced = false, maxRatio = 2, load = loadUnit, shape = shapeOf }) {
  if (!renderer) throw new Error('hangar: no renderer');
  // reduced motion: forced (&reduced=1) or the system's setting, followed when it changes
  const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let reduced = !!forceReduced || !!motionQuery?.matches;
  const onMotion = () => { reduced = !!forceReduced || !!motionQuery?.matches; wake(); };
  motionQuery?.addEventListener?.('change', onMotion);
  const canvas = renderer.domElement;
  const still = h('img', { class: 'stage-hangar', src: HANGAR, alt: '' });
  const shade = h('div', { class: 'stage-shade' });
  const el = h('div', { class: 'stage-live', 'data-frame': 'hub' }, still, shade);
  root.append(el);

  // ---- the scene
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(2 * Math.atan(PLATE.h / 2 / FOCAL) * 180 / Math.PI, PLATE.w / PLATE.h, 0.2, 300);
  camera.position.set(0, EYE, 0);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(PITCH, -YAW, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const plateMatrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

  const light = createLightUniforms();
  const look = createLookUniforms();
  const glow = { value: new THREE.Vector3() };

  const loader = new THREE.TextureLoader();
  const plate = loader.load(HANGAR, () => { blurOf(plate.image); wake(); });
  plate.colorSpace = THREE.SRGBColorSpace;
  plate.minFilter = THREE.LinearFilter;
  plate.generateMipmaps = false;
  const blurCanvas = document.createElement('canvas');
  [blurCanvas.width, blurCanvas.height] = [99, 42];
  const blur = new THREE.CanvasTexture(blurCanvas);
  blur.colorSpace = THREE.SRGBColorSpace;
  function blurOf(img) { // the picture's broad light without its detail (render_unit.py turn_floor's blur)
    const c = blurCanvas.getContext('2d');
    c.filter = 'blur(1px)';
    c.drawImage(img, 0, 0, blurCanvas.width, blurCanvas.height);
    blur.needsUpdate = true;
  }

  const tableShadow = createFloorShadow([TABLE.x - 12, TABLE.z - 9, 24]);
  const parkedShadow = createFloorShadow([6, -30, 30]);
  // the parked units show in the hub's frames only: the pictures of J04 and J05 have empty bays; they fade with the frame's glide
  const PARKED_IN = new Set(['hub', 'dim']);
  const parkedFade = { value: 1 };
  let parkedFrom = 1;
  const occ = { texture: tableShadow.texture, rect: tableShadow.rect, parked: parkedShadow.texture, parkedRect: parkedShadow.rect, parkedK: parkedFade };
  const table = createTurntable({ light, floor: { plate, blur, occ, plateMatrix } });
  scene.add(table.root);
  const flag = createFlag({ light });
  scene.add(flag.group);

  // The background: the picture's cut over the whole screen, behind everything.
  const background = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uPlate: { value: plate }, uCut: { value: new THREE.Vector4(0, 0, 1, 1) } },
    vertexShader: 'uniform vec4 uCut; varying vec2 vUv; void main() { vUv = uCut.xy + uv * uCut.zw; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: 'uniform sampler2D uPlate; varying vec2 vUv; void main() { gl_FragColor = texture2D(uPlate, vUv);\n#include <colorspace_fragment>\n}',
    depthTest: false, depthWrite: false,
  }));
  background.frustumCulled = false;
  background.renderOrder = -10;
  scene.add(background);

  // Self-shadows of the unit on the turntable: the door from behind, the hall from above (lights that only cast; materials.js reads them).
  const shadowLights = [[7, 3.5, -33, 0.6], [TABLE_HALL.x, TABLE_HALL.y, TABLE_HALL.z, 2.5]].map(([x, y, z, radius]) => {
    const l = new THREE.DirectionalLight(0xffffff, 0);
    l.position.set(x, y, z);
    l.target.position.set(TABLE.x, 1, TABLE.z);
    l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024);
    Object.assign(l.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 60 });
    l.shadow.camera.updateProjectionMatrix();
    l.shadow.radius = radius;
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.025;
    scene.add(l, l.target);
    return l;
  });

  // ---- the units
  const unitRoot = new THREE.Group(); // turns with the platform
  const unitSpin = new THREE.Group(); // the unit's own angle on the platform (a drive-in ends at its standing angle with the disc at rest)
  const unitPose = new THREE.Group(); // drive-in offset, pitch
  unitRoot.position.set(TABLE.x, TABLE.top, TABLE.z);
  unitRoot.add(unitSpin);
  unitSpin.add(unitPose);
  scene.add(unitRoot);
  const parkedRoot = new THREE.Group();
  scene.add(parkedRoot);

  // ---- state
  let width = 1, height = 1, ratio = 1;
  let target = null;
  let frameName = 'hub', rect = frameRect('hub', 844 / 390), rectFrom = rect, rectTo = rect, glideAt = -1;
  let current = null; // {kind, unit, lod, back}
  let fading = [], fadeIn = null; // reduced motion: the units going away [{unit, at, from}], the one coming {unit, at}
  let angle = 0, discOffset = 0, angleTo = null, turretDeg = 0, speed = 0, dragging = false;
  let move = null; // {by: 'drive' | 'lift', at, kind, ...}
  let wanted = null; // {kind, opts, resolve, seq}
  let seq = 0;
  let quietOn = false, suspended = false, flagOn = true, swayFrom = -1e9;
  let lastNow = performance.now(), held = null;
  const listeners = { loading: new Set(), ready: new Set(), angle: new Set() };
  const emit = (name, v) => listeners[name]?.forEach((fn) => { try { fn(v); } catch (err) { console.warn(err); } });
  const sound = createHallSound(audio);
  const busy = () => move !== null;

  keepLod0(() => new Set([current?.kind, wanted?.kind].filter(Boolean)));

  // ---- drawing
  let raf = 0, dirtyShadow = true, parkedDirty = true;
  function wake() { if (!raf && !suspended) { lastNow = performance.now(); raf = requestAnimationFrame(tick); } } // the first step after a rest is not a 64 ms jump
  function resize() {
    width = Math.max(1, root.clientWidth || innerWidth);
    height = Math.max(1, root.clientHeight || innerHeight);
    ratio = Math.min(devicePixelRatio || 1, maxRatio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    const w = Math.round(width * ratio), hgt = Math.round(height * ratio);
    if (!target || target.width !== w || target.height !== hgt) {
      target?.dispose();
      target = new THREE.WebGLRenderTarget(w, hgt, { samples: 4, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      target.texture.colorSpace = THREE.SRGBColorSpace;
      target.texture.internalFormat = 'RGBA8';
      target.isXRRenderTarget = true; // as render/effects.js: compiled as for the canvas, the bytes are the canvas's
    }
    rect = rectTo = frameRect(frameName, width / height);
    parkedFade.value = PARKED_IN.has(frameName) ? 1 : 0;
    parkedRoot.visible = parkedFade.value > 0;
    glideAt = -1;
    wake();
  }
  const copy = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uTex: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D uTex; varying vec2 vUv; void main() { gl_FragColor = texture2D(uTex, vUv); }', depthTest: false, depthWrite: false,
  }));
  const copyScene = new THREE.Scene();
  copyScene.add(copy);
  copy.frustumCulled = false;
  const copyCamera = new THREE.Camera();

  /** What this scene needs of the shared renderer; set again in resume(), after the battle had it. */
  function claim() {
    renderer.setRenderTarget(null);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x101112, 1);
    resize();
  }

  function setCut(r) {
    camera.setViewOffset(PLATE.w, PLATE.h, r[0], r[1], r[2], r[3]);
    background.material.uniforms.uCut.value.set(r[0] / PLATE.w, 1 - (r[1] + r[3]) / PLATE.h, r[2] / PLATE.w, r[3] / PLATE.h);
  }

  let frames = 0;
  function render() {
    setCut(rect);
    if (dirtyShadow) { tableShadow.draw(renderer); dirtyShadow = false; }
    if (parkedDirty) { parkedShadow.draw(renderer); parkedDirty = false; }
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    copy.material.uniforms.uTex.value = target.texture;
    renderer.render(copyScene, copyCamera);
    frames++;
    if (still.style.visibility !== 'hidden' && plate.image) still.style.visibility = 'hidden'; // the canvas has the picture now
  }

  function tick(now) {
    raf = 0;
    if (suspended) return;
    const dt = Math.max(0, Math.min(64, now - lastNow));
    lastNow = now;
    let moving = false;
    try {
      moving = update(held === null ? now : held.now, dt) && held === null;
      render();
    } catch (err) { // a lost context or a bad frame: no loop of errors; the next wake() draws again
      console.warn('hangar: a frame failed', err);
      return;
    }
    if (moving && !quietOn) raf = requestAnimationFrame(tick);
  }

  /** Advances everything to `now`; true while something still moves. */
  function update(now, dt) {
    let moving = false;
    if (glideAt >= 0) {
      const k = quietOn || reduced ? 1 : Math.min(1, (now - glideAt) / GLIDE_MS), e = ease(k);
      rect = rectFrom.map((v, i) => v + (rectTo[i] - v) * e);
      parkedFade.value = parkedFrom + ((PARKED_IN.has(frameName) ? 1 : 0) - parkedFrom) * e;
      parkedRoot.visible = parkedFade.value > 0.001;
      if (k >= 1) glideAt = -1; else moving = true;
    }
    // the turn: a drag, its run-out, or a glide to a set angle
    if (!dragging && speed !== 0) {
      const [d, s] = runOut(speed, dt);
      angle += d; speed = s; moving = true; emit('angle', angle); dirtyShadow = true;
    } else if (angleTo !== null) {
      const diff = angleTo - angle;
      if (Math.abs(diff) < 0.05 || reduced || quietOn) { angle = angleTo; angleTo = null; } else { angle += diff * Math.min(1, dt / 70); moving = true; }
      dirtyShadow = true;
    }
    if (move) moving = advance(now) || moving;
    if (fading.length) {
      fading = fading.filter((f) => {
        const k = Math.min(1, (now - f.at) / FADE_MS);
        fadeOf(f.unit).value = f.from * (1 - k); // from where it was: a fade that is cut short does not pop
        if (k < 1) { moving = true; return true; }
        unitPose.remove(f.unit.group); f.unit.dispose(); return false;
      });
    }
    if (fadeIn) {
      const k = fadeIn.unit === current?.unit ? Math.min(1, (now - fadeIn.at) / FADE_MS) : 1;
      if (fadeIn.unit === current?.unit) fadeOf(fadeIn.unit).value = fadeIn.from + (1 - fadeIn.from) * k;
      if (k >= 1) fadeIn = null; else moving = true;
    }
    if (current?.unit.turret) {
      const r = current.unit.turret.rotation;
      const goal = rad(turretDeg);
      if (Math.abs(r.y - goal) > 0.002 && !reduced) { r.y += (goal - r.y) * Math.min(1, dt / 90); moving = true; dirtyShadow = true; } else r.y = goal;
    }
    // the flag settles
    const sway = reduced || !flagOn ? 0 : swayAt(now - swayFrom);
    flag.sway(sway, now / 1000);
    if (sway > 0) moving = true;
    table.set(move?.by === 'drive' ? 0 : rad(angle - discOffset), move?.depth ?? 0);
    unitRoot.rotation.y = rad(move?.by === 'drive' ? 0 : angle);
    unitRoot.position.y = TABLE.top - (move?.depth ?? 0);
    return moving;
  }

  // ---- showing units
  function place(kind, model, fade = 1) {
    const unit = makeUnit(model, { look, light, glow, fade: { value: fade } });
    const back = model.back;
    unit.group.position.x = -back;
    unit.group.rotation.y = 0;
    unitPose.add(unit.group);
    const pose = standing(frameName, back);
    turretDeg = pose.turret;
    if (unit.turret) unit.turret.rotation.y = rad(turretDeg);
    current = { kind, unit, lod: model.lod, back };
    unitSpin.rotation.y = rad(-90);
    shadowFor(unit, kind);
    dirtyShadow = true;
    renderer.compile?.(scene, camera); // the programs before the first frame that shows it
    return unit;
  }
  let dropShadow = null;
  function shadowFor(unit, kind) {
    dropShadow?.();
    dropShadow = null;
    shape(kind).then((form) => {
      if (!form || current?.unit !== unit) return;
      dropShadow = tableShadow.add(unit.group, form, TABLE_HALL, { x: TABLE.x, z: TABLE.z, r: 14 });
      dirtyShadow = true;
      wake();
    });
  }
  function clearTable() {
    unitPose.position.set(0, 0, 0); // whatever moved it (a drive-in), the next unit stands in the middle
    unitPose.rotation.set(0, 0, 0);
    unitSpin.rotation.y = rad(-90);
    if (!current) return;
    dropShadow?.(); dropShadow = null;
    unitPose.remove(current.unit.group);
    current.unit.dispose();
    current = null;
    dirtyShadow = true;
  }

  /** The best model there is now for `kind`: lod0 when asked and there, else lod1; null when neither loads. Upgrades later by itself. */
  async function modelFor(kind, lod0) {
    const [one, zero] = [load(kind, 1), lod0 ? load(kind, 0) : Promise.resolve(null)];
    const first = await Promise.race([zero.then((m) => m ?? one), one.then((m) => (m ? m : zero))]);
    return first ?? (await zero) ?? (await one);
  }
  function upgrade(kind, unit) {
    load(kind, 0).then((m) => {
      if (!m || current?.unit !== unit || current.lod === 0) return;
      if (move) { pendingUpgrade = m; return; }
      swapTo(m);
    });
  }
  let pendingUpgrade = null;
  function swapTo(model) {
    const turret = current.unit.turret?.rotation.y ?? 0, old = current.unit, fade = fadeOf(old).value;
    const pose = [unitPose.position.clone(), unitPose.rotation.clone(), unitSpin.rotation.y];
    clearTable();
    unitPose.position.copy(pose[0]); unitPose.rotation.copy(pose[1]); unitSpin.rotation.y = pose[2];
    const u = place(model.kind, model, fade);
    if (u.turret) u.turret.rotation.y = turret;
    if (fadeIn?.unit === old) fadeIn.unit = u;
    wake();
  }
  const fadeOf = (unit) => unit.material.userData.own.uFade;

  const finish = (w, how) => { if (w) w.resolve(how); };

  function show(kind, opts = {}) {
    const { by = 'stand', lod0 = true } = opts;
    return new Promise((resolve) => {
      if (!isKind(kind)) { resolve('missing'); return; }
      const w = { kind, lod0, resolve, seq: ++seq };
      if (wanted) finish(wanted, 'replaced');
      if (move?.by === 'drive') endDrive({ takeover: true }); // any new show takes over a drive-in: the unit stands on the table, the engine stops
      if (current?.kind === kind && !move && by !== 'drive') { wanted = null; resolve('done'); if (lod0 && current.lod !== 0) upgrade(kind, current.unit); return; }
      wanted = w;
      emit('loading', kind);
      if (by === 'lift' && current && !reduced) { startLift(w); return; }
      if (by === 'lift' && current && reduced) { crossFade(w); return; }
      if (by === 'drive' && !reduced) { startDrive(w); return; }
      stand(w);
    });
  }

  async function stand(w) {
    const model = await modelFor(w.kind, w.lod0);
    if (wanted !== w) return;
    clearTable();
    move = null;
    if (!model) { missing(w); return; }
    glowTo(0);
    place(w.kind, model);
    angle = standing(frameName, model.back).spin;
    discOffset = 0;
    wanted = null;
    w.resolve('done');
    emit('ready', w.kind);
    if (w.lod0 && model.lod !== 0) upgrade(w.kind, current.unit);
    wake();
  }
  function missing(w) {
    // the platform stays down, the gap glows amber; it comes up when the model is there (a later show())
    move = { by: 'lift', phase: 'bottom', depth: LIFT.depth, at: performance.now(), waiting: true };
    glowTo(1);
    wanted = null;
    w.resolve('missing');
    wake();
  }
  function glowTo(v) { light.uGlow.value = v; wake(); }

  async function crossFade(w) {
    const model = await modelFor(w.kind, w.lod0);
    if (wanted !== w) return;
    if (!model) { clearTable(); missing(w); return; }
    const old = current, at = performance.now();
    if (old) { dropShadow?.(); dropShadow = null; fading.push({ unit: old.unit, at, from: fadeOf(old.unit).value }); current = null; }
    place(w.kind, model, old ? 0 : 1);
    if (old) fadeIn = { unit: current.unit, at, from: 0 };
    angle = standing(frameName, model.back).spin;
    wanted = null;
    w.resolve('done');
    emit('ready', w.kind);
    wake();
  }

  // The lift (J04h): down 300 ms, the model exchanged out of sight, up 450 ms. Taps during it change only the target.
  function startLift(w) {
    const p = performance.now();
    load(w.kind, 1); // the lod1 now; the lod0 only at the bottom, for the unit wanted then (fast taps fetch no lod0 of the units passed)
    if (move?.by === 'lift') {
      if (move.phase === 'up') move = { by: 'lift', phase: 'down', at: p, from: move.depth, depth: move.depth };
      wake();
      return;
    }
    move = { by: 'lift', phase: 'down', at: p, from: 0, depth: 0 };
    turretDeg = 0; // the turret straight ahead before the platform moves
    sound.lift('down');
    wake();
  }
  function advance(now) {
    const m = move;
    if (m.by === 'drive') return advanceDrive(now);
    if (m.phase === 'down') {
      const d = liftDown(now - m.at, m.from);
      m.depth = d.depth;
      dirtyShadow = true;
      if (d.done) { m.phase = 'bottom'; m.at = now; atBottom(); }
      return true;
    }
    if (m.phase === 'bottom') return m.waiting ? false : true;
    if (m.phase === 'up') {
      const u = liftUp(now - m.at);
      m.depth = Math.max(0, u.depth);
      dirtyShadow = true;
      if (u.done) {
        move = null;
        table.set(rad(angle - discOffset), 0);
        const w = m.w;
        if (w && wanted === w) { wanted = null; w.resolve('done'); emit('ready', w.kind); }
        sound.lift('top');
        if (pendingUpgrade && current?.kind === pendingUpgrade.kind) { const pu = pendingUpgrade; pendingUpgrade = null; swapTo(pu); }
        return true;
      }
      return true;
    }
    return false;
  }
  async function atBottom() {
    const w = wanted;
    const m = move;
    if (!w) { if (current) { m.phase = 'up'; m.at = performance.now(); } return; } // nothing asked: back up with what stands there
    m.waiting = true;
    const model = await modelFor(w.kind, w.lod0);
    if (move !== m) return;
    if (wanted !== w) { atBottom(); return; } // another tap while it loaded
    m.waiting = false;
    clearTable();
    if (!model) { glowTo(1); m.waiting = true; wanted = null; w.resolve('missing'); return; }
    glowTo(0);
    place(w.kind, model);
    angle = standing(frameName, model.back).spin; // the new unit comes up at the front angle
    discOffset = 0;
    m.phase = 'up'; m.at = performance.now(); m.w = w;
    if (w.lod0 && model.lod !== 0) upgrade(w.kind, current.unit);
    wake();
  }

  // The drive-in (J03d): from the door down the middle lane, braking onto the turntable; the buttons work all the time.
  async function startDrive(w) {
    const model = await modelFor(w.kind, w.lod0);
    if (wanted !== w) return;
    clearTable();
    if (!model) { missing(w); return; }
    const pose = standing('hub', model.back);
    place(w.kind, model);
    angle = 0;
    turretDeg = -8;
    if (current.unit.turret) current.unit.turret.rotation.y = rad(turretDeg);
    move = { by: 'drive', at: performance.now(), turn: rad(pose.spin), pose, w, kind: w.kind };
    sound.drive(w.kind);
    wake();
  }
  const drive = {};
  function advanceDrive(now) {
    const m = move;
    driveAt(now - m.at, m.turn, drive);
    // the lane runs from the door (-z) to the turntable; spin 0 faces +z
    // unitSpin turns the unit to face the camera: its +x is the way to the camera, its -z the camera's right
    unitPose.position.set(-drive.left, 0, -drive.side);
    unitPose.rotation.set(0, drive.heading, -drive.pitch);
    const fade = Math.min(1, (now - m.at) / 140);
    current.unit.material.userData.own.uFade.value = fade;
    sound.driving(drive, now - m.at);
    dirtyShadow = true;
    if (drive.done) { endDrive(); return true; }
    return true;
  }
  function endDrive({ takeover = false } = {}) {
    const m = move;
    move = null;
    fadeIn = null;
    unitPose.position.set(0, 0, 0);
    unitPose.rotation.set(0, 0, 0);
    if (current) current.unit.material.userData.own.uFade.value = 1;
    angle = m.pose.spin;
    discOffset = m.pose.spin; // the disc stays at rest: the unit came in at its standing angle
    turretDeg = m.pose.turret;
    unitSpin.rotation.y = rad(-90);
    dirtyShadow = true;
    if (takeover) { sound.skip(); return; } // the show that took over answers; this one was told 'replaced'
    sound.arrived();
    if (m.w && wanted === m.w) { wanted = null; m.w.resolve('done'); emit('ready', m.kind); }
    if (m.w?.lod0 && current && current.lod !== 0) upgrade(m.kind, current.unit);
  }

  function skip() {
    if (!move) return;
    if (move.by === 'drive') { sound.skip(); endDrive(); wake(); return; }
    if (move.phase === 'down') { move.at = -1e9; }
    else if (move.phase === 'up') move.at = -1e9;
    wake();
  }

  // ---- parked units (bays 1 to 4, back to front), standing still: lod1
  let parkedList = [], parkedUnits = [];
  async function setParked(list) {
    const want = (list ?? []).slice(0, 4);
    if (want.join() === parkedList.join()) return;
    parkedList = want;
    const models = await Promise.all(want.map((k) => (isKind(k) ? load(k, 1) : null)));
    const shapes = await Promise.all(want.map((k) => (isKind(k) ? shape(k) : null)));
    if (want !== parkedList) return;
    for (const u of parkedUnits) { parkedRoot.remove(u.group); u.dispose(); }
    parkedShadow.clear();
    parkedUnits = [];
    models.forEach((m, i) => {
      if (!m) return;
      const u = makeUnit(m, { look, light, glow, fade: parkedFade });
      u.group.traverse((o) => { o.castShadow = o.receiveShadow = false; });
      // the middle of its footprint on the bay's point, the nose to the lane (render_unit-park.patch park(): heading 180)
      const b = new THREE.Box3().setFromBufferAttribute(m.hull.getAttribute('position')).applyMatrix4(m.hullMatrix);
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      u.group.rotation.y = Math.PI;
      u.group.position.set(BAYS[i][0] + cx, 0, BAYS[i][1] - cz);
      if (u.turret) u.turret.rotation.y = 0;
      u.kind = want[i]; // #343: unitAt answers with it
      parkedRoot.add(u.group);
      parkedUnits.push(u);
      if (shapes[i]) parkedShadow.add(u.group, shapes[i], HALL_OVER(BAYS[i][0], BAYS[i][1]), { x: BAYS[i][0], z: BAYS[i][1], r: 14 });
    });
    parkedDirty = true;
    renderer.compile?.(scene, camera);
    wake();
  }

  // ---- the look (#275): the stickers' atlas (full colour on the plates that face up, the one-colour mark on the sides, as in the battle) and
  // the sticker's own picture on the flag. Both change in the same frame: a tap only sets uniforms and draws the flag's canvas once the
  // picture is there; preload() fetches them before (the look screens, for every sticker the player has).
  let stickerId = null, lookAsk = 0;
  const atlas = loader.loadAsync(STICKERS_FILE).then((t) => {
    t.flipY = true; t.premultiplyAlpha = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
    look.uEmblems.value = t; look.uLogoOn.value = 1; wake();
    return t;
  }).catch(() => null);
  const pictures = new Map(); // sticker id -> Promise of its picture (null: none)
  /** The pictures of the stickers `ids`, fetched and decoded now, so that a tap later changes the flag at once. */
  function preloadStickers(ids) {
    for (const id of ids) {
      const s = stickerOf(id);
      if (!s || pictures.has(id)) continue;
      pictures.set(id, loadImage(STICKER_PICTURES + s.file).then(async (img) => { await img.decode?.().catch(() => {}); return img; }).catch(() => null));
    }
  }
  /** The flag's cloth for a camo's tones (sRGB hex): the darkest of them, by luminance (the owner's choice, #313). */
  const flagCloth = (tones) => tones.reduce((a, b) => (lum(b) < lum(a) ? b : a));
  const lum = (hex) => [1, 3, 5].reduce((sum, i, k) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.2126, 0.7152, 0.0722][k], 0);
  async function setLook({ sticker, camo } = {}) {
    const ask = ++lookAsk;
    const cells = sticker != null ? stickerCells(sticker) : null;
    if (cells) { preloadStickers([sticker]); }
    const img = cells ? await pictures.get(sticker) : null; // at once when preloaded (a resolved promise: the same task)
    if (ask !== lookAsk && sticker != null) return; // a newer tap
    if (camo !== undefined && camo !== null) {
      wear(look, { camo });
      flag.setCloth(flagCloth((camoOf(camo) ?? CAMOS[0]).tones)); // the camo sets the flag's colour too (#313)
    }
    if (cells && sticker !== stickerId) {
      stickerId = sticker;
      flag.setSticker(img);
      wear(look, { sticker });
      swayFrom = performance.now();
    }
    wake();
  }
  const loadImage = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
  flag.setSticker(null);

  // ---- the cards (#322)
  const cardsOf = createCards({ renderer, load, atlas, makeUnit, wear, mayDraw: () => !suspended });
  const resumed = []; // who waits for the renderer while the battle has it
  const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
  function cards(kinds, wanted, fn) {
    let stopped = false;
    (async () => {
      for (const kind of kinds.filter(isKind)) {
        let src = cardsOf.has(kind, wanted);
        if (!src) {
          await load(kind, 1); // before the frame it is drawn in
          do {
            do await nextFrame(); while (move?.by === 'drive' && !stopped); // the drive-in keeps its frames for itself
            while (suspended && !stopped) await new Promise((done) => resumed.push(done));
            if (stopped) return;
            src = await cardsOf.draw(kind, wanted);
          } while (!src && suspended); // the battle took the renderer just before it: again when it is back
        }
        if (stopped) return;
        if (src) fn(kind, src);
      }
    })();
    return () => { stopped = true; };
  }

  // ---- which unit is under a finger (#343): each unit's box through the full plate's projection, cut like the picture is (setCut), padded for a
  // thumb; the one nearest the camera wins where boxes overlap. Null while the stage hides (battle) or is not shown.
  const PAD = 14, corner = new THREE.Vector3(), box = new THREE.Box3();
  function unitAt(x, y) {
    const r = el.getBoundingClientRect();
    if (suspended || !r.width || !r.height) return null;
    const px = rect[0] + (x - r.left) / r.width * rect[2], py = rect[1] + (y - r.top) / r.height * rect[3]; // the point on the plate
    const k = r.width / rect[2]; // client px per plate px
    let best = null;
    const test = (group, kind, where) => {
      if (!group || !kind || (where === 'parked' && !parkedRoot.visible)) return;
      group.updateWorldMatrix(true, true);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      box.makeEmpty();
      group.traverse((m) => { // each mesh's own box, turned with it: much tighter than the group's axis-aligned one on a unit that is turned
        if (!m.isMesh || !m.visible || !m.geometry) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const g = m.geometry.boundingBox;
        for (let i = 0; i < 8; i++) {
          corner.set(i & 1 ? g.max.x : g.min.x, i & 2 ? g.max.y : g.min.y, i & 4 ? g.max.z : g.min.z).applyMatrix4(m.matrixWorld);
          box.expandByPoint(corner);
          corner.applyMatrix4(plateMatrix);
          const cx = (corner.x + 1) / 2 * PLATE.w, cy = (1 - corner.y) / 2 * PLATE.h;
          x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
        }
      });
      if (box.isEmpty()) return;
      const pad = PAD / k;
      if (px < x0 - pad || px > x1 + pad || py < y0 - pad || py > y1 + pad) return;
      const d = box.getCenter(corner).distanceTo(camera.position);
      if (!best || d < best.d) best = { kind, where, d };
    };
    test(current?.unit?.group, current?.kind, 'turntable');
    for (const u of parkedUnits) test(u.group, u.kind, 'parked');
    return best && { kind: best.kind, where: best.where };
  }

  // ---- turning by hand
  function turnable(target_, { onAngle } = {}) {
    let last = null, lastT = 0, v = 0, id = null;
    const offAngle = onAngle ? on('angle', onAngle) : () => {};
    const down = (e) => {
      if (id !== null) return;
      skip();
      const control = e.target?.closest?.('button, a, input, [role="button"]');
      if (control && control !== target_ && target_.contains(control)) return; // the buttons over the hangar stay buttons
      sound.unlock?.();
      id = e.pointerId; last = e.clientX; lastT = e.timeStamp; v = 0; speed = 0; angleTo = null; dragging = true;
      try { target_.setPointerCapture?.(id); } catch { /* a pointer that is gone already */ }
    };
    const moveH = (e) => {
      if (e.pointerId !== id || move) return;
      const dx = e.clientX - last, dtm = Math.max(1, e.timeStamp - lastT);
      angle += dx * DRAG_DEG_PER_PX;
      v = 0.6 * v + 0.4 * (dx * DRAG_DEG_PER_PX / dtm);
      last = e.clientX; lastT = e.timeStamp;
      dirtyShadow = true;
      emit('angle', angle);
      wake();
    };
    const up = (e) => {
      if (e.pointerId !== id) return;
      id = null; dragging = false;
      speed = reduced || e.timeStamp - lastT > 80 ? 0 : v;
      wake();
    };
    const touch = target_.style.touchAction;
    target_.style.touchAction = 'none'; // a finger turns the unit; the page does not scroll or zoom under it
    target_.addEventListener('pointerdown', down);
    target_.addEventListener('pointermove', moveH);
    target_.addEventListener('pointerup', up);
    target_.addEventListener('pointercancel', up);
    return () => {
      offAngle();
      target_.style.touchAction = touch;
      target_.removeEventListener('pointerdown', down);
      target_.removeEventListener('pointermove', moveH);
      target_.removeEventListener('pointerup', up);
      target_.removeEventListener('pointercancel', up);
    };
  }

  function on(name, fn) { listeners[name]?.add(fn); return () => listeners[name]?.delete(fn); }

  const onResize = () => { if (!suspended) resize(); };
  addEventListener('resize', onResize);
  claim();

  const stage = {
    show, skip, turnable, unitAt, setParked, setLook, preloadStickers, cards, on,
    setAngle(deg) { angleTo = null; speed = 0; angle = deg; dirtyShadow = true; emit('angle', angle); wake(); },
    setFlag(v) { flagOn = !!v; flag.group.visible = flagOn; wake(); },
    frame(name, { now = false } = {}) {
      if (name === frameName && glideAt < 0) return;
      frameName = name;
      el.dataset.frame = name;
      rectFrom = rect; rectTo = frameRect(name, width / height); glideAt = performance.now(); parkedFrom = parkedFade.value;
      if (now) { // no glide: the next frame stands there
        rect = rectTo; glideAt = -1;
        parkedFade.value = PARKED_IN.has(name) ? 1 : 0; parkedRoot.visible = parkedFade.value > 0;
      }
      if (current && !move) { const p = standing(name, current.back); angleTo = p.spin; turretDeg = p.turret; }
      wake();
    },
    preload(kinds) {
      const list = (kinds ?? []).filter(isKind);
      Promise.all(list.map((k) => load(k, 1))).then(() => list.slice(0, 3).forEach((k) => load(k, 0)));
    },
    quiet(on_) {
      quietOn = !!on_;
      if (quietOn) { sound.quiet(); if (move?.by === 'drive') endDrive(); }
      wake(); // one frame: the last picture
    },
    suspend() {
      if (suspended) return;
      suspended = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (move?.by === 'drive') endDrive();
      sound.quiet();
      el.hidden = true;
      target?.dispose(); target = null;
      // the GPU memory of the shadows goes too: the lights' maps (three makes them again) and the floor's targets (drawn again on resume)
      for (const l of shadowLights) { l.shadow.map?.dispose(); l.shadow.map = null; }
      tableShadow.release(); parkedShadow.release();
      // the lod0 models go; the one on the turntable comes back as lod1 until its lod0 is fetched again from the HTTP cache
      if (current?.lod === 0) { const kind = current.kind; clearTable(); load(kind, 1).then((m) => { if (m && !current) place(kind, m); }); }
      dropAllLod0();
    },
    resume() {
      if (!suspended) return;
      suspended = false;
      el.hidden = false;
      claim();
      for (const go of resumed.splice(0)) go();
      if (current && current.lod !== 0) upgrade(current.kind, current.unit);
      dirtyShadow = parkedDirty = true;
      wake();
    },
    /** Debug: the clock of the running move stands at `ms` after its start (null: runs again). */
    hold(ms) {
      if (ms === null || ms === undefined) { held = null; wake(); return; }
      const start = move?.at ?? performance.now();
      if (move?.by === 'lift' && move.phase !== 'down') { held = { now: start + ms }; }
      held = { now: start + ms };
      wake();
    },
    /** For tests and measurements. */
    debug: { tableShadow, parkedShadow, get frames() { return frames; }, get rect() { return rect.slice(); }, get glide() { return glideAt; }, get onTable() { return unitPose.children.length; }, get angle() { return angle; }, lod0: lod0InMemory, renderer, scene, get current() { return current && { kind: current.kind, lod: current.lod, back: current.back }; }, get move() { return move && { by: move.by, phase: move.phase, depth: move.depth }; }, get parked() { return parkedList.slice(); }, get pose() { return [...unitPose.position.toArray(), unitPose.rotation.x, unitPose.rotation.y, unitPose.rotation.z]; }, get fade() { return current ? fadeOf(current.unit).value : null; }, get fades() { return fading.map((f) => fadeOf(f.unit).value); } },
    get kind() { return current?.kind ?? null; },
    get busy() { return busy(); },
    dispose() {
      removeEventListener('resize', onResize);
      motionQuery?.removeEventListener?.('change', onMotion);
      stage.suspend();
      clearTable();
      table.dispose(); flag.dispose(); cardsOf.dispose(); tableShadow.dispose(); parkedShadow.dispose();
      el.remove();
    },
  };
  void UNIT_KINDS; void DRIVE;
  return stage;
}
