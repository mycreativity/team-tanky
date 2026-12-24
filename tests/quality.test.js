import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_LAYERS, parseQuality, formatQuality, createFpsMeter, createAutoDowngrade, lighterTextures, parseAutoStep, pinsTextures, AUTO_EXPIRY_MS, PIXEL_RATIO_CAP, PIXEL_RATIO_START,
  PRESETS, PRESET_NAMES, choosePreset, isPhone, isWeakGpu, isMidGpu, isPreset, zoomLimits, ZOOM_LIMITS,
} from '../src/render/quality.js';

test('quality defaults are the highest levels', () => {
  const q = parseQuality(null);
  for (const l of QUALITY_LAYERS) assert.equal(q[l.name], l.levels[l.levels.length - 1]);
});
test('quality from the address bar, garbage ignored', () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const q = parseQuality('shadows:low,effects:off,bogus:1,detail:ultra,,:');
    assert.equal(q.shadows, 'low'); assert.equal(q.effects, 'off');
    assert.equal(q.detail, 'high'); assert.equal(q.bogus, undefined);
  } finally { console.warn = warn; }
});
test('fps meter averages 60 frames and ignores a long stall', () => {
  const m = createFpsMeter();
  for (let i = 0; i < 60; i++) m.frame(16);
  m.frame(5000);
  assert.ok(Math.abs(m.ms - 16) < 1e-9); assert.ok(Math.abs(m.fps - 62.5) < 1e-9);
});
test('formatQuality keeps only the layers off their default, and parses back', () => {
  assert.equal(formatQuality(parseQuality(null)), '');
  const q = parseQuality('effects:off,resolution:medium,shadows:low');
  assert.equal(formatQuality(q), 'shadows:low,effects:off,resolution:medium');
  assert.deepEqual(parseQuality(formatQuality(q)), q);
});
test('resolution layer caps the pixel ratio at 1, 1.5 or 2', () => {
  assert.equal(parseQuality(null).resolution, 'high');
  assert.deepEqual(PIXEL_RATIO_CAP, { low: 1, medium: 1.5, high: 2 });
  assert.deepEqual(PIXEL_RATIO_START, { low: 1.5, medium: 1.5, high: 2 }); // #444
  assert.deepEqual(Object.keys(PIXEL_RATIO_START).sort(), Object.keys(PRESETS).sort());
  for (const l of QUALITY_LAYERS.find((x) => x.name === 'resolution').levels) assert.ok(PIXEL_RATIO_CAP[l] > 0);
});

test('three presets; high is exactly the layer defaults', () => {
  assert.deepEqual(PRESET_NAMES, ['low', 'medium', 'high']);
  assert.deepEqual(PRESETS.high, Object.fromEntries(QUALITY_LAYERS.map((l) => [l.name, l.default])));
  for (const name of PRESET_NAMES) {
    for (const l of QUALITY_LAYERS) assert.ok(l.levels.includes(PRESETS[name][l.name]), `${name}.${l.name}`);
    assert.equal(Object.keys(PRESETS[name]).length, QUALITY_LAYERS.length);
    assert.ok(Object.isFrozen(PRESETS[name]));
  }
});

test('a preset is the base of ?q, and ?q wins for its layer', () => {
  const q = parseQuality('shadows:high', PRESETS.low);
  assert.equal(q.shadows, 'high');
  for (const l of QUALITY_LAYERS) if (l.name !== 'shadows') assert.equal(q[l.name], PRESETS.low[l.name]);
  assert.deepEqual(parseQuality('', PRESETS.medium), { ...PRESETS.medium });
  assert.notEqual(parseQuality(null, PRESETS.medium), PRESETS.medium); // a copy, never the frozen preset
});

test('every layer button round-trips through ?q under every preset', () => {
  // The panel's layer buttons write formatQuality(...) into ?q and reload; parsing that over the
  // same preset must give back exactly the chosen level, also when it equals the global default
  // (the old formatQuality dropped those, so the button fell back to the preset and looked dead).
  for (const name of PRESET_NAMES) {
    const base = PRESETS[name];
    assert.equal(formatQuality({ ...base }, base), '', `${name}: the preset itself needs no ?q`);
    for (const l of QUALITY_LAYERS) {
      for (const level of l.levels) {
        const chosen = { ...base, [l.name]: level };
        const text = formatQuality(chosen, base);
        assert.deepEqual(parseQuality(text, base), chosen, `${name} ${l.name}:${level} via "${text}"`);
        assert.equal(text === '', level === base[l.name]);
      }
    }
  }
});

test('preset choice: URL, then stored, then by device', () => {
  assert.deepEqual(choosePreset({ url: 'low', stored: 'high', phone: false }), { name: 'low', source: 'url' });
  assert.deepEqual(choosePreset({ url: null, stored: 'low', phone: false }), { name: 'low', source: 'stored' });
  assert.deepEqual(choosePreset({ url: null, stored: null, phone: true }), { name: 'medium', source: 'auto' });
  assert.deepEqual(choosePreset({ url: null, stored: null, phone: false }), { name: 'high', source: 'auto' });
  assert.deepEqual(choosePreset({ url: 'auto', stored: 'low', phone: false }), { name: 'high', source: 'auto' });
  const warn = console.warn; console.warn = () => {};
  try {
    assert.deepEqual(choosePreset({ url: 'ultra', stored: 'medium', phone: false }), { name: 'medium', source: 'stored' });
    assert.deepEqual(choosePreset({ url: null, stored: 'garbage', phone: true }), { name: 'medium', source: 'auto' });
  } finally { console.warn = warn; }
});

test('weak GPUs by their WebGL renderer name (#89)', () => {
  for (const weak of ['ANGLE (Qualcomm, Adreno (TM) 640, OpenGL ES 3.2)', 'Adreno (TM) 530', 'Adreno (TM) 610', 'Adreno (TM) 619L',
    'Mali-G57 MC2', 'ANGLE (ARM, Mali-G52 MC2, OpenGL ES 3.2)', 'Mali-T880', 'Mali-G78 MP14', 'PowerVR Rogue GE8320']) {
    assert.equal(isWeakGpu(weak), true, weak);
  }
  for (const fine of ['Apple GPU', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)', 'Adreno (TM) 740',
    'ANGLE (Qualcomm, Adreno (TM) 750, OpenGL ES 3.2)', 'Mali-G710 MC10', 'Mali-G715-Immortalis MC11',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', '', null, undefined]) {
    assert.equal(isWeakGpu(fine), false, String(fine));
  }
});

test('the Adreno 642L plays medium, with the light ground (#497)', () => {
  for (const name of ['Adreno (TM) 642L', 'ANGLE (Qualcomm, Adreno (TM) 642L, OpenGL ES 3.2)']) assert.deepEqual([isMidGpu(name), isWeakGpu(name)], [true, false], name);
  for (const other of ['Adreno (TM) 640', 'Adreno (TM) 740', 'Apple GPU', null, undefined]) assert.equal(isMidGpu(other), false, String(other));
});

test('a weak GPU starts at low, on a phone or a tablet, unless the URL or a stored choice says otherwise', () => {
  assert.deepEqual(choosePreset({ url: null, stored: null, phone: true, weakGpu: true }), { name: 'low', source: 'auto' });
  assert.deepEqual(choosePreset({ url: null, stored: null, phone: false, weakGpu: true }), { name: 'low', source: 'auto' });
  assert.deepEqual(choosePreset({ url: 'high', stored: null, phone: false, weakGpu: true }), { name: 'high', source: 'url' });
  assert.deepEqual(choosePreset({ url: null, stored: 'medium', phone: true, weakGpu: true }), { name: 'medium', source: 'stored' });
});

test('low draws the light ground; medium and high the full one', () => {
  assert.equal(PRESETS.low.ground, 'light');
  assert.equal(PRESETS.medium.ground, 'full');
  assert.equal(PRESETS.high.ground, 'full');
});

test('inherited object keys are not presets, from the URL or from storage', () => {
  const warn = console.warn; console.warn = () => {};
  try {
    for (const bad of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
      assert.equal(isPreset(bad), false, bad);
      assert.deepEqual(choosePreset({ url: bad, stored: null, phone: false }), { name: 'high', source: 'auto' }, `url ${bad}`);
      assert.deepEqual(choosePreset({ url: bad, stored: 'low', phone: false }), { name: 'low', source: 'stored' }, `url ${bad} over stored`);
      assert.deepEqual(choosePreset({ url: null, stored: bad, phone: true }), { name: 'medium', source: 'auto' }, `stored ${bad}`);
    }
  } finally { console.warn = warn; }
  for (const name of PRESET_NAMES) assert.equal(isPreset(name), true);
});

test('a phone is a coarse pointer on a small screen', () => {
  assert.equal(isPhone({ coarsePointer: true, screenWidth: 393, screenHeight: 852 }), true); // iPhone 16
  assert.equal(isPhone({ coarsePointer: true, screenWidth: 869, screenHeight: 412 }), true); // OnePlus 7, landscape
  assert.equal(isPhone({ coarsePointer: true, screenWidth: 820, screenHeight: 1180 }), false); // iPad Air
  assert.equal(isPhone({ coarsePointer: false, screenWidth: 393, screenHeight: 852 }), false); // small desktop window
  assert.equal(isPhone({ coarsePointer: false, screenWidth: 1512, screenHeight: 982 }), false); // MacBook
});

test('geometry layer: the phone presets size the props to the screen, high keeps the full geometry', () => {
  assert.deepEqual(QUALITY_LAYERS.find((l) => l.name === 'geometry').levels, ['screen', 'full']);
  assert.equal(PRESETS.high.geometry, 'full');
  assert.equal(PRESETS.medium.geometry, 'screen');
  assert.equal(PRESETS.low.geometry, 'screen');
  // the other layers of the phone presets are their own (main's: tracks low on low), untouched by geometry
  assert.deepEqual({ ...PRESETS.medium, geometry: 'x' }, { ...PRESETS.high, detail: 'low', textures: 'medium', geometry: 'x', compression: 'astc', trees: 'impostors', farProps: 'screen', groundFar: 'baked', groundShadow: 'mask', shadowTaps: 'screen' });
  assert.deepEqual({ ...PRESETS.low, geometry: 'x' },
    { ...PRESETS.high, shadows: 'low', detail: 'off', textures: 'medium', resolution: 'medium', tracks: 'low', geometry: 'x', ground: 'light', compression: 'astc', trees: 'impostors', farProps: 'screen', groundFar: 'baked', groundShadow: 'mask', shadowTaps: 'screen' });
});

test('trees and farProps layers (#87, #210): the phone presets draw impostors and switch to far props by screen size; high as designed', () => {
  assert.deepEqual(QUALITY_LAYERS.find((l) => l.name === 'trees').levels, ['impostors', 'models']);
  assert.deepEqual(QUALITY_LAYERS.find((l) => l.name === 'farProps').levels, ['screen', 'fixed']);
  assert.equal(PRESETS.high.trees, 'models');
  assert.equal(PRESETS.high.farProps, 'fixed');
  for (const name of ['medium', 'low']) {
    assert.equal(PRESETS[name].trees, 'impostors');
    assert.equal(PRESETS[name].farProps, 'screen');
  }
  assert.equal(parseQuality('trees:impostors').trees, 'impostors'); // turned on over any preset
  assert.equal(formatQuality({ ...PRESETS.high, trees: 'impostors' }), 'trees:impostors');
  // the phone look before #210, for comparison
  assert.deepEqual(parseQuality('farProps:fixed,trees:models', PRESETS.medium), { ...PRESETS.medium, farProps: 'fixed', trees: 'models' });
});

test('zoom limits follow the device: a phone 30 to 350 m, anything else 40 m to the whole level', () => {
  assert.deepEqual(zoomLimits(true), { min: 30, max: 350 });
  assert.deepEqual(zoomLimits(false), { min: 40, max: Infinity });
  assert.equal(zoomLimits(true), ZOOM_LIMITS.phone);
  assert.ok(Object.isFrozen(ZOOM_LIMITS.phone) && Object.isFrozen(ZOOM_LIMITS.desktop));
});

test('zoom limits on a level with a field: 50 to 200 m on every device, or the level\'s own zoom (#229, #293)', () => {
  const field = { minX: 0, maxX: 200, minZ: 0, maxZ: 240 };
  for (const phone of [true, false]) {
    assert.deepEqual(zoomLimits(phone, { field }), { min: 50, max: 200 });
    assert.deepEqual(zoomLimits(phone, { field, zoom: { min: 50, max: 250 } }), { min: 50, max: 250 });
  }
});

test('lighterTextures steps down one notch and stops at low', () => {
  assert.equal(lighterTextures('high'), 'lite');
  assert.equal(lighterTextures('medium'), 'lite');
  assert.equal(lighterTextures('lite'), 'low');
  assert.equal(lighterTextures('low'), null);
});

test('auto downgrade: steps after a sustained slow window, not before', () => {
  const a = createAutoDowngrade();
  let t = 0, fired = 0;
  for (let i = 0; i < 28; i++) { t += 140; if (a.frame(140, t)) fired++; } // 3.9 s at 7 fps
  assert.equal(fired, 0);
  t += 140;
  assert.equal(a.frame(140, t), true); // 4.06 s
});

test('auto downgrade: a fast or borderline-fast window never steps', () => {
  const a = createAutoDowngrade();
  let t = 0;
  for (let i = 0; i < 600; i++) { t += 16; assert.equal(a.frame(16, t), false); } // 60 fps
  const b = createAutoDowngrade({ threshold: 24 });
  for (let i = 0; i < 400; i++) { t += 40; assert.equal(b.frame(40, t), false); } // 25 fps
});

test('auto downgrade: cooldown, then a fresh window steps again', () => {
  const a = createAutoDowngrade();
  let t = 0;
  const run = (ms, seconds) => { let fired = 0; for (let e = 0; e < seconds * 1000; e += ms) { t += ms; if (a.frame(ms, t)) fired++; } return fired; };
  assert.equal(run(100, 4.1), 1); // step at about 4 s
  assert.equal(run(100, 4), 0); // slow again, but 4 s after the step: cooldown
  assert.equal(run(100, 4), 0); // 8 s after
  assert.equal(run(100, 4), 1); // past 10 s
});

test('auto downgrade: pauses (idle gaps, hidden tab) are ignored, not counted as slow or as time', () => {
  const a = createAutoDowngrade();
  let t = 0;
  for (let i = 0; i < 200; i++) { t += 16; assert.equal(a.frame(16, t), false); } // 3.2 s fast
  for (let i = 0; i < 5; i++) { t += 30000; assert.equal(a.frame(30000, t), false); } // long gaps
  for (let i = 0; i < 40; i++) { t += 16; assert.equal(a.frame(16, t), false); } // fast again: the gaps did not make it slow
  assert.equal(a.frame(NaN, t), false);
});

test('auto downgrade: a hitch (three slow frames) in a fast window is left out; 600 ms gaps are pauses', () => {
  const a = createAutoDowngrade();
  let t = 0, fired = false;
  for (let i = 0; i < 300; i++) { t += 16; fired ||= a.frame(i % 100 === 0 ? 400 : 16, t); } // 3 hitches of 400 ms
  for (let i = 0; i < 80; i++) { t += 16; fired ||= a.frame(16, t); }
  assert.equal(fired, false);
  assert.equal(a.frame(600, t), false);
});

test('auto downgrade: reset restarts the window', () => {
  const a = createAutoDowngrade();
  let t = 0;
  for (let i = 0; i < 20; i++) { t += 140; a.frame(140, t); }
  a.reset();
  for (let i = 0; i < 20; i++) { t += 140; assert.equal(a.frame(140, t), false); } // 2.8 s since reset
});

test('remembered auto step: valid for a week, then forgotten; garbage and old plain values ignored', () => {
  const now = 1e12, raw = (level, at) => JSON.stringify({ level, at });
  assert.equal(parseAutoStep(raw('lite', now - 1000), now), 'lite');
  assert.equal(parseAutoStep(raw('low', now - AUTO_EXPIRY_MS + 1), now), 'low');
  assert.equal(parseAutoStep(raw('low', now - AUTO_EXPIRY_MS), now), null);
  assert.equal(parseAutoStep(raw('high', now), now), null);
  assert.equal(parseAutoStep('lite', now), null);
  assert.equal(parseAutoStep(null, now), null);
});

test('?q pinning textures is detected', () => {
  assert.equal(pinsTextures('textures:low'), true);
  assert.equal(pinsTextures('effects:off,textures:high'), true);
  assert.equal(pinsTextures('effects:off'), false);
  assert.equal(pinsTextures(null), false);
});

test('compression layer (#135): ASTC ground and atlas on medium and low, high keeps the JPG/PNG path', () => {
  const layer = QUALITY_LAYERS.find((l) => l.name === 'compression');
  assert.deepEqual(layer.levels, ['astc', 'off']); // lowest first; the default (the look as designed) last
  assert.equal(layer.default, 'off');
  assert.equal(PRESETS.high.compression, 'off');
  assert.equal(PRESETS.medium.compression, 'astc');
  assert.equal(PRESETS.low.compression, 'astc');
  assert.equal(parseQuality('compression:off', PRESETS.medium).compression, 'off');
});

test('groundFar layer (#213): the far bake on medium and low, high keeps the shader at every zoom', () => {
  assert.deepEqual(QUALITY_LAYERS.find((l) => l.name === 'groundFar'), { name: 'groundFar', levels: ['baked', 'shader'], default: 'shader' });
  assert.equal(PRESETS.high.groundFar, 'shader');
  assert.equal(PRESETS.medium.groundFar, 'baked');
  assert.equal(PRESETS.low.groundFar, 'baked');
  // the phone's ground before #213, for comparison
  assert.equal(parseQuality('groundFar:shader', PRESETS.medium).groundFar, 'shader');
  assert.equal(formatQuality({ ...PRESETS.low, groundFar: 'shader' }, PRESETS.low), 'groundFar:shader');
});

test('groundShadow (#214) and shadowTaps (#116): the cheaper shadows on medium and low since #497, high as designed', () => {
  assert.deepEqual(QUALITY_LAYERS.find((l) => l.name === 'groundShadow'), { name: 'groundShadow', levels: ['mask', 'taps'], default: 'taps' });
  assert.deepEqual([PRESETS.high.groundShadow, PRESETS.high.shadowTaps], ['taps', 'full']);
  for (const name of ['medium', 'low']) assert.deepEqual([PRESETS[name].groundShadow, PRESETS[name].shadowTaps], ['mask', 'screen'], name);
  // the phone's shadows before, for comparison
  const before = parseQuality('groundShadow:taps,shadowTaps:full', PRESETS.medium);
  assert.deepEqual([before.groundShadow, before.shadowTaps], ['taps', 'full']);
});

test('the light ground of an Adreno 642L: on medium only, and ?q= wins (#497)', async () => {
  const { pageQuality } = await import('../src/render/preset_choice.js');
  const was = { window: globalThis.window, screen: globalThis.screen, document: globalThis.document };
  Object.assign(globalThis, {
    window: { matchMedia: () => ({ matches: true }) }, screen: { width: 384, height: 854 },
    document: { createElement: () => ({ getContext: () => ({ RENDERER: 1, getExtension: () => null, getParameter: () => 'Adreno (TM) 642L' }) }) },
  });
  try {
    const of = (q) => { const { preset, quality } = pageQuality(new URLSearchParams(q)); return [preset.name, quality.ground]; };
    assert.deepEqual(of(''), ['medium', 'light']);
    assert.deepEqual(of('q=ground:full'), ['medium', 'full']);
    assert.deepEqual(of('preset=low'), ['low', 'light']);
    assert.deepEqual(of('preset=high'), ['high', 'full']);
  } finally { Object.assign(globalThis, was); }
});
