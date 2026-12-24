// The live hangar behind the screens (#272; a real hall since #405): the modelled hall (hall.js) with the units, the lift, the roller door and
// the flag. The camera goes round the unit on the lift (camera.js); the unit itself stands still. The interface is the one of
// stage/placeholder.js and the plan's section 4:
//
//   show(kind, {by: 'stand' | 'drive' | 'lift', lod0})   Promise 'done' | 'replaced' | 'missing'; never throws
//   skip()                          ends a drive-in or a lift now
//   unitAt(clientX, clientY)        {kind, where: 'turntable' | 'parked'} of the unit under that point (#343), {where: 'door'}, or null
//   turnable(el, {onAngle(deg)})    a drag on `el` takes the camera round and up or down, two fingers or the wheel closer, with a run-out; returns off()
//   setAngle(deg), home(), setLook({sticker, camo}), setParked([kind | null]), setFlag(on)      home: back to the frame's first view
//   door(open, {now, hold})         the roller door, true or false (hold: a search has it, until doorBack()); without an argument the other way; on('door', fn(open)) says where it goes
//   preloadStickers([id])           the stickers' pictures fetched and decoded now, so a later setLook changes the flag in the same frame (#275)
//   cards([kind], {sticker, camo}, fn(kind, src))   the units' card pictures in that look (cards.js), one a frame; returns stop()
//   frame('hub' | 'unit' | 'full' | 'look' | 'first' | 'dim', {now})   the camera glides there (now: no glide); the parked units and the equipment only in hub and dim
//   preload([kind]), quiet(on), still(on), suspend(), resume(), on('loading' | 'ready' | 'angle' | 'door', fn), kind, busy
//
// Drawing: only while something moves (a drive-in, the lift, the door, the camera and its run-out, the flag settling); then one last frame
// and nothing until the next change. Only the full screen goes on: there the camera strolls round the unit until a finger takes it.
// The page's one renderer (host.js) is the battle's too: whoever comes on screen sets what both use
// (resume() here, enter() there). The hangar draws into a target of its own with 4 x MSAA (the canvas has none with effects:on) and copies
// it to the canvas; its tank materials have their own uniforms, so nothing the battle set is read and nothing of it is written.
//
// Debug (?screen=...&debug, tests): hold(ms) stops the clock of the running drive-in or lift at `ms`, for the pictures of J03d and J04h.

import * as THREE from 'three';
import { KINDS, isShown, isStrike } from '../../sim/kinds.js';
import { stickerOf, stickerCells, camoOf, camoShape, CAMOS } from '../data/looks.js';
import { lidTone } from '../../render/camo_tones.js';
import { STICKERS_FILE } from '../../ui/logos.js';
import { TABLE, BAYS, FLAG, standing } from './frames.js';
import { firstView, keep, eyeOf, between, REACH, ROUND_PER_PX, UP_PER_PX, STROLL } from './camera.js';
import { driveAt, liftDown, liftUp, runOut, swayAt, doorAt, ease, LIFT, FADE_MS, GLIDE_MS } from './motion.js';
import { createLightUniforms, createLookUniforms, unitMaterial, setDoor, HALL } from './materials.js';
import { createHall, DOOR_BOX } from './hall.js';
import { createFlag } from './flag.js';
import { createFloorShadow } from './shadow.js';
import { loadUnit, loadCard, shapeOf, keepLod0, dropAllLod0, lod0InMemory } from './models.js';
import { createHallSound } from './hall_sound.js';
import { createCards } from './cards.js';
import { createFrameChain } from '../../perf/hangar_speed.js';
import { createResolutionController } from '../../render/adaptive_resolution.js';
import { askPrograms, rehearse, only } from './programs.js';
import { h } from '../ui/dom.js';

const HANGAR = 'assets/ui/journey/hangar.webp';
const STICKER_PICTURES = 'assets/ui/journey/';
const HALL_OVER = (x, z) => ({ x: x - 2, y: 9, z: z + 1, w: 5, d: 5 }); // the hall's light over a parked unit (render_unit-park.patch)
const TABLE_HALL = { x: HALL.x, y: HALL.y + 1.5, z: HALL.z, w: 7, d: 10 }; // the lamps over the lift, and the floods beside it
const SCENE_WAIT = 15000; // ms the painted picture stays over a hangar that is slow to load, at the most (#426)
const WARM_MS = 1000; // #447: after the hall opens or comes back from a battle: programs and textures still arrive
const FINE_WAIT = 8000; // ms a drive-in waits for the unit's hub model (lod0), at the most; then its match model comes
const LIFT_WAIT = 1500; // the same at the bottom of the lift
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const DOOR_FIRST = 850; // ms the roller door has before a unit drives in under it
const DOOR_KEY = 'wolfram.door'; // '0': the player shut the roller door
const NUMBERS = { heavy: 23, light: 12, buggy: 31, mortar: 64, lynx: 31, artillery: 52 }; // the design's plates; others by their code
const numberOf = (kind) => NUMBERS[kind] ?? 10 + ((KINDS[kind]?.code ?? 1) * 37) % 90;
const rad = (deg) => deg * Math.PI / 180;

/** `g` with its plates (TEXCOORD_1) as its last triangles, in a group of their own: 0 the unit, 1 its plates. */
export function platesApart(g) {
  const uv1 = g.getAttribute('uv1'), index = g.getIndex();
  if (g.groups.length || !uv1 || !index) return g;
  const own = [], plates = [];
  for (let i = 0; i < index.count; i += 3) (uv1.getX(index.getX(i)) > -0.5 ? plates : own).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  index.array.set([...own, ...plates]);
  index.needsUpdate = true;
  g.addGroup(0, own.length, 0);
  if (plates.length) g.addGroup(own.length, plates.length, 1);
  return g;
}

/** A unit's meshes from a loaded model: {group, turret, material, model, dispose}. Shares geometry with the model cache. */
export function makeUnit(model, { look, light, fade = { value: 1 }, glow = { value: new THREE.Vector3() }, fine = true }) {
  // two materials: one that can fade, and one for a unit that is all there, much cheaper to draw (materials.js `solid`, #495)
  const worn = { kind: model.kind, mask: model.mask, digits: model.digits, look, light, fade, glow, fine };
  const airy = unitMaterial(worn), solid = unitMaterial({ ...worn, solid: true }), meshes = [];
  const plated = airy.userData.own.uPlateLogo.value > 0, whole = plated ? [solid, airy] : solid; // the Vulture's plates are drawn (#437): those alone with the dear one
  for (const m of [airy, solid]) m.userData.own.uNumber.value = numberOf(model.kind);
  let material = fade.value < 1 ? airy : whole;
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = -model.foot;
  group.add(body);
  const mesh = (g, m4) => { const x = new THREE.Mesh(plated ? platesApart(g) : g, material); if (m4) { x.matrixAutoUpdate = false; x.matrix.copy(m4); } x.castShadow = x.receiveShadow = true; x.frustumCulled = false; meshes.push(x); return x; };
  body.add(mesh(model.hull, model.hullMatrix));
  let turret = null;
  if (model.turret) {
    turret = new THREE.Group();
    turret.add(mesh(model.turret));
    if (model.gun) { const g = mesh(model.gun); g.position.copy(model.gunAt); turret.add(g); }
    for (const r of model.riders ?? []) turret.add(mesh(r.geometry, r.matrix)); // the Rhino's barrel
    const mount = new THREE.Group(); // its place, and the way a raised one is turned before the stage turns `turret` itself
    mount.position.copy(model.turretAt);
    if (model.stand) { mount.rotation.y = model.stand.yaw; turret.rotation.z = model.stand.tilt; }
    mount.add(turret);
    body.add(mount);
  }
  for (const l of model.legs) body.add(mesh(l.geometry, l.matrix));
  return {
    group, turret, model,
    get material() { return material[0] ?? material; },
    /** Before a drawing: the material its fade asks for. */
    settle() { const now = fade.value < 1 ? airy : whole; if (now !== material) { material = now; for (const m of meshes) m.material = now; } },
    dispose() { airy.dispose(); solid.dispose(); },
  };
}

/** What every mesh of a unit has (its file's attributes, all floats), for a stand-in: the programs go by it, and what the graphics card makes at a first drawing. A test compares it with the models. */
export const UNIT_BARE = { position: 3, normal: 3, color: 3, uv: 2, uv1: 2, _part: 1 };
/** A unit without a shape: its programs are made with it, and it is drawn once, before there is a unit (#416). */
function standInUnit(worn) {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(UNIT_BARE)) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  g.setIndex([0, 1, 2]);
  const [mesh, solid] = [false, true].map((s) => {
    const m = new THREE.Mesh(g, unitMaterial({ kind: 'light', mask: null, digits: null, fade: { value: 1 }, solid: s, ...worn }));
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  });
  mesh.add(solid);
  return mesh;
}

/** What the camera must know of a model: half its length and width round the place it stands on, and its height (m). */
function sizeOf(model) {
  let l = 0, w = 0;
  for (let i = 0; model.xz && i < model.xz.length; i += 2) { l = Math.max(l, Math.abs(model.xz[i] - model.back)); w = Math.max(w, Math.abs(model.xz[i + 1])); }
  return { l: l || 3, w: w || 1.6, h: model.height || 2.4 };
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

/** The stage. `root`: its layer in #journey; `renderer`: the page's (host.js); `reduced`: no movement whatever the system says (&reduced=1); otherwise prefers-reduced-motion, followed live. `load`, `shape`: models.js's (tests give their own). `speed`: perf/hangar_speed.js, or null. */
export function createStage({ root, renderer, audio = null, reduced: forceReduced = false, maxRatio = 2, load: loadModel = loadUnit, card: loadCardModel = loadCard, shape: loadShape = shapeOf, hall: hallFile = null, fine = true, speed: log = null }) {
  if (!renderer) throw new Error('hangar: no renderer');
  const made = performance.now();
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
  const camera = new THREE.PerspectiveCamera(45, 844 / 390, 0.15, 160);

  const light = createLightUniforms();
  const look = createLookUniforms();
  const glow = { value: new THREE.Vector3() };

  // A screen that covers the hangar whole (still(), #453) has the page for itself: what would load, be made or go to the graphics card waits for `clear()`.
  let stillOn = false, free = null, letGo = null;
  const clear = async () => { while (stillOn) await free; };
  const load = (kind, lod) => (stillOn ? clear().then(() => loadModel(kind, lod)) : loadModel(kind, lod));
  const cardModel = (kind) => (stillOn ? clear().then(() => loadCardModel(kind)) : loadCardModel(kind));
  const shape = (kind) => (stillOn ? clear().then(() => loadShape(kind)) : loadShape(kind));
  let late = 0, uploads = Promise.resolve();
  /** A picture of the hall to the graphics card, not in one frame with all the others (#416); those that waited go one a frame. */
  function upload(texture) {
    const now = () => { if (!suspended) renderer.initTexture?.(texture); };
    if (!stillOn && !late) { now(); return; }
    late++;
    uploads = uploads.then(async () => { await clear(); await nextFrame(); await clear(); late--; now(); });
  }

  const loader = new THREE.TextureLoader();
  const tableShadow = createFloorShadow([TABLE.x - 12, TABLE.z - 9, 24]);
  const parkedShadow = createFloorShadow([6, -30, 30]);
  // the parked units show in the hub's frames only: the pictures of J04 and J05 have empty bays; they fade with the frame's glide
  const PARKED_IN = new Set(['hub', 'dim']);
  const parkedFade = { value: 1 };
  let parkedAt = -1, parkedFrom = 1;
  const occ = { texture: tableShadow.texture, rect: tableShadow.rect, parked: parkedShadow.texture, parkedRect: parkedShadow.rect, parkedK: parkedFade };
  const hall = createHall({
    light, occ, load: hallFile, fine, onChange: wake,
    onPicture: upload,
  });
  scene.add(hall.root);
  const flag = createFlag({ light });
  scene.add(flag.group);

  // Self-shadows of the unit on the turntable: the door from behind, the lamps from above, a little from the left front (lights that only cast; materials.js reads them).
  const shadowLights = [[7, 3.5, -33, 0.6], [TABLE.x - 3.2, 10.5, TABLE.z + 3.4, 2.5]].map(([x, y, z, radius]) => {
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
  const unitRoot = new THREE.Group(); // goes down with the lift
  const unitSpin = new THREE.Group(); // the model's x is the way it drives: its nose to the player
  const unitPose = new THREE.Group(); // drive-in offset, pitch
  unitRoot.position.set(TABLE.x, TABLE.top, TABLE.z);
  unitRoot.add(unitSpin);
  unitSpin.add(unitPose);
  scene.add(unitRoot);
  const parkedRoot = new THREE.Group();
  scene.add(parkedRoot);

  // ---- state
  let width = 1, height = 1, ratio = 1;
  // #447: the pixel ratio goes down a step when 30 frames a second is missed, and never up again while the page lives: a picture that gets
  // sharper and softer in turns is worse than a soft one. The battle has a controller of its own (main.js).
  let steps = null, stepsOf = 0, lower = false, ratioAtStart = 0; // the controller and the screen it is for; a step to take before the next picture; the ratio this visit began with
  let warmUntil = 0; // until then a frame says nothing about the phone's speed
  let target = null;
  let frameName = 'hub', size = null, home = firstView('hub'), cam = home, camFrom = home, camTo = home, glideAt = -1;
  let current = null; // {kind, unit, lod, back}
  let fading = [], fadeIn = null; // reduced motion: the units going away [{unit, at, from}], the one coming {unit, at}
  let turretDeg = 0, speed = 0, climb = 0, dragging = false, touchedAt = 0; // speed, climb: the camera's run-out, degrees per ms round and up
  let doorOpen = 0, doorMove = null, doorWant = false; // 0 shut .. 1 open; doorMove {at, from, to}
  let move = null; // {by: 'drive' | 'lift', at, kind, ...}
  let wanted = null; // {kind, opts, resolve, seq}
  let seq = 0;
  let quietOn = false, suspended = false, flagOn = true, swayFrom = -1e9;
  let lastNow = performance.now(), held = null;
  const listeners = { loading: new Set(), ready: new Set(), angle: new Set(), door: new Set() };
  const emit = (name, v) => listeners[name]?.forEach((fn) => { try { fn(v); } catch (err) { console.warn(err); } });
  const sound = createHallSound(audio);
  const busy = () => move !== null;
  const angleOf = () => home.az - cam.az; // degrees the unit seems turned to the right since the first view
  const strolls = () => frameName === 'full' && !reduced && !quietOn;

  keepLod0(() => new Set([current?.kind, wanted?.kind].filter(Boolean)));

  // ---- drawing
  let raf = 0, dirtyShadow = true, parkedDirty = true;
  function wake() { if (!raf && !suspended && !stillOn) { lastNow = performance.now(); raf = requestAnimationFrame(tick); } } // the first step after a rest is not a 64 ms jump
  const chain = createFrameChain(); // #445, the speed log: which of these frames have a frame time
  const logView = () => ({ ratio, ratioStart: ratioAtStart || ratio, drawW: target?.width ?? Math.round(width * ratio), drawH: target?.height ?? Math.round(height * ratio), reduced });
  function flushLog() { try { log?.flush(logView()); } catch (err) { console.warn('hangar: the speed record:', err); } }
  const onHidden = () => { if (!document.hidden) return; chain.cut(); flushLog(); ratioAtStart = ratio; };
  if (log) globalThis.document?.addEventListener?.('visibilitychange', onHidden);
  function smoothTarget(w, hgt) {
    const t = new THREE.WebGLRenderTarget(w, hgt, { samples: 4, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    t.texture.colorSpace = THREE.SRGBColorSpace;
    t.texture.internalFormat = 'RGBA8';
    t.isXRRenderTarget = true; // as render/effects.js: compiled as for the canvas, the bytes are the canvas's
    return t;
  }
  /** The canvas and the hangar's target at the ratio of now. */
  function fitRatio() {
    const screen = devicePixelRatio || 1;
    if (stepsOf !== screen) { stepsOf = screen; steps = createResolutionController({ devicePixelRatio: screen, cap: maxRatio, mayRaise: () => false }); }
    ratio = Math.min(screen, steps.ratio); // a screen under 1 is drawn as it is
    ratioAtStart ||= ratio;
    lower = false;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    const w = Math.round(width * ratio), hgt = Math.round(height * ratio);
    if (!target || target.width !== w || target.height !== hgt) {
      target?.dispose();
      target = smoothTarget(w, hgt);
    }
  }
  function resize() {
    width = Math.max(1, root.clientWidth || innerWidth);
    height = Math.max(1, root.clientHeight || innerHeight);
    fitRatio();
    aim({ now: true, stay: true }); // a turned phone keeps the player's view
    parkedFade.value = PARKED_IN.has(frameName) ? 1 : 0; parkedAt = -1;
    parkedRoot.visible = parkedFade.value > 0;
    wake();
  }
  /** The frame's first view for this screen and the unit that stands there; the camera glides to it. `stay`: only what is new of the unit counts, the player's own view stays. */
  function aim({ now = false, stay = false } = {}) {
    const was = home;
    home = firstView(frameName, { width, height, size });
    const view = glideAt >= 0 ? camTo : cam; // in the middle of a glide: where it goes, not where it happens to be
    const next = stay ? keep({ ...view, dist: view.dist * home.dist / was.dist, ty: home.ty, tan: home.tan, at: home.at }, frameName, home, size) : home;
    speed = climb = 0;
    if (now || reduced || quietOn) { cam = camTo = next; glideAt = -1; } else { camFrom = cam; camTo = next; glideAt = performance.now(); }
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
    renderer.shadowMap.autoUpdate = false; // the camera moves far more often than what casts: drawn again only then (render())
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x101112, 1);
    resize();
  }

  function setCamera(v) {
    const [x, y, z] = eyeOf(v);
    camera.position.set(x, y, z);
    camera.lookAt(TABLE.x, v.ty, TABLE.z);
    camera.fov = 2 * Math.atan(v.tan) * 180 / Math.PI;
    camera.aspect = width / height;
    camera.setViewOffset(width, height, (0.5 - v.at[0]) * width, (0.5 - v.at[1]) * height, width, height); // the unit stands where the screen has room for it
    camera.updateMatrixWorld();
    flag.group.visible = flagOn && z > FLAG.z + 4; // from behind the unit the cloth would hang before the eye
    hall.state.height.value = height * ratio;
  }

  let frames = 0;
  function render() {
    if (lower) fitRatio(); // here and not when it was decided: a canvas of another size is empty until it is drawn
    setCamera(cam);
    if (dirtyShadow) { tableShadow.draw(renderer); renderer.shadowMap.needsUpdate = true; dirtyShadow = false; }
    if (parkedDirty) { parkedShadow.draw(renderer); parkedDirty = false; }
    for (const u of [current?.unit, ...fading.map((f) => f.unit), ...parkedUnits]) u?.settle();
    drawScene();
    toCanvas();
    frames++;
  }
  function drawScene(into = target) { renderer.setRenderTarget(into); renderer.render(scene, camera); renderer.setRenderTarget(null); }
  function toCanvas() { copy.material.uniforms.uTex.value = target.texture; renderer.render(copyScene, copyCamera); }

  function tick(now) {
    raf = 0;
    if (suspended || stillOn) return;
    const dt = Math.max(0, Math.min(64, now - lastNow));
    lastNow = now;
    let moving = false, began = 0, ms = 0, stretch = 'rest';
    const counts = isOpen && held === null && !quietOn;
    if (counts) {
      log?.begin();
      began = performance.now(); // after begin(), which may wait for the graphics card
      ms = chain.ms(now);
      if (ms > 0 && now >= warmUntil && steps.frame(ms) !== null) lower = true;
      stretch = move || doorMove ? 'arrive' : dragging || speed || climb ? 'turn' : 'rest'; // as it stands before the update ends a movement
    }
    try {
      moving = update(held === null ? now : held.now, dt) && held === null;
      if (isOpen) render(); // before that the painted picture is over it
    } catch (err) { // a lost context or a bad frame: no loop of errors; the next wake() draws again
      console.warn('hangar: a frame failed', err);
      chain.cut();
      return;
    }
    const goesOn = moving && !quietOn;
    if (goesOn && !raf) raf = requestAnimationFrame(tick); // a wake() inside the update asked for it already: one loop, not two
    if (!counts) { chain.cut(); return; }
    chain.drawn(now, goesOn);
    log?.frame(now, ms, stretch, frameName, current?.kind, parkedRoot.visible ? parkedUnits.length : 0, performance.now() - began);
    if (!goesOn && !dragging) log?.rest(now);
  }

  /** Advances everything to `now`; true while something still moves. */
  function update(now, dt) {
    let moving = false;
    if (glideAt >= 0) {
      const k = quietOn || reduced ? 1 : Math.min(1, (now - glideAt) / GLIDE_MS), e = ease(k);
      cam = between(camFrom, camTo, e);
      if (k >= 1) glideAt = -1; else moving = true;
    }
    if (parkedAt >= 0) { // a clock of its own: a finger may take the camera while the hall empties
      const k = quietOn || reduced ? 1 : Math.min(1, (now - parkedAt) / GLIDE_MS);
      parkedFade.value = parkedFrom + ((PARKED_IN.has(frameName) ? 1 : 0) - parkedFrom) * ease(k);
      parkedRoot.visible = parkedFade.value > 0.001;
      if (k >= 1) parkedAt = -1; else moving = true;
    }
    // the camera after a drag: its run-out; in the full screen it strolls on by itself
    if (!dragging && glideAt < 0 && (speed !== 0 || climb !== 0) && dt <= 0) moving = true; // no time went by yet: the run-out is still to come
    else if (!dragging && glideAt < 0 && (speed !== 0 || climb !== 0)) {
      const [round, s] = runOut(speed, dt), [up, c] = runOut(climb, dt);
      const was = cam;
      cam = keep({ ...cam, az: cam.az + round, el: cam.el + up }, frameName, home, size);
      speed = cam.az === was.az ? 0 : s; climb = cam.el === was.el ? 0 : c; // at its end it stops
      moving = true; emit('angle', angleOf());
    } else if (!dragging && glideAt < 0 && strolls()) {
      const k = ease((now - touchedAt - STROLL.after) / STROLL.ease);
      if (k > 0) cam = keep({ ...cam, az: cam.az + STROLL.speed * k * dt / 1000 }, frameName, home, size);
      moving = true;
    }
    if (doorMove) {
      const d = doorAt(now - doorMove.at, doorMove.from, doorMove.to);
      doorOpen = d.open;
      if (d.done || reduced || quietOn) { doorOpen = doorMove.to; doorMove = null; sound.door?.('end'); } else moving = true;
      setDoor(light, doorOpen);
    }
    if (move) moving = advance(now) || moving;
    if (fading.length) {
      fading = fading.filter((f) => {
        const k = Math.min(1, (now - f.at) / FADE_MS);
        if (!f.stay) fadeOf(f.unit).value = f.from * (1 - k); // from where it was: a fade that is cut short does not pop
        if (k < 1) { moving = true; return true; }
        unitPose.remove(f.unit.group); f.unit.dispose(); dirtyShadow = true; return false; // its shadow goes with it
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
    const depth = Math.max(0, move?.depth ?? 0);
    unitRoot.position.y = TABLE.top - depth;
    hall.set({ door: doorOpen, lift: depth, gear: parkedFade.value });
    return moving;
  }

  // ---- showing units
  let upgrading = false; // the same unit in a finer model: the player's view stays
  function place(kind, model, fade = 1) {
    const unit = makeUnit(model, { look, light, glow, fine, fade: { value: fade } });
    const back = model.back;
    unit.group.position.x = -back;
    unit.group.rotation.y = 0;
    unitPose.add(unit.group);
    turretDeg = standing(frameName).turret;
    if (unit.turret) unit.turret.rotation.y = rad(turretDeg);
    current = { kind, unit, lod: model.lod, back };
    const other = sizeOf(model);
    if (!size || JSON.stringify(other) !== JSON.stringify(size)) { const first = !size; size = other; if (home.dist !== firstView(frameName, { width, height, size }).dist) aim({ now: first, stay: !first && upgrading }); }
    unitSpin.rotation.y = rad(-90);
    shadowFor(unit, kind);
    dirtyShadow = true;
    askScene(); // before the first frame that shows it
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
    for (const f of fading.splice(0)) { unitPose.remove(f.unit.group); f.unit.dispose(); }
    if (!current) return;
    dropShadow?.(); dropShadow = null;
    unitPose.remove(current.unit.group);
    current.unit.dispose();
    current = null;
    dirtyShadow = true;
  }

  /**
   * The best model there is now for `kind`: lod0 when asked and there, else lod1; null when neither loads. Upgrades later by itself.
   * `wait`: so many ms the lod0 has for itself, so that nothing has to be exchanged in sight (#426).
   */
  async function modelFor(kind, lod0, wait = 0) {
    if (lod0 && wait) { const fine = await Promise.race([load(kind, 0), pause(wait)]); if (fine) { if (stillOn) await clear(); return fine; } }
    const [one, zero] = [load(kind, 1), lod0 ? load(kind, 0) : Promise.resolve(null)];
    const first = await Promise.race([zero.then((m) => m ?? one), one.then((m) => (m ? m : zero))]);
    const best = first ?? (await zero) ?? (await one);
    if (stillOn) await clear(); // who asked makes the unit of it now
    return best;
  }
  function upgrade(kind, unit) {
    load(kind, 0).then(async (m) => {
      if (stillOn) await clear();
      if (!m || current?.unit !== unit || current.lod === 0) return;
      if (move) { pendingUpgrade = m; return; }
      swapTo(m);
    });
  }
  let pendingUpgrade = null;
  function swapTo(model) {
    // the finer model comes in over the other one, which goes when it is hidden: no jump (#426)
    const turret = current.unit.turret?.rotation.y ?? 0, old = current.unit, at = performance.now();
    dropShadow?.(); dropShadow = null;
    fading.push({ unit: old, at, from: fadeOf(old).value, stay: true });
    current = null;
    upgrading = true;
    const u = place(model.kind, model, 0);
    upgrading = false;
    if (u.turret) u.turret.rotation.y = turret;
    fadeIn = { unit: u, at, from: 0 };
    wake();
  }
  const fadeOf = (unit) => unit.material.userData.own.uFade;

  const finish = (w, how) => { if (w) w.resolve(how); };

  function show(kind, opts = {}) {
    const { by = 'stand', lod0 = true } = opts;
    return new Promise((resolve) => {
      if (!isShown(kind)) { resolve('missing'); return; }
      const w = { kind, lod0, resolve, seq: ++seq };
      if (wanted) finish(wanted, 'replaced');
      if (move?.by === 'drive') endDrive({ takeover: true }); // any new show takes over a drive-in: the unit stands on the table, the engine stops
      if (current?.kind === kind && !move && by !== 'drive') { wanted = null; resolve('done'); if (lod0 && current.lod !== 0) upgrade(kind, current.unit); return; }
      wanted = w;
      emit('loading', kind);
      if (by === 'lift' && current && !reduced) { startLift(w); return; }
      if (by === 'lift' && current && reduced) { crossFade(w); return; }
      if (by === 'drive' && !reduced && !isStrike(kind)) { startDrive(w); return; } // a strike's cart has no engine: it stands there
      standsNow = stand(w);
    });
  }

  async function stand(w) {
    const model = await modelFor(w.kind, w.lod0, isOpen ? 0 : FINE_WAIT); // under the painted picture there is time for the finest
    if (wanted !== w) return;
    clearTable();
    move = null;
    if (!model) { missing(w); return; }
    glowTo(0);
    place(w.kind, model);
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
    const model = await modelFor(w.kind, w.lod0, LIFT_WAIT);
    if (move !== m) return;
    if (wanted !== w) { atBottom(); return; } // another tap while it loaded
    m.waiting = false;
    clearTable();
    if (!model) { glowTo(1); m.waiting = true; wanted = null; w.resolve('missing'); return; }
    glowTo(0);
    place(w.kind, model);
    if (glideAt < 0) aim(); // the new unit comes up before the first view
    m.phase = 'up'; m.at = performance.now(); m.w = w;
    if (w.lod0 && model.lod !== 0) upgrade(w.kind, current.unit);
    wake();
  }

  // The drive-in (J03d): from the door down the middle lane, braking onto the turntable; the buttons work all the time.
  async function startDrive(w) {
    clearTable(); // after a battle the unit still stood there: it is on its way now
    wake();
    // Everything in the picture is there before it starts (#426): its hub model with its paint and its shadow, the hall, the parked units.
    const [model] = await Promise.all([modelFor(w.kind, w.lod0, FINE_WAIT), opened, Promise.race([shape(w.kind), pause(FINE_WAIT)])]);
    if (wanted !== w) return;
    clearTable();
    if (!model) { missing(w); return; }
    place(w.kind, model);
    turretDeg = -8;
    if (current.unit.turret) current.unit.turret.rotation.y = rad(turretDeg);
    if (doorHeld && !doorWant) { turretDeg = standing(frameName).turret; finish(w, 'done'); wanted = null; emit('ready', w.kind); if (w.lod0 && model.lod !== 0) upgrade(w.kind, current.unit); wake(); return; } // a search shut the door meanwhile (#407): it stands there
    const shut = doorOpen < 0.5; // it waits outside until the roller door is high enough
    if (shut) doorTo(true);
    move = { by: 'drive', at: performance.now() + (shut ? DOOR_FIRST : 0), shut, w, kind: w.kind, fresh: 2 };
    sound.drive(w.kind);
    wake();
  }
  const drive = {};
  function advanceDrive(now) {
    const m = move;
    if (m.fresh && held === null) { m.fresh--; m.at = now + (m.shut ? DOOR_FIRST : 0); } // its pictures go to the graphics card in the first frame: the clock starts after that
    driveAt(now - m.at, 0, drive);
    // the lane runs from the door (-z) to the lift, straight on
    // unitSpin turns the unit to face the camera: its +x is the way to the camera, its -z the camera's right
    unitPose.position.set(-drive.left, 0, -drive.side);
    unitPose.rotation.set(0, drive.heading, -drive.pitch);
    const fade = m.shut ? 1 : Math.min(1, Math.max(0, (now - m.at) / 140));
    current.unit.material.userData.own.uFade.value = fade;
    sound.driving(drive, Math.max(0, now - m.at));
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
    turretDeg = standing(frameName).turret;
    unitSpin.rotation.y = rad(-90);
    dirtyShadow = true;
    if (!doorKept()) doorTo(false); // it rolls down again behind the unit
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

  // ---- parked units (frames.js BAYS), standing still: lod1
  let parkedList = [], parkedUnits = [];
  async function setParked(list) {
    const want = (list ?? []).slice(0, BAYS.length);
    if (want.join() === parkedList.join()) return;
    parkedList = want;
    const models = await Promise.all(want.map((k) => (isShown(k) ? load(k, 1) : null)));
    const shapes = await Promise.all(want.map((k) => (isShown(k) ? shape(k) : null)));
    if (stillOn) await clear();
    if (want !== parkedList) return;
    for (const u of parkedUnits) { parkedRoot.remove(u.group); u.dispose(); }
    parkedShadow.clear();
    parkedUnits = [];
    models.forEach((m, i) => {
      if (!m) return;
      const u = makeUnit(m, { look, light, glow, fine, fade: parkedFade });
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
    askScene();
    wake();
  }

  // ---- the look (#275): the stickers' atlas (one on each side and at most one on top, as in the battle: tank_view.js STICKERS_AT) and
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
  function preloadStickers(ids, priority = 'low') { // after what the screen itself shows (#486)
    for (const id of ids) {
      const s = stickerOf(id);
      if (!s || pictures.has(id)) continue;
      pictures.set(id, loadImage(STICKER_PICTURES + s.file, priority).then(async (img) => { await img.decode?.().catch(() => {}); return img; }).catch(() => null));
    }
  }
  /** The flag's cloth for a camo's tones (sRGB hex): the darkest of them, by luminance (the owner's choice, #313). */
  const flagCloth = (tones) => tones.reduce((a, b) => (lum(b) < lum(a) ? b : a));
  const lum = (hex) => [1, 3, 5].reduce((sum, i, k) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.2126, 0.7152, 0.0722][k], 0);
  async function setLook({ sticker, camo } = {}) {
    const ask = ++lookAsk;
    const cells = sticker != null ? stickerCells(sticker) : null;
    if (cells) { preloadStickers([sticker], 'auto'); }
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
  const loadImage = (src, priority) => new Promise((ok, fail) => { const i = new Image(); i.fetchPriority = priority; i.onload = () => ok(i); i.onerror = fail; i.src = src; });
  flag.setSticker(null);

  // ---- the cards (#322)
  const cardsOf = createCards({ renderer, load: cardModel, atlas, makeUnit: (model, worn) => makeUnit(model, { ...worn, fine }), wear, mayDraw: () => !suspended && !stillOn });
  const resumed = []; // who waits for the renderer while the battle has it
  const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
  function cards(kinds, worn, fn) {
    let stopped = false;
    (async () => {
      await opened; // what is in sight has the line for itself (#426)
      for (const kind of kinds.filter(isShown)) {
        let src = cardsOf.has(kind, worn);
        if (!src) {
          while (wanted && !stopped) await nextFrame(); // a unit on its way in too
          await cardModel(kind); // before the frame it is drawn in
          do {
            do await nextFrame(); while (move?.by === 'drive' && !stopped); // the drive-in keeps its frames for itself
            while (suspended && !stopped) await new Promise((done) => resumed.push(done));
            if (stillOn) await clear();
            if (stopped) return;
            src = await cardsOf.draw(kind, worn);
          } while (!src && (suspended || stillOn)); // the battle took the renderer just before it, or the hangar was covered: again when it is back
        }
        if (stopped) return;
        if (src) fn(kind, src);
      }
    })();
    return () => { stopped = true; };
  }

  // ---- which unit is under a finger (#343): each unit's box through the camera, padded for a thumb; the one nearest the eye wins
  // where boxes overlap. No unit: the roller door. Null while the stage hides (battle) or is not shown.
  const PAD = 14, corner = new THREE.Vector3(), box = new THREE.Box3();
  function unitAt(x, y) {
    const r = el.getBoundingClientRect();
    if (suspended || !r.width || !r.height) return null;
    setCamera(cam);
    const px = x - r.left, py = y - r.top;
    /** A corner on the screen (px), or null behind the eye. */
    const onScreen = (v) => { const ahead = v.clone().applyMatrix4(camera.matrixWorldInverse).z; if (ahead > -0.2) return null; v.project(camera); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; };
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
          const at = onScreen(corner);
          if (!at) continue;
          const [cx, cy] = at;
          x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
        }
      });
      if (box.isEmpty()) return;
      const pad = PAD;
      if (px < x0 - pad || px > x1 + pad || py < y0 - pad || py > y1 + pad) return;
      const d = box.getCenter(corner).distanceTo(camera.position);
      if (!best || d < best.d) best = { kind, where, d };
    };
    test(current?.unit?.group, current?.kind, 'turntable');
    for (const u of parkedUnits) test(u.group, u.kind, 'parked');
    if (best) return { kind: best.kind, where: best.where };
    const { x0, x1, y0, y1, z } = DOOR_BOX, ends = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([a, b]) => onScreen(corner.set(a, b, z).clone()));
    if (camera.position.z < z || ends.some((e) => !e)) return null;
    const xs = ends.map((e) => e[0]), ys = ends.map((e) => e[1]);
    return px >= Math.min(...xs) && px <= Math.max(...xs) && py >= Math.min(...ys) && py <= Math.max(...ys) ? { where: 'door' } : null;
  }

  // ---- the roller door
  const doorKept = () => { try { return globalThis.localStorage?.getItem(DOOR_KEY) !== '0'; } catch { return true; } }; // as the player left it; open for a new one
  let doorHeld = false; // a search has the door (door(open, {hold}) until doorBack()): a drive-in leaves it as it is
  function doorTo(open, { now = false } = {}) {
    if (doorWant === !!open && doorMove && !now) return; // on its way there already
    doorWant = !!open;
    const to = doorWant ? 1 : 0;
    emit('door', doorWant);
    if (now || reduced || suspended || quietOn) { doorMove = null; doorOpen = to; setDoor(light, to); dirtyShadow = true; } else if (doorOpen !== to || doorMove) { doorMove = { at: performance.now(), from: doorOpen, to }; sound.door?.(doorWant ? 'up' : 'down'); }
    wake();
  }

  // ---- the camera by hand: one finger goes round and up or down, two come closer; the wheel too
  function turnable(target_, { onAngle } = {}) {
    const fingers = new Map(); // id -> {x, y}
    let lastT = 0, vx = 0, vy = 0, apart = 0;
    const offAngle = onAngle ? on('angle', onAngle) : () => {};
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    /** Degrees round and up, and how much closer; in the middle of a glide the glide goes on, from and to views moved as much. */
    const go = (round, up = 0, closer = 1) => {
      const moved = (v) => ({ ...v, az: v.az + round, el: v.el + up, dist: v.dist / closer });
      cam = keep(moved(cam), frameName, home, size);
      if (glideAt >= 0) { camFrom = moved(camFrom); camTo = keep(moved(camTo), frameName, home, size); }
      emit('angle', angleOf());
      wake();
    };
    const down = (e) => {
      if (e.isPrimary && fingers.size) { fingers.clear(); dragging = false; } // the first finger of a new touch: one whose end was never told (a dialog came over it) is gone
      if (fingers.size > 1) return;
      const control = e.target?.closest?.('button, a, input, [role="button"]');
      if (control && control !== target_ && target_.contains(control)) return; // the buttons over the hangar stay buttons
      if (!fingers.size) skip();
      sound.unlock?.();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      lastT = e.timeStamp; vx = vy = 0; speed = climb = 0; dragging = true;
      chain.touch();
      if (fingers.size === 2) apart = spread();
      try { target_.setPointerCapture?.(e.pointerId); } catch { /* a pointer that is gone already */ }
    };
    const moveH = (e) => {
      const f = fingers.get(e.pointerId);
      if (!f || move) return;
      const dx = e.clientX - f.x, dy = e.clientY - f.y, dtm = Math.max(1, e.timeStamp - lastT);
      f.x = e.clientX; f.y = e.clientY; lastT = e.timeStamp;
      chain.moved(e);
      if (fingers.size === 2) { const now = spread(); if (now > 0 && apart > 0) go(0, 0, now / apart); apart = now; vx = vy = 0; return; }
      go(-dx * ROUND_PER_PX, dy * UP_PER_PX);
      vx = 0.6 * vx - 0.4 * dx * ROUND_PER_PX / dtm; vy = 0.6 * vy + 0.4 * dy * UP_PER_PX / dtm;
    };
    const up = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      if (fingers.size) { vx = vy = 0; return; }
      dragging = false;
      touchedAt = performance.now();
      const slow = reduced || e.timeStamp - lastT > 80;
      speed = slow ? 0 : vx; climb = slow ? 0 : vy;
      wake();
    };
    const wheel = (e) => { if ((REACH[frameName] ?? REACH.hub).zoom[0] === 1) return; e.preventDefault(); touchedAt = performance.now(); chain.moved(e); go(0, 0, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.002)); };
    const touch = target_.style.touchAction;
    target_.style.touchAction = 'none'; // a finger moves the camera; the page does not scroll or zoom under it
    const all = [['pointerdown', down], ['pointermove', moveH], ['pointerup', up], ['pointercancel', up], ['lostpointercapture', up], ['wheel', wheel]];
    for (const [t, fn] of all) target_.addEventListener(t, fn, t === 'wheel' ? { passive: false } : undefined);
    return () => {
      offAngle();
      if (fingers.size) { fingers.clear(); dragging = false; }
      target_.style.touchAction = touch;
      for (const [t, fn] of all) target_.removeEventListener(t, fn);
    };
  }

  function on(name, fn) { listeners[name]?.add(fn); return () => listeners[name]?.delete(fn); }

  const onResize = () => { if (!suspended) resize(); };
  addEventListener('resize', onResize);
  doorWant = doorKept();
  setDoor(light, doorOpen);
  claim();

  // ---- the painted picture stays over the canvas until all of the hangar is there (#426): the hall, the stickers, the flag, the parked
  // units, and a unit that stands (one that drives in comes after it). Then it goes in one soft change.
  // Until then no frame is drawn, so none waits for a shader (#416): all programs, a unit's too, are asked for now and are made while the
  // files load. Then everything that may come in the picture is drawn once under the painted one (firstDrawings), because the page waits
  // for the graphics card at a first drawing too. A hangar that opens before that is done (after SCENE_WAIT, or a battle came between) draws
  // each thing for the first time in sight, as it did before #416.
  let isOpen = false, lookSet = null, parkedSet = null, standsNow = null;
  const anyUnit = standInUnit({ look, light, glow, fine }); // kept: with it the units' programs stay, whatever unit goes
  const anyShade = new THREE.Mesh(anyUnit.geometry, new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: anyUnit.material.side })); // a unit as WebGLShadowMap draws it
  const small = smoothTarget(1, 1), smallShade = new THREE.WebGLRenderTarget(1, 1); // of the same kind as what the scene and the lights' shadow maps are drawn into: only that counts
  const inScene = (root, into = target) => ({ root, camera, target: into, lights: scene });
  /** The programs of what stands in the scene now: there already, unless a model is unlike the stand-in. Not while the battle has the renderer: its settings would make others. */
  function askScene() { if (!suspended) askPrograms(renderer, [inScene(scene)]); }
  const onCanvas = { root: copyScene, camera: copyCamera };
  askPrograms(renderer, [inScene(anyUnit), inScene(anyShade, smallShade), inScene(hall.standIns), inScene(scene), ...tableShadow.jobs(), onCanvas]);
  /** Steps for rehearse(): a unit's stand-in and its shadows, each part of the hall (the shaft under the lift and the view through the door too), the flag and the units that stand there. */
  function firstDrawings() {
    const shade = () => { const drop = tableShadow.add(anyUnit, anyUnit.geometry, TABLE_HALL, { x: TABLE.x, z: TABLE.z, r: 14 }); try { tableShadow.draw(renderer); } finally { drop(); } };
    const alone = (thing, shades = false) => ({
      programs: askPrograms(renderer, [inScene(thing, small), ...(shades ? [inScene(anyShade, smallShade)] : [])]),
      draw() {
        if (thing === anyUnit) scene.add(thing);
        else if (!thing.parent) return; // a unit that went meanwhile
        const back = only(scene, thing);
        if (shades) renderer.shadowMap.needsUpdate = true;
        try { drawScene(small); } finally { back(); if (thing === anyUnit) scene.remove(thing); }
      },
    });
    setCamera(cam);
    return [
      alone(anyUnit), alone(anyUnit, true), // the second into the lights' shadow maps too: three.js has one material for all of them and makes its program for the lights of whoever comes first, and a card may be drawn before the hangar
      ...[...Object.values(hall.parts), flag.group, current?.unit.group, ...parkedUnits.map((u) => u.group)].filter(Boolean).map((thing) => alone(thing)),
      { programs: askPrograms(renderer, tableShadow.jobs()), draw: shade },
      { programs: askPrograms(renderer, [onCanvas]), draw: toCanvas },
    ];
  }
  const opened = Promise.race([(async () => {
    await hall.ready; await atlas;
    for (let was; was !== parkedSet;) { was = parkedSet; await lookSet; await was; } // a list that came meanwhile counts too
    await standsNow;
    const going = () => !suspended && !isOpen; // open already: it took longer than SCENE_WAIT, and now a player looks
    do { if (stillOn) await clear(); if (going()) await rehearse(renderer, firstDrawings(), () => going() && !stillOn); } while (stillOn && going());
  })().catch((err) => console.warn('hangar: its first picture:', err)), (async () => { do { await clear(); await pause(SCENE_WAIT); } while (stillOn); })()]).then(() => { // covered: the wait begins again after it
    isOpen = true; dirtyShadow = parkedDirty = true; small.dispose(); smallShade.dispose();
    warmUntil = performance.now() + WARM_MS;
    if (!suspended) log?.opened(performance.now(), performance.now() - made); // a battle came first: nobody saw it open
    wake();
  });
  opened.then(() => hall.ready).then((ok) => { if (ok) requestAnimationFrame(() => requestAnimationFrame(() => still.classList?.add('is-gone'))); }); // drawn under it first

  const stage = {
    show, skip, turnable, unitAt, preloadStickers, cards, on, opened,
    setParked: (list) => (parkedSet = setParked(list)),
    setLook: (l) => (lookSet = setLook(l)),
    setAngle(deg) { speed = climb = 0; glideAt = -1; cam = keep({ ...(camTo ?? cam), az: home.az - deg }, frameName, home, size); emit('angle', angleOf()); wake(); },
    /** Debug and made-up screens: the camera straight to a view {az, el, dist}, or only a part of it. */
    look(v) { speed = climb = 0; glideAt = -1; cam = keep({ ...camTo, ...v }, frameName, home, size); touchedAt = performance.now(); wake(); },
    home() { touchedAt = performance.now(); aim(); emit('angle', 0); wake(); },
    door(open, o) {
      if (open === undefined) { open = !doorWant; try { globalThis.localStorage?.setItem(DOOR_KEY, open ? '1' : '0'); } catch { /* only this visit then */ } } // the player's own choice is kept
      if (o?.hold !== undefined) doorHeld = !!o.hold;
      if (!open && move?.by === 'drive') skip(); // it stands inside: nothing drives through a door on its way down
      doorTo(open, o);
    },
    /** The door as the player left it: after a search that shut it. */
    doorBack(o) { doorHeld = false; if (doorWant !== doorKept()) doorTo(doorKept(), o); },
    get doorOpen() { return doorWant; },
    setFlag(v) { flagOn = !!v; wake(); },
    frame(name, { now = false } = {}) {
      if (name === frameName && glideAt < 0) return;
      frameName = name;
      el.dataset.frame = name;
      parkedFrom = parkedFade.value; parkedAt = performance.now();
      touchedAt = performance.now();
      if (name === 'full' && !now) { const at = cam; aim(); camTo = keep({ ...home, az: at.az, el: at.el }, name, home, size); } else aim({ now }); // the full screen opens from where the player stood
      if (now || reduced || quietOn) { // no glide: the next frame stands there
        cam = camTo; glideAt = parkedAt = -1;
        parkedFade.value = PARKED_IN.has(name) ? 1 : 0; parkedRoot.visible = parkedFade.value > 0;
      }
      if (current && !move) turretDeg = standing(name).turret;
      wake();
    },
    preload(kinds) {
      const list = (kinds ?? []).filter(isShown);
      Promise.all(list.map((k) => load(k, 1))).then(() => list.slice(0, 3).forEach((k) => load(k, 0)));
    },
    quiet(on_) {
      quietOn = !!on_;
      if (quietOn) { sound.quiet(); if (move?.by === 'drive') endDrive(); }
      wake(); // one frame: the last picture
    },
    /** A screen covers the hangar whole (the rank road, #453): nothing is drawn, loaded or freed, no sound; off again draws one frame and is back at once. */
    still(on_) {
      if (stillOn === !!on_) return;
      stillOn = !!on_;
      if (stillOn) free = new Promise((done) => { letGo = done; }); else letGo();
      el.classList.toggle('is-still', stillOn);
      if (!stillOn) { wake(); return; }
      if (move?.by === 'drive') endDrive();
      sound.quiet();
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
    suspend() {
      if (suspended) return;
      suspended = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      chain.cut();
      flushLog(); // the visit is over (#445)
      ratioAtStart = 0;
      if (move?.by === 'drive') endDrive();
      sound.quiet();
      el.hidden = true;
      target?.dispose(); target = null;
      // the GPU memory of the shadows goes too: the lights' maps (three makes them again) and the floor's targets (drawn again on resume)
      renderer.shadowMap.autoUpdate = true; // the battle has its own way with it
      hall.release();
      for (const l of shadowLights) { l.shadow.map?.dispose(); l.shadow.map = null; }
      tableShadow.release(); parkedShadow.release();
      // the lod0 models go; the one on the turntable comes back as lod1 until its lod0 is fetched again from the HTTP cache
      if (current?.lod === 0) { const kind = current.kind; clearTable(); load(kind, 1).then((m) => { if (m && !current && !wanted) place(kind, m); }); }
      dropAllLod0();
    },
    resume() {
      if (!suspended) return;
      suspended = false;
      el.hidden = false;
      warmUntil = performance.now() + WARM_MS;
      claim();
      aim({ now: true });
      doorHeld = false;
      doorTo(doorKept(), { now: true }); // after a battle it is as the player left it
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
    debug: { tableShadow, parkedShadow, get frames() { return frames; }, hall, camera, get view() { return { ...cam, eye: eyeOf(cam) }; }, get home() { return home; }, get size() { return size; }, get ratio() { return ratio; }, get door() { return doorOpen; }, get glide() { return glideAt; }, get onTable() { return unitPose.children.length; }, get angle() { return angleOf(); }, lod0: lod0InMemory, renderer, scene, get current() { return current && { kind: current.kind, lod: current.lod, back: current.back }; }, get move() { return move && { by: move.by, phase: move.phase, depth: move.depth }; }, get parked() { return parkedList.slice(); }, get pose() { return [...unitPose.position.toArray(), unitPose.rotation.x, unitPose.rotation.y, unitPose.rotation.z]; }, get fade() { return current ? fadeOf(current.unit).value : null; }, get fades() { return fading.map((f) => fadeOf(f.unit).value); } },
    get kind() { return current?.kind ?? null; },
    get busy() { return busy(); },
    dispose() {
      removeEventListener('resize', onResize);
      motionQuery?.removeEventListener?.('change', onMotion);
      stage.suspend();
      if (log) globalThis.document?.removeEventListener?.('visibilitychange', onHidden);
      clearTable();
      hall.dispose(); flag.dispose(); cardsOf.dispose(); tableShadow.dispose(); parkedShadow.dispose(); anyUnit.traverse((o) => o.material.dispose()); anyShade.material.dispose();
      el.remove();
    },
  };
  hall.ready.then((ok) => { if (ok && doorWant && doorOpen === 0 && !doorMove) doorTo(true, { now: true }); }); // it stands as the player left it
  return stage;
}
