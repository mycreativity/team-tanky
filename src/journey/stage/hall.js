// The modelled hangar (#405, #407): assets/models/hangar/hall.glb with its baked light, made by tools/blender/hangar. It is drawn unlit: every
// group has its paint (<group>_albedo) and two light maps, `base` (skylights, windows, lamps, floods) and `door` (the day through the
// open roller door), added by how far the door is open. Nine draw calls with everything on.
//
//   const hall = createHall({light, occ, onChange, onPicture, fine})      fine: the pictures at full size (the laptop), else at most 1024 px
//   hall.root, hall.ready (Promise), hall.set({door, lift, gear, time})      door 0..1 open; lift: m the platform is down; gear 0..1: the hub's equipment
//   hall.release()     the GPU gives back its share for a battle; the next frame uploads it again
//   hall.standIns      wears every material of the hall before its files are there, for their programs (programs.js, #416)
//   onPicture(texture) a picture of the hall has come, each in a turn of its own: it can go to the graphics card
//
// The floor takes the units' soft shadows (shadow.js, `occ`) and, a little, the daylight's mirror image: the door shines in the concrete.
// Outside the door is a painting (assets/models/hangar/outside.webp) looked at by direction, so its horizon stays level at the eye's height.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DOOR } from './frames.js';
import { LIGHT_PARS } from './materials.js';

const DIR = 'assets/models/hangar/';
const FLOOR = [-7, -33, 35, 41]; // x, z of the floor atlas' corner and its size (hangar.py FLOOR)
export const DOOR_UP = 6.76; // m the curtain goes up
/** Drawn from the front to the back, the units first (0): what is hidden costs the graphics chip nothing then, and the floor's shine is dear (#495). */
const BEHIND = { shell: 2, floor: 3 }, FAR_ORDER = 4;
const GROUPS = { floor: 'floor', shell: 'shell', steel: 'steel', gear: 'gear', curtain: 'moving', platform: 'moving', rim: 'moving', shaft: 'moving' };

/** GLSL: the hall's own picture curve: the baked light is linear and goes over 1 by the lamps. Units are lit in the picture's own range and do not take it. */
const TONE = /* glsl */ `
vec3 hallTone(vec3 c) { c *= uExposure; return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0); }
`;

function hallMaterial({ maps, light, occ, state, kind }) {
  return new THREE.ShaderMaterial({
    side: kind === 'curtain' || kind === 'rim' ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: {
      ...light, uAlbedo: maps.albedo, uBase: maps.base, uDay: maps.door, uTops: { value: new THREE.Vector2(1, 1) }, uDoor: state.door, uGear: state.gear, uExposure: state.exposure,
      ...(kind === 'floor' && { uGearShade: maps.gear, uFloor: { value: new THREE.Vector4(...FLOOR) } }),
      ...((kind === 'floor' || kind === 'platform' || kind === 'rim') && { uOcc: occ.texture, uOccRect: occ.rect, uOcc2: occ.parked, uOccRect2: occ.parkedRect, uParkedK: occ.parkedK }),
    },
    defines: { FLOOR: kind === 'floor' ? 1 : 0, TOP: kind === 'platform' || kind === 'rim' ? 1 : 0, GEAR: kind === 'gear' ? 1 : 0, CURTAIN: kind === 'curtain' ? 1 : 0, SHAFT: kind === 'shaft' ? 1 : 0 },
    vertexShader: 'varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      ${LIGHT_PARS}
      uniform sampler2D uAlbedo, uBase, uDay;
      uniform vec2 uTops;
      uniform float uDoor, uGear, uExposure, uGlow;
      #if FLOOR == 1
        uniform sampler2D uGearShade;
      #endif
      #if FLOOR == 1 || TOP == 1
        uniform sampler2D uOcc, uOcc2;
        uniform vec4 uOccRect, uOccRect2;
        uniform float uParkedK;
      #endif
      varying vec2 vUv;
      varying vec3 vP;
      ${TONE}
      float dither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
      void main() {
        #if CURTAIN == 1
          if (vP.y > 7.03) discard; // rolled up in its housing
        #endif
        #if GEAR == 1
          if (dither() >= uGear) discard;
        #endif
        vec3 albedo = texture2D(uAlbedo, vUv).rgb;
        vec3 b = texture2D(uBase, vUv).rgb, d = texture2D(uDay, vUv).rgb;
        b *= b * uTops.x; d *= d * (uTops.y * uDoor);
        #if SHAFT == 1
          float deep = smoothstep(-4.6, -0.1, vP.y);
          b = vec3(0.55, 0.6, 0.66) * mix(0.05, 0.9, deep * deep); d = vec3(0.0);
          albedo += vec3(1.0, 0.45, 0.06) * uGlow * 0.6 * deep;
        #endif
        vec3 shine = vec3(0.0);
        #if FLOOR == 1 || TOP == 1
          vec3 o = min(texture2D(uOcc, (vP.xz - uOccRect.xy) * uOccRect.z).rgb + texture2D(uOcc2, (vP.xz - uOccRect2.xy) * uOccRect2.z).rgb * uParkedK, vec3(1.0));
          float sky = 1.0 - clamp(0.62 * o.g + 0.36 * o.b, 0.0, 0.94), day = 1.0 - clamp(0.8 * o.r + 0.2 * o.b, 0.0, 0.96);
          #if FLOOR == 1
            float shade = mix(1.0, texture2D(uGearShade, vUv).r, uGear);
            sky *= shade; day *= mix(1.0, shade, 0.5);
          #endif
          b *= sky; d *= day;
          // worn smooth where it is dark and oily, dull where it is dusty
          float lum = dot(albedo, vec3(0.33));
          float rough = mix(0.34, 0.75, smoothstep(0.02, 0.16, lum));
          vec3 V = normalize(cameraPosition - vP);
          shine = hangarSheen(vP, vec3(0.0, 1.0, 0.0), V, uQ_door, uL_door, rough * rough, vec3(0.05)) * day * 0.1
            + hangarSheen(vP, vec3(0.0, 1.0, 0.0), V, uQ_hall, uL_hall, rough * rough, vec3(0.04)) * sky * 0.2;
        #endif
        gl_FragColor = vec4(hallTone(albedo * (b + d) + shine), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

const OUTSIDE = { horizon: 0.4464, wide: 1.75, high: 1.75 * 672 / 1584 }; // of the picture: where its horizon is (from below), radians it spans

/** The view through the door: far away, so it goes by where the eye looks, not by where the wall stands. */
function outsideMaterial(map, state) {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uDoor: state.door },
    vertexShader: 'varying vec3 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uDoor; varying vec3 vP;
      void main() {
        vec3 d = normalize(vP - cameraPosition);
        float az = atan(d.x, -d.z) - 0.12, el = asin(d.y);
        vec2 uv = vec2(0.5 + az / ${OUTSIDE.wide.toFixed(3)}, ${OUTSIDE.horizon.toFixed(4)} + el / ${OUTSIDE.high.toFixed(4)});
        uv.x = 1.0 - abs(1.0 - mod(uv.x, 2.0)); // further round the coast goes on, mirrored
        vec3 c = texture2D(uMap, clamp(uv, 0.002, 0.998)).rgb;
        gl_FragColor = vec4(mix(c, vec3(1.0), 0.1), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Soft halos round the lamps: one Points draw, added over the picture. */
function halos(state) {
  const at = [], tint = [], size = [];
  const put = (x, y, z, c, s) => { at.push(x, y, z); tint.push(...c); size.push(s); };
  for (const x of [0.6, 14.4]) for (const z of [0, -8, -16, -24, -30]) put(x, 7.3, z, [1, 0.7, 0.36], 2.6);
  for (const x of [-6, 20.9]) for (const z of [-3.6, -12.4]) put(x, 5.2, z, [1, 0.88, 0.68], 3.4);
  for (const z of [-10.2, -17, -23.65]) put(24.6, 3.75, z, [0.75, 0.9, 1], 1.8);
  put(13.3, 8.05, -32.7, [1, 0.38, 0.04], 1.6);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uHeight: state.height, uPulse: state.pulse },
    vertexShader: `attribute vec3 aTint; attribute float aSize; varying vec3 vT; uniform float uHeight, uPulse;
      void main() { vec4 v = viewMatrix * vec4(position, 1.0); vT = aTint * (aTint.g < 0.5 ? uPulse : 1.0); gl_Position = projectionMatrix * v; gl_PointSize = aSize * uHeight * projectionMatrix[1][1] * 0.5 / max(-v.z, 0.5); }`,
    fragmentShader: `varying vec3 vT; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float k = pow(max(1.0 - r, 0.0), 2.6); gl_FragColor = vec4(vT * k * 0.42, 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  p.frustumCulled = false;
  p.renderOrder = 5;
  return p;
}

const fetchImage = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error(src)); i.src = src; });

/** A picture no larger than `most` px a side (phones: a quarter of the memory of the two big ones, no difference on a small screen). */
async function sized(src, most) {
  const image = await fetchImage(src);
  if (Math.max(image.width, image.height) <= most || typeof createImageBitmap !== 'function') return image;
  const k = most / Math.max(image.width, image.height);
  return createImageBitmap(image, { resizeWidth: Math.round(image.width * k), resizeHeight: Math.round(image.height * k), resizeQuality: 'high' });
}

/** What a mesh of hall.glb has that counts for its program (three.js: colours of three parts, no second uv); a test compares it with the file. */
export const HALL_BARE = { color: 3 };

export function createHall({ light, occ, onChange = () => {}, onPicture = () => {}, load = null, fine = true }) {
  const root = new THREE.Group();
  const state = { door: { value: 0 }, gear: { value: 1 }, exposure: { value: 1 }, height: { value: 390 }, pulse: { value: 0 } };
  const textures = [], parts = {};
  let gone = false;
  const texture = (name, srgb = false) => {
    const t = new THREE.Texture();
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.flipY = false; t.anisotropy = srgb ? 4 : 1; t.generateMipmaps = srgb;
    t.minFilter = srgb ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    textures.push(t);
    return { value: t, name };
  };
  const picture = async (u) => { u.value.image = await sized(`${DIR}${u.name}.webp`, fine || u.name === 'outside' ? 2048 : 1024); // the view stays an <img>: WebGL does not turn an ImageBitmap over (flipY)
    u.value.needsUpdate = true;
    if (!gone) onPicture(u.value); };

  // The materials are there before the files, and `standIns` wears them: their programs are made while the files load (#416).
  const maps = {};
  for (const g of new Set(Object.values(GROUPS))) maps[g] = { albedo: texture(`${g}_albedo`, true), base: texture(`${g}_base`), door: texture(`${g}_door`) };
  maps.floor.gear = texture('floor_gear');
  const outside = texture('outside', true);
  outside.value.flipY = true;
  const worn = Object.fromEntries(Object.entries(GROUPS).map(([kind, g]) => [kind, hallMaterial({ maps: maps[g], light, occ, state, kind })]));
  const plain = new THREE.MeshBasicMaterial({ vertexColors: true }); // what glows, and whatever has no group
  const far = new THREE.Mesh(new THREE.PlaneGeometry(90, 40), outsideMaterial(outside.value, state));
  far.position.set(7, 12, -46);
  far.renderOrder = FAR_ORDER;
  const lamps = halos(state);
  const bare = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(HALL_BARE)) bare.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size));
  const standIns = new THREE.Group();
  standIns.add(...[...Object.values(worn), plain].map((m) => new THREE.Mesh(bare, m)), far.clone(), lamps.clone());

  const read = load ?? (() => new GLTFLoader().loadAsync(`${DIR}hall.glb`));
  const ready = (async () => {
    const file = read(); // the model and its pictures at the same time (#426)
    const [gltf] = await Promise.all([file, ...[...Object.values(maps).flatMap((m) => Object.values(m)), outside].map(picture)]);
    if (!gltf || gone) return false;
    const tops = gltf.scene.userData.tops ?? {};
    for (const mesh of [...gltf.scene.children]) {
      const group = GROUPS[mesh.name];
      mesh.material = worn[mesh.name] ?? plain;
      if (group) mesh.material.uniforms.uTops.value.set(tops[`${group}_base`] ?? 1, tops[`${group}_door`] ?? 1);
      mesh.castShadow = mesh.receiveShadow = false;
      mesh.userData.y = mesh.position.y;
      mesh.renderOrder = BEHIND[mesh.name] ?? 1;
      parts[mesh.name] = mesh;
      root.add(mesh);
    }
    parts.outside = far;
    parts.halos = lamps;
    root.add(far, lamps);
    root.traverse((o) => { if (o !== root) { o.matrixAutoUpdate = true; } });
    apply();
    onChange();
    return true;
  })().catch((err) => { console.warn('hangar: the hall did not load:', err); return false; });

  const now = { door: 0, lift: 0, gear: 1 };
  function apply() {
    state.door.value = now.door;
    state.gear.value = now.gear;
    state.exposure.value = 1.12 - 0.2 * now.door; // the eye gets used to the day
    if (parts.curtain) parts.curtain.position.y = parts.curtain.userData.y + DOOR_UP * now.door;
    if (parts.platform) parts.platform.position.y = parts.platform.userData.y - now.lift;
    if (parts.shaft) parts.shaft.visible = now.lift > 0;
    if (parts.outside) parts.outside.visible = now.door > 0;
    if (parts.gear) parts.gear.visible = now.gear > 0.001;
  }
  return {
    root, ready, parts, state, standIns,
    set(next) { Object.assign(now, next); apply(); },
    /** Frees the hall's textures and meshes on the GPU; three uploads them again when they are drawn next. */
    release() { for (const t of textures) t.dispose(); root.traverse((o) => o.geometry?.dispose()); },
    dispose() { gone = true; this.release(); for (const m of [...Object.values(worn), plain, far.material, lamps.material]) m.dispose(); },
  };
}
export const DOOR_BOX = { x0: DOOR.x0 - 0.6, x1: DOOR.x1 + 0.6, y0: 0, y1: DOOR.y1 + 0.9, z: DOOR.z + 0.4 }; // where a tap finds the roller door
