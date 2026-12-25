// The tank material (src/render/tank_view.js createTankMaterial): the side paint, and with a
// mask (tools/blender/kit/paint_mask.py, assets/models/units/<id>/<id>_lod1_mask.png) the camo tones,
// markings and wear; without one (the bases, the structures, kinds without a mask) as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { OPPONENT, OWN, SIDES, FITTINGS, BUILDING_PAINT, colourOf, setViewer } from '../src/ui/sides.js';
import { UNITS, maskName } from '../src/render/model_files.js';
import { KINDS } from '../src/sim/kinds.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { createTankMaterial, setCamoTones, setSideLogo, setSideLooks, sideLooks, tankMaskNames, loadTankMasks, loadTankDigits, loadTankEmblems, plateNumber, FLAG_LOGO } = await import('../src/render/tank_view.js');
const { contrastOf, lidTone, linearOf } = await import('../src/render/camo_tones.js');
const { createLookUniforms, unitMaterial } = await import('../src/journey/stage/materials.js');
const { CAMOS } = await import('../src/journey/data/looks.js');
const { EMBLEMS, EMBLEM_GRID, EMBLEM_CELL, EMBLEM_MARGIN, DEFAULT_LOGOS, STICKER_GRID, STICKER_INK, KEYLINE_DARK } = await import('../src/ui/logos.js');

const shared = {};
const close = (c, hex) => {
  const want = new THREE.Color(hex);
  assert.ok(Math.abs(c.r - want.r) + Math.abs(c.g - want.g) + Math.abs(c.b - want.b) < 1e-6, `${c.getHexString()} vs ${hex}`);
};

test('without a mask: uHasMask 0; no kind (a building, base_view.js and structure_view.js) is the neutral building paint for both sides', () => {
  for (const side of [0, 1]) {
    const own = createTankMaterial(shared, side).userData.own;
    assert.equal(own.uHasMask.value, 0);
    assert.equal(own.uMask.value, null);
    close(own.uPaint.value, BUILDING_PAINT);
    close(own.uFit.value, FITTINGS);
    close(own.uFlag.value, colourOf(side).hex); // the flag and the pennant: the player's colour
  }
  assert.equal(createTankMaterial(shared).userData.own.uHasMask.value, 0);
});

test('paint per kind: the camo kinds their side scheme (shared uniforms), the accent per side', () => {
  const tex = new THREE.Texture();
  for (const side of [0, 1]) {
    for (const kind of ['heavy', 'light', 'artillery']) {
      const own = createTankMaterial(shared, side, tex, null, { kind }).userData.own;
      assert.equal(own.uHasMask.value, 1);
      assert.equal(own.uMask.value, tex);
      close(own.uPaint.value, SIDES[side].camo[0]);
      close(own.uCamo1.value, SIDES[side].camo[1]);
      close(own.uCamo2.value, SIDES[side].camo[2]);
      close(own.uFlag.value, colourOf(side).hex);
      close(own.uFit.value, FITTINGS);
    }
  }
  // one Bison of each side: the same uniform objects as another camo unit of its side, not of the other side
  const a = createTankMaterial(shared, 0, tex, null, { kind: 'heavy' }).userData.own, b = createTankMaterial(shared, 0, tex, null, { kind: 'light' }).userData.own;
  const c = createTankMaterial(shared, 1, tex, null, { kind: 'heavy' }).userData.own;
  assert.equal(a.uPaint, b.uPaint);
  assert.notEqual(a.uPaint, c.uPaint);
});

test("the Viper's launcher box (#326) takes its side's camo as one colour that stands out from it, for every camo; other kinds have none", () => {
  const tex = new THREE.Texture(), own = createTankMaterial(shared, 0, tex, null, { kind: 'atgm' }).userData.own;
  close(own.uLid.value, lidTone(SIDES[0].camo));
  assert.equal(createTankMaterial(shared, 0, tex, null, { kind: 'lynx' }).userData.own.uLid.value.g, 0);
  try {
    for (const { id, tones } of CAMOS) {
      setCamoTones([tones, tones]);
      close(own.uLid.value, lidTone(tones));
      assert.ok(contrastOf(tones, linearOf(lidTone(tones))) > 0.1, `${id}: the box ${lidTone(tones)} against ${tones}`);
    }
  } finally {
    setCamoTones(null);
  }
});

test("the Viper's box in the hangar follows the hangar's look, not the battle's side; other kinds have none", () => {
  const look = createLookUniforms(), glow = { value: new THREE.Vector3() }, make = (kind) => unitMaterial({ kind, mask: new THREE.Texture(), digits: null, look, light: {}, fade: { value: 1 }, glow }).userData.own;
  assert.equal(make('atgm').uLid, look.uLid);
  assert.equal(make('lynx').uLid.value.g, 0);
});

test("setCamoTones: the level's schemes reach the camo materials already made and those made later; null restores SIDES camo; other kinds untouched", () => {
  const tex = new THREE.Texture();
  const before = [0, 1].map((side) => createTankMaterial(shared, side, tex, null, { kind: 'heavy' }).userData.own);
  const house = createTankMaterial(shared, 0, tex).userData.own, plain = house.uPaint.value.clone(); // a building: no camo
  const tones = [['#4a5a30', '#5a4a30', '#202818'], ['#505530', '#a09060', '#383d22']];
  try {
    setCamoTones(tones);
    const after = [0, 1].map((side) => createTankMaterial(shared, side, tex, null, { kind: 'artillery' }).userData.own);
    for (const side of [0, 1]) for (const own of [before[side], after[side]]) {
      close(own.uPaint.value, tones[side][0]);
      close(own.uCamo1.value, tones[side][1]);
      close(own.uCamo2.value, tones[side][2]);
    }
    assert.deepEqual(house.uPaint.value, plain);
  } finally {
    setCamoTones(null);
  }
  for (const side of [0, 1]) {
    close(before[side].uPaint.value, SIDES[side].camo[0]);
    close(before[side].uCamo1.value, SIDES[side].camo[1]);
    close(before[side].uCamo2.value, SIDES[side].camo[2]);
  }
});

test('the shader reads the mask before mud, soot, char and memory', () => {
  const m = createTankMaterial(shared, 0, new THREE.Texture());
  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n#include <defaultnormal_vertex>\n',
    fragmentShader: '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n',
  };
  m.onBeforeCompile(shader);
  assert.ok(shader.uniforms.uMask && shader.uniforms.uHasMask && shader.uniforms.uCamo1 && shader.uniforms.uCamo2);
  assert.match(shader.vertexShader, /vTankUv\s*=\s*uv/);
  const f = shader.fragmentShader;
  const at = (s) => { const i = f.indexOf(s); assert.ok(i >= 0, `${s} in the fragment shader`); return i; };
  const mask = at('texture2D(uMask');
  for (const later of ['0.5 * vTankMud', 'texelFetch(uSootMap', 'tankChar > 0.0', 'tankMemory > 0.0']) assert.ok(mask < at(later), `the mask before ${later}`);
});

const fragmentOf = (m) => {
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>\n#include <defaultnormal_vertex>\n',
    fragmentShader: '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n' };
  m.onBeforeCompile(shader);
  return shader.fragmentShader;
};

test('#450: under a look a unit\'s own plates (numbers and logos) are silent; a building\'s flag keeps its sticker, smaller; no look: as before', () => {
  const unit = createTankMaterial(shared, 0, new THREE.Texture(), null, { kind: 'heavy' }), f = fragmentOf(unit);
  assert.match(f, /bool tankLook = uSticker >= 0\.0;/);
  assert.match(f, /if \(tankLook && uPlateLogo <= 0\.0 && vTankPlate\.x > -0\.5\) discard;/, 'every plate of a unit, only with a look');
  for (const kind of Object.keys(KINDS)) assert.equal(createTankMaterial(shared, 0, null, null, { kind }).userData.own.uPlateLogo.value, 0, kind);
  assert.equal(createTankMaterial(shared, 0).userData.own.uPlateLogo.value, FLAG_LOGO, 'a building: its flag');
  assert.equal(createTankMaterial(shared, 0, null, null, { kind: 'airstrike' }).userData.own.uPlateLogo.value, FLAG_LOGO, 'the Vulture (#437): its wings and its cart');
  assert.ok(FLAG_LOGO > 0.8 && FLAG_LOGO < 0.9, 'about 15 % smaller');
  assert.match(f, /float plateSpan = tankLook \? max\(uPlateLogo, 0\.01\) : 1\.0;/, 'without a look the emblem fills its plate');
  assert.match(f, /vec2 local = \(vTankPlate - vec2\(4\.5, 0\.5\)\) \/ plateSpan \+ 0\.5;/, 'about the middle of the plate');
  const digits = f.indexOf('if (tankNumber >= 0.0 && vTankPlate.x >= 0.0 && vTankPlate.x < 3.0) {');
  assert.ok(digits > 0 && f.indexOf('textureGrad(uDigits', digits) > digits, 'the numbers of a side without a look');
});

test('#316, #450: a look\'s sticker on the unit, only with a look and a box (a side without a look, a building: no projection)', () => {
  const m = createTankMaterial(shared, 0, new THREE.Texture(), null, { kind: 'heavy' }), f = fragmentOf(m);
  assert.match(f, /bool tankBoxed = tankLook && uBoxC\[0\]\.w > 0\.0;/);
  assert.match(f, /boxOn\[i\] = uBoxC\[i\]\.w > 0\.0 && vTankPaint\.x > 0\.5/, 'a box is on only with a size, on the paint');
  assert.ok(f.indexOf('emblemAt(uSticker, boxUv[i]') > f.indexOf('if (tankBoxed) for ('), 'read only where a box is on');
  const own = m.userData.own;
  assert.equal(own.uSticker.value, -1, 'a side without a look: uSticker -1, every box off');
  assert.equal(own.uBoxC.value.length, 2, 'the sides and the top');
  assert.equal(own.uBoxN.value[0].w, 1, 'the Bison\'s side box on its turret');
  for (const o of [createTankMaterial(shared, 0, null).userData.own, createTankMaterial(shared, 0, null, null, { kind: 'dragonfly' }).userData.own])
    assert.ok(o.uBoxC.value.every((c) => c.w === 0), 'no kind in STICKERS_AT: no box');
});

test('tankMaskNames: every kind, and exactly the mask files there are', () => {
  const names = tankMaskNames();
  for (const k of ['light', 'heavy', 'buggy', 'mortar', 'lynx', 'artillery', 'howitzer', 'breaker', 'airdefence', 'atgm', 'uav', 'laser', 'bomber', 'radar', 'raider', 'picket', 'superheavy']) assert.ok(names.includes(maskName(UNITS, k, 1)), maskName(UNITS, k, 1));
  // the hub models' masks (#196: <id>_lod0_mask.png, for the screens before a match) are not the match's
  const dir = new URL('../assets/models/units/', import.meta.url);
  const files = fs.readdirSync(dir).filter((id) => !['_shared', 'salvage', 'airstrike'].includes(id)).flatMap( // the Mule's model stays on disk, unused since #294; the Vulture (#437) is no tank and brings its own mask
    (id) => fs.readdirSync(new URL(`${id}/`, dir)).filter((f) => f.endsWith('_lod1_mask.png')).map((f) => `units/${id}/${f.slice(0, -4)}`));
  assert.deepEqual([...names].sort(), files.sort());
});

test('loadTankMasks: a mask that cannot be loaded is null, the others load', async () => {
  const tex = new THREE.Texture();
  const masks = await loadTankMasks([maskName(UNITS, 'heavy', 1), maskName(UNITS, 'none', 1)], async (url) => {
    if (url.includes('none')) throw new Error('404');
    return tex;
  });
  assert.equal(masks.get(maskName(UNITS, 'heavy', 1)), tex);
  assert.equal(masks.get(maskName(UNITS, 'none', 1)), null);
  assert.equal(tex.flipY, false);
  assert.equal(tex.premultiplyAlpha, false);
  assert.equal(tex.colorSpace, THREE.NoColorSpace);
  assert.equal(tex.generateMipmaps, true);
});

// Tactical numbers (Task 9, issue #111): the serial on the number plates (TEXCOORD_1, three's uv1, u 0..2), two digits in
// the off-white stencil, from the digit atlas (assets/models/units/_shared/digits_lod1.png); the side's logo on the logo plates
// (u 4..5), a decal from the emblem atlas (assets/models/units/_shared/emblems.png) in the logo colour with a keyline.

test("plateNumber: the serial as the plates' two-digit number 10..99 (an older serial wraps into it); none for no serial", () => {
  assert.equal(plateNumber({ serial: 10 }), 10);
  assert.equal(plateNumber({ serial: 42 }), 42);
  assert.equal(plateNumber({ serial: 99 }), 99);
  assert.equal(plateNumber({ serial: 100 }), 10, 'wraps to 10, never 00..09 or three digits');
  assert.equal(plateNumber({ serial: 7 }), 97, 'an older serial below 10 wraps too');
  assert.equal(plateNumber({ serial: 0 }), -1);
  assert.equal(plateNumber({}), -1, 'an older tuple or a test tank without one');
});

test('the material: uNumber -1 and the atlases null by default; given, bound, with the side\'s logo', () => {
  const own = createTankMaterial(shared, 0, new THREE.Texture()).userData.own;
  assert.equal(own.uNumber.value, -1);
  assert.equal(own.uDigits.value, null);
  assert.equal(own.uEmblems.value, null);
  assert.equal(own.uLogoOn.value, 0, 'no atlas, no logo');
  const digits = new THREE.Texture(), emblems = new THREE.Texture();
  for (const side of [0, 1]) {
    const own2 = createTankMaterial(shared, side, new THREE.Texture(), digits, { kind: 'heavy', emblems }).userData.own;
    assert.equal(own2.uDigits.value, digits);
    assert.equal(own2.uEmblems.value, emblems);
    assert.equal(own2.uLogoOn.value, 1);
    assert.equal(own2.uEmblem.value, EMBLEMS.indexOf(DEFAULT_LOGOS[side].emblem), 'the side\'s default emblem');
    assert.equal(own2.uLogo.value.getHexString(), new THREE.Color(colourOf(side).hex).getHexString());
    assert.equal(own2.uFlag.value.getHexString(), new THREE.Color(colourOf(side).hex).getHexString(), 'the pennant in the logo colour');
    assert.deepEqual(own2.uEmblemGrid.value.toArray(), EMBLEM_GRID);
    assert.equal(own2.uNumber.value, -1, 'buildTank sets the number');
  }
});

test('setSideLogo: one side\'s emblem on every material of that side at once, the colour stays its player\'s (#481); an unknown id falls back', () => {
  const a = createTankMaterial(shared, 1, new THREE.Texture(), null, { kind: 'light', emblems: new THREE.Texture() }).userData.own;
  const b = createTankMaterial(shared, 1, null).userData.own; // a building of side 1: its flag
  const other = createTankMaterial(shared, 0, null).userData.own;
  setSideLogo(1, { emblem: 'kraken', colour: 'violet' });
  try {
    for (const own of [a, b]) {
      assert.equal(own.uEmblem.value, EMBLEMS.indexOf('kraken'));
      close(own.uLogo.value, OPPONENT.hex);
      close(own.uFlag.value, OPPONENT.hex);
    }
    assert.equal(other.uEmblem.value, EMBLEMS.indexOf(DEFAULT_LOGOS[0].emblem), 'the other side keeps its own');
    setViewer(1);
    assert.equal(a.uEmblem.value, EMBLEMS.indexOf('kraken'), 'only the colour follows the viewer');
    setSideLogo(1, { emblem: 'no-such' });
    assert.equal(a.uEmblem.value, EMBLEMS.indexOf(DEFAULT_LOGOS[1].emblem));
  } finally {
    setViewer(null);
    setSideLogo(1, DEFAULT_LOGOS[1]);
  }
});

test('the viewer (#481): flags, stripes and emblems of the own army blue and the opponent\'s white, on the materials already made; emblem and camo stay the side\'s', () => {
  const mask = new THREE.Texture(), emblems = new THREE.Texture(), stickers = new THREE.Texture();
  const made = [0, 1].map((side) => [createTankMaterial(shared, side, mask, null, { kind: 'heavy', emblems }).userData.own, createTankMaterial(shared, side, mask).userData.own]);
  const check = (viewer, look = [false, false]) => {
    for (const side of [0, 1]) for (const own of made[side]) {
      const c = side === (viewer ?? 0) ? OWN : OPPONENT, what = `side ${side} seen by ${viewer}`;
      close(own.uFlag.value, c.hex);
      close(own.uLogo.value, look[side] ? STICKER_INK : c.hex);
      close(own.uKeyline.value, look[side] ? KEYLINE_DARK : c.keyline);
      assert.equal(own.uEmblem.value, look[side] ? 39 : SIDES[side].emblem, what);
    }
    for (const side of [0, 1]) if (!look[side]) close(made[side][0].uPaint.value, SIDES[side].camo[0]);
  };
  const look = { tones: ['#b09a6e', '#8d7148', '#5f4c36'], colour: 9, mono: 39 };
  try {
    check(null);
    for (const v of [1, 0, 1, null]) { setViewer(v); check(v); } // the seat comes late, a rematch the other way round, back, a spectator
    setSideLooks([null, look], stickers); // a journey battle: the sticker keeps its own ink, the flag is the player's
    for (const v of [1, 0, null, 1]) { setViewer(v); check(v, [false, true]); }
    setSideLooks(null); // and without it the emblem is in the colour of now
    check(1);
  } finally { setSideLooks(null); setViewer(null); }
});

test("the shader: the plates' coordinate only where the geometry has uv1, two digits in the stencil over the paint, the logo as a decal, under mud and char", () => {
  const m = createTankMaterial(shared, 0, new THREE.Texture(), new THREE.Texture());
  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n#include <defaultnormal_vertex>\n',
    fragmentShader: '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n',
  };
  m.onBeforeCompile(shader);
  assert.ok(shader.uniforms.uDigits && shader.uniforms.uNumber && shader.uniforms.uEmblems && shader.uniforms.uEmblem && shader.uniforms.uStencil && shader.uniforms.uLogo && shader.uniforms.uKeyline);
  assert.match(shader.vertexShader, /#ifdef USE_UV1\s+vTankPlate\s*=\s*uv1;\s+#else\s+vTankPlate\s*=\s*vec2\(-1\.0\);\s+#endif/);
  assert.doesNotMatch(shader.vertexShader, /attribute vec2 uv1/, 'three declares uv1 itself (USE_UV1)');
  const f = shader.fragmentShader;
  const at = (s) => { const i = f.indexOf(s); assert.ok(i >= 0, `${s} in the fragment shader`); return i; };
  const digits = at('textureGrad(uDigits'), emblem = at('emblemAt(tankLook');
  assert.ok(at('tankNumber >= 0.0') < digits && at('vTankPlate.x >= 0.0 && vTankPlate.x < 3.0') < digits, 'numbers on u 0..3');
  assert.match(f, /slot < 0\.5 \? 10\.0 : 1\.0/, 'two digits: tens and ones');
  assert.ok(at('if (vTankPlate.x >= 4.0)') < emblem, 'the logo on u >= 4');
  assert.ok(at('if (tankLogoOn < 0.5) discard;') < emblem, 'no logo (a wreck, no atlas): the plate is not drawn');
  // a far logo never takes a neighbouring cell's ink: the sample stays inside the cell's empty margin and the
  // footprint at 2 texels (mip level 1 at most)
  assert.ok(at(`float inset = ${(EMBLEM_MARGIN / EMBLEM_CELL).toFixed(6)};`) < at('textureGrad(uEmblems'), 'the sample inside the margin');
  // #174: the plate spans the cell inside its margin (the keyline's edge on the plate's edge, the logo as large as the
  // plate allows), so the sample's centre is never nearer the cell's edge than the margin
  assert.match(f, /clamp\(local, 0\.0, 1\.0\)/);
  assert.match(f, /\(cell \+ inset \+ local \* \(1\.0 - 2\.0 \* inset\)\) \/ uEmblemGrid/);
  assert.match(f, /min\(1\.0, 2\.0 \/ max\(max\(length\(emblemDx\), length\(emblemDy\)\) \* 64\.0, 1e-6\)\)/, 'the footprint held to 2 texels');
  assert.ok(at('emblemSqueeze') < at('if (uHasMask > 0.5)'), 'the derivatives outside the branches');
  assert.ok(emblem < at('if (logo.g < 0.5) discard;'), 'a decal: nothing round the keyline');
  assert.match(f, /uEmblemGrid\.y - 1\.0 - floor\(which \/ uEmblemGrid\.x\)/, 'cells row by row from the image\'s top (flipped on upload)');
  assert.match(f, /emblemAt\(tankLook \? uSticker : uEmblem,/, 'a look: its sticker in full colour, else the one-colour mark (#275)');
  assert.ok(at('dFdx(vTankPlate)') < at('if (uHasMask > 0.5)'), 'derivatives outside the branches');
  assert.ok(at('texture2D(uMask') < digits, 'after the mask');
  assert.match(f, /mix\(tankPaint, uStencil, 0\.92 \* ink\)/);
  assert.match(f, /tankPaint = mix\(uKeyline, uLogo, smoothstep\(0\.35, 0\.65, logo\.r\)\)/, 'the logo colour by R over the keyline');
  assert.match(f, /vTankPaint\.z \* \(tankFlag - 1\.0\)/, 'the flag part (the pennant) in the logo colour');
  assert.doesNotMatch(f, /mask\.a\b/, 'the plates come from TEXCOORD_1 alone: the mask is opaque, its alpha means nothing');
  for (const later of ['0.5 * vTankMud', 'texelFetch(uSootMap', 'tankChar > 0.0', 'tankMemory > 0.0']) {
    assert.ok(digits < at(later), `the digits before ${later}`);
    assert.ok(emblem < at(later), `the logo before ${later}`);
  }
});

test('the shader: G below the markings goes to a near black (the hazard stripes), every marking above it is untouched', () => {
  const m = createTankMaterial(shared, 0, new THREE.Texture());
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>\n#include <defaultnormal_vertex>\n', fragmentShader: '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n' };
  m.onBeforeCompile(shader);
  const k = shader.fragmentShader.match(/float hazard = mix\(([\d.]+), 1\.0, smoothstep\(([\d.]+), ([\d.]+), mask\.g\)\)/);
  assert.ok(k, 'the hazard term');
  const [black, lo, hi] = k.slice(1).map(Number);
  assert.ok(black <= 0.1, 'near black');
  assert.ok(hi * 255 <= 52, 'the darkest marking (paint_mask.py SLAT_G 52) is not touched');
  assert.ok(lo > 0);
});

test("loadTankDigits: the atlas, upright (flipped on upload: the plate's v runs up), linear, mipmapped; null when it cannot be loaded", async () => {
  const tex = new THREE.Texture();
  let url = null;
  assert.equal(await loadTankDigits(async (u) => { url = u; return tex; }), tex);
  assert.equal(url, './assets/models/units/_shared/digits_lod1.png');
  assert.equal(tex.flipY, true);
  assert.equal(tex.colorSpace, THREE.NoColorSpace);
  assert.equal(tex.generateMipmaps, true);
  assert.equal(tex.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(await loadTankDigits(async () => { throw new Error('404'); }), null);
});

test('loadTankEmblems: the emblem atlas, upright, linear, mipmapped; null when it cannot be loaded', async () => {
  const tex = new THREE.Texture();
  let url = null;
  assert.equal(await loadTankEmblems(async (u) => { url = u; return tex; }), tex);
  assert.equal(url, './assets/models/units/_shared/emblems.png');
  assert.equal(tex.flipY, true);
  assert.equal(tex.colorSpace, THREE.NoColorSpace);
  assert.equal(tex.generateMipmaps, true);
  assert.equal(await loadTankEmblems(async () => { throw new Error('404'); }), null);
});

test('a palm hides what stands behind its crown, not behind its bare trunk; the crown turns with the palm (#217)', async () => {
  const { createOccluders } = await import('../src/render/tank_view.js');
  const at = (props, x, z) => createOccluders({ props }, () => []).between(x, 1.5, z, x, 1.5 + 60, z + 50); // the camera to the south, 50 degrees up
  // palm_a's crown hangs 2.7 m to the model's +x, about 7.4 m up: the line from a unit reaches that height 5 m nearer the camera
  const palm = { kind: 'palm_a', x: 0, z: 0, y: 0, rot: 0, scale: 1 };
  assert.equal(at([palm], 2.7, -5), 1, 'behind the crown');
  assert.equal(at([palm], -1.5, -5), 0, 'beside the crown, behind the foot');
  assert.equal(at([palm], 0, -1.5), 0, 'right behind the bare trunk');
  assert.equal(at([{ ...palm, rot: Math.PI }], -2.7, -5), 1, 'turned: the crown is on the other side');
  assert.equal(at([{ ...palm, rot: Math.PI }], 2.7, -5), 0);
  // palm_b: upright, the crown from 5.6 m up, the trunk below it bare (a pine's circle starts at 2.5 m)
  const tall = { kind: 'palm_b', x: 0, z: 0, y: 0, rot: 0, scale: 1 };
  assert.equal(at([tall], 0, -5), 1, 'behind the crown');
  assert.equal(at([tall], 2.5, -6), 1, 'behind the edge of the crown');
  assert.equal(at([tall], 0, -0.5), 0, 'at the bare trunk');
  assert.equal(at([{ ...tall, kind: 'pine_tall_a' }], 0, -0.5), 1, 'a pine there hides it');
  assert.equal(at([tall], 4, -5), 0, 'beside the crown');
  // palm_c: one crown on each side, the left one up to 7 m, the right one up to 5.2 m
  const twin = { kind: 'palm_c', x: 0, z: 0, y: 0, rot: 0, scale: 1 };
  assert.equal(at([twin], -1.35, -3), 1);
  assert.equal(at([twin], -1.35, -6), 1, 'behind the top of the left crown');
  assert.equal(at([twin], 1.75, -1.5), 1);
  assert.equal(at([twin], 1.75, -4.1), 1, 'behind the top of the right crown');
  assert.equal(at([twin], 1.75, -6), 0, 'the line passes over the right crown');
  assert.equal(at([twin], 4.2, -2), 0, 'beside it');
  // a pine keeps the one circle over its foot
  assert.equal(at([{ ...palm, kind: 'pine_tall_a' }], 0, -4), 1);
});

test('#238: with no lod3 declared the views ask for exactly the files they asked for before (no extra request); a declared one adds its lod3 only', async () => {
  const { tankModelNames, KINDS } = await import('../src/render/tank_view.js');
  const { baseModelNames } = await import('../src/render/base_view.js');
  const { LOD3 } = await import('../src/render/model_files.js');
  const before = KINDS.flatMap((k) => [`units/${k}/${k}_lod1`, `units/${k}/${k}_lod2`]);
  assert.deepEqual(tankModelNames({ units: [], buildings: [] }), before);
  assert.deepEqual(tankModelNames().filter((n) => !n.endsWith('_lod3')), before, 'by default: the declared lod3 files come on top (src/render/model_files.js)');
  const withOne = tankModelNames({ units: ['heavy'], buildings: [] });
  assert.deepEqual(withOne.filter((n) => !before.includes(n)), ['units/heavy/heavy_lod3']);
  assert.deepEqual(baseModelNames(), [...[1, 2, 3].map((l) => `buildings/base_hq/base_hq_lod${l}`), 'buildings/base_hq/base_hq_ruin_lod1', 'buildings/base_hq/base_hq_ruin_lod3'], 'the HQ has an lod3 since #241, a ruin since #255');
});

test('setSideLooks (#275): a side\'s look on every unit and building of that side at once, uniforms only; null puts everything back', () => {
  const emblems = new THREE.Texture(), stickers = new THREE.Texture(), mask = new THREE.Texture();
  const tank = createTankMaterial(shared, 1, mask, null, { kind: 'heavy', emblems }).userData.own;
  const hare = createTankMaterial(shared, 1, mask, null, { kind: 'buggy', emblems }).userData.own;
  const house = createTankMaterial(shared, 1, mask).userData.own; // a building of side 1
  const other = createTankMaterial(shared, 0, mask, null, { kind: 'heavy', emblems }).userData.own;
  const tones = ['#b09a6e', '#8d7148', '#5f4c36'];
  assert.equal(tank.uSticker.value, -1, 'no look: the emblem as before');
  const base = tank.uEmblems.value; // the first emblem atlas any material was given (one for the whole page)
  assert.ok(base?.isTexture);
  assert.equal(tank.uLookOn.value, 0);
  assert.equal(hare.uCamoPattern.value, 0, 'the Hare too, since #376');
  assert.equal(tank.uCamoPattern.value, 0, 'the Bison wears the look by its mask');
  assert.equal(house.uCamoPattern.value, 1, 'a building: the pattern');
  try {
    setSideLooks([null, { tones, colour: 9, mono: 39 }], stickers);
    for (const own of [tank, hare, house]) {
      assert.equal(own.uLookOn.value, 1);
      assert.equal(own.uSticker.value, 9);
      assert.equal(own.uEmblem.value, 39);
      assert.equal(own.uEmblems.value, stickers);
      assert.deepEqual(own.uEmblemGrid.value.toArray(), STICKER_GRID);
      close(own.uLogo.value, STICKER_INK);
      close(own.uKeyline.value, KEYLINE_DARK);
    }
    close(tank.uPaint.value, tones[0]); // no level: the tones as they are
    close(tank.uCamo1.value, tones[1]);
    close(hare.uPaint.value, tones[0]);
    close(house.uLook2.value, tones[2]);
    close(house.uPaint.value, BUILDING_PAINT); // its own paint stays for the zones the pattern leaves
    assert.equal(other.uLookOn.value, 0, 'the other side keeps its own');
    assert.equal(other.uSticker.value, -1);
    close(other.uPaint.value, SIDES[0].camo[0]);
    assert.deepEqual(sideLooks(), { on: [false, true], sticker: [-1, 9] });
    setSideLooks([null, { tones, colour: 9, mono: 39 }], null); // the atlas not there yet: the camo, and the emblem meanwhile
    assert.equal(tank.uSticker.value, -1);
    assert.equal(tank.uEmblems.value, base);
    close(tank.uPaint.value, tones[0]);
  } finally {
    setSideLooks(null);
  }
  assert.equal(tank.uLookOn.value, 0);
  assert.equal(tank.uSticker.value, -1);
  assert.equal(tank.uEmblems.value, base);
  assert.deepEqual(tank.uEmblemGrid.value.toArray(), EMBLEM_GRID);
  assert.equal(tank.uEmblem.value, EMBLEMS.indexOf(DEFAULT_LOGOS[1].emblem));
  close(tank.uPaint.value, SIDES[1].camo[0]);
});

test('the Kestrel (#263): its pieces hang under hull and banks, the banks turn outward, drone_N hides when N > aboard, a half-open rack', async () => {
  const { uavParts, buildUav, poseUav, uavGeometries } = await import('../src/render/uav_view.js');
  const { OPEN } = await import('../src/render/uav_pose.js');
  const at = { hull: [0, 0, 0], bank_l: [-1.275, 1.52, -0.58], bank_r: [-1.275, 1.52, 0.58], drone_1: [-0.26, 2.55, -0.79], drone_3: [-2.29, 2.55, -0.79], drone_2: [-0.26, 2.55, 0.79], drone_4: [-2.29, 2.55, 0.79] };
  const model = { parts: Object.entries(at).map(([name, p]) => ({ name, geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4().makeTranslation(...p) })) };
  assert.equal(uavParts({ parts: model.parts.filter((p) => p.name !== 'drone_4') }), null, 'a missing node: not a Kestrel model');
  const a = uavParts(model), hull = new THREE.Object3D(), nodes = [];
  assert.equal(uavGeometries(a).length, 6);
  const rig = buildUav(a, hull, nodes, new THREE.MeshBasicMaterial());
  assert.equal(nodes.length, 6);
  assert.equal(rig.drone_1.parent, rig.bank_l); assert.equal(rig.drone_4.parent, rig.bank_r); assert.equal(rig.bank_l.parent, hull);
  hull.updateMatrixWorld(true);
  const world = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).toArray().map((v) => +v.toFixed(6));
  assert.deepEqual(world(rig.drone_3), at.drone_3, 'closed: every piece where the model has it');
  const t = { uavs: [rig] };
  assert.equal(poseUav(t, 0.5, 4), true, 'moving: a frame is wanted');
  assert.equal(poseUav(t, 1, 2), false);
  hull.updateMatrixWorld(true);
  assert.ok(Math.abs(rig.bank_r.rotation.x - OPEN) < 1e-9 && Math.abs(rig.bank_l.rotation.x + OPEN) < 1e-9);
  assert.ok(world(rig.drone_1)[2] < at.drone_1[2] && world(rig.drone_2)[2] > at.drone_2[2], 'open: both banks swing outward, their drones with them');
  assert.deepEqual(['drone_1', 'drone_2', 'drone_3', 'drone_4'].map((n) => rig[n].scale.x === 1), [true, true, false, false]);
  poseUav(t, 0.5, 2);
  assert.ok(rig.bank_r.rotation.x > 0 && rig.bank_r.rotation.x < OPEN);
});
