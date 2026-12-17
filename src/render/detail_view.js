// The rule-filled small detail (fill_detail in tools/blender/level_lib.py: props with
// "detail": true): grass tufts, pebbles and loose stones, drawn near the camera only.
//
// The detail props are gathered in 32 m cells (props_layout.js). Every frame update(camera)
// works out the cells the view reaches (the four screen corners on the lowest and highest
// ground, plus a margin, and never beyond the fade distance from the camera); only when that
// set changes are the instances of those cells copied into one InstancedMesh per kind and
// model part. Instances shrink to nothing over the last 15 % of the fade distance, so nothing
// pops at the edge of the range when zooming out. Same light as the props (props_view.js):
// live sun, baked hill shade, haze. They receive shadows and cast none (their set changes
// with the camera, the cached shadow map does not).
//
// Grass tufts (C2) are lit exactly like the ground beneath them: the models carry straight-up
// normals and an albedo just above the ground grass's, and their material drops the grass
// family's wrap, albedo boost and sky dulling (TUFT_FAMILY), so the terrain's own formula
// remains (sun * N.L * baked sun visibility + cool/warm sky * baked sky visibility). They also
// shrink away gently between TUFT_FADE metres from the camera, so at the default 130 m view
// they sink into the painted ground instead of reading as spikes.
//
// Pebbles and loose stones (C3, K4) get the same ground light (STONE_FAMILY: no wrap, full sky,
// a small albedo lift for their facets) and are set into the ground (grounding.js: sunk 20-40 %
// of their height into the drawn surface, tilted with the slope, a darker foot band, a wet line
// in mud and standing water) with a soft contact blob under each (props_view.js createBlobs).
// Pebbles shrink away between PEBBLE_FADE metres (subtle texture at 130 m, gone beyond about
// 200 m), loose stones between STONE_FADE (still there around rock piles at 130 m). In standing
// water only a few stones and pebbles are kept (WATER_KEEP), sunk deeper.
//
// The `detail` quality layer: high draws every detail prop out to 380 m from the camera, low
// a fixed half of them out to 240 m, off none.

import * as THREE from 'three';
import { createBlobs, createPropMaterial, instanceData, lightUniforms, propMatrix } from './props_view.js';
import { waterDepthAt } from './grounding.js';
import {
  buildDetailIndex, cellsInRect, detailKeep, isDetail, PART_MASK_ALL,
} from './props_layout.js';

const DETAIL = { high: { density: 1, fade: 380 }, low: { density: 0.5, fade: 240 }, off: null };
const FADE_START = 0.85; // of the fade distance
const MARGIN = 8; // metres beyond the screen corners
const TUFT_FADE = [60, 230]; // metres: tufts start shrinking at the first, are gone at the second
const TUFT_FAMILY = [0, 1, 1, 0]; // wrap, sky saturation, sky gain, grass dulling: the ground's light
const STONE_FAMILY = [0.05, 1, 1, 0];
const STONE_ALBEDO = 1.1;
const PEBBLE_FADE = [45, 190]; // metres
const STONE_FADE = [90, 290]; // metres
const WATER_KEEP = 0.3; // share of the stones and pebbles kept in standing water
const BLOB_GRID = 4; // quads per side of a detail blob

/** The material group of a detail kind: tufts, pebbles or loose stones. */
function detailGroup(kind) {
  return kind.startsWith('tuft_') ? 'tuft' : kind.startsWith('pebbles_') ? 'pebbles' : 'stone';
}

const _m = new THREE.Matrix4(), _ray = new THREE.Vector3();

/**
 * @param {object} level the Level (its props with detail: true)
 * @param {{detail?: string}} quality quality layers (quality.js)
 * @param {{models: Map}} opts the kit models (props_view.js loadKitModels; createPropsView returns them)
 * @returns {{group: THREE.Group, update(camera): void, stats: object}}
 */
export function createDetailView(level, quality = {}, opts = {}) {
  const group = new THREE.Group();
  group.name = 'detail';
  const setting = DETAIL[quality.detail] === undefined ? DETAIL.high : DETAIL[quality.detail];
  const stats = { props: 0, drawn: 0, refills: 0 };
  if (!setting || !opts.models) return { group, update() {}, stats, setFadeScale() {} };

  const wetKeep = (p) => detailGroup(p.kind) === 'tuft' || waterDepthAt(level, p.x, p.z) <= -0.03
    || detailKeep({ id: p.id * 7 + 3 }, WATER_KEEP);
  const items = level.props.filter((p) => isDetail(p) && detailKeep(p, setting.density) && opts.models.get(p.kind) && wetKeep(p));
  stats.props = items.length;
  const index = buildDetailIndex(level, items);
  const shared = lightUniforms(level);
  const lod = [setting.fade * FADE_START, 0, setting.fade];
  const materials = {};
  const fades = { tuft: TUFT_FADE, pebbles: PEBBLE_FADE, stone: STONE_FADE };
  const fadeOf = (g) => {
    const end = Math.min(fades[g][1], setting.fade);
    return [Math.min(fades[g][0], end * 0.5), end];
  };
  // The fades as they are now (the blobs read these arrays when they draw), and as designed (for setFadeScale)
  const base = {}, live = {};
  for (const g of Object.keys(fades)) { base[g] = fadeOf(g); live[g] = base[g].slice(); }
  let reach = setting.fade; // how far from the camera a cell is filled
  const material = (kind) => {
    const g = detailGroup(kind);
    return (materials[g] ??= groundMaterial(g === 'tuft' ? 'grass' : 'rock', live[g],
      g === 'tuft' ? TUFT_FAMILY : STONE_FAMILY, g === 'tuft' ? 1 : STONE_ALBEDO));
  };

  /** A detail material lit like the ground (family values `fam`, albedo `albedo`) that shrinks away over `fade`. */
  function groundMaterial(family, fade, fam, albedo) {
    const m = createPropMaterial(shared, family, [fade[0], 0, fade[1]]);
    const compile = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.uniforms.uFamily = { value: new THREE.Vector4(...fam) };
      shader.uniforms.uAlbedo = { value: new THREE.Vector3(albedo, albedo, albedo) };
    };
    return m;
  }

  // Per kind: the model's parts, one InstancedMesh each, sized for every prop of the kind;
  // per prop its packed instance data, copied into the meshes when its cell is in view.
  const kinds = new Map();
  for (const p of items) {
    if (!kinds.has(p.kind)) kinds.set(p.kind, { model: opts.models.get(p.kind), props: [] });
    kinds.get(p.kind).props.push(p);
  }
  const slot = new Map(); // prop id -> {kind, matrices: Float32Array per part, tint, base, prop, ground}
  const data = new Map(); // prop id -> instanceData (props_view.js)
  for (const [kind, k] of kinds) {
    k.meshes = k.model.parts.map((part) => {
      const src = part.geometry;
      const geometry = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(src.attributes)) geometry.setAttribute(name, attr);
      if (src.index) geometry.setIndex(src.index);
      const n = k.props.length;
      geometry.setAttribute('aBase', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2));
      geometry.setAttribute('aProp', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
      geometry.setAttribute('aPartMask', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(PART_MASK_ALL), 1));
      geometry.setAttribute('aGround', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2));
      const mesh = new THREE.InstancedMesh(geometry, material(kind), n);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      mesh.name = `detail ${kind}/${part.name}`;
      mesh.count = 0;
      mesh.frustumCulled = false; // the instances change; they are within the view anyway
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      return { mesh, part };
    });
    for (const p of k.props) {
      const d = instanceData(level, p, k.model);
      data.set(p.id, d);
      const base = propMatrix(p, d.y, new THREE.Matrix4(), d.normal);
      slot.set(p.id, {
        matrices: k.meshes.map(({ part }) => _m.copy(base).multiply(part.matrix).toArray(new Float32Array(16))),
        tint: p.tint, base: d.base, prop: d.prop, ground: d.ground,
      });
    }
  }

  // Loose stones cast into the sun's cached shadow map (shadows high): one shadow-only copy per
  // part with every stone instance, drawn with no instances in the main pass (stage.staticCaster
  // draws all of them in the shadow pass), so the cached map does not depend on the visible cells.
  if (opts.staticCaster && quality.shadows !== 'off' && quality.shadows !== 'low') {
    for (const [kind, k] of kinds) {
      if (detailGroup(kind) !== 'stone') continue;
      for (const [part, { mesh }] of k.meshes.entries()) {
        const caster = new THREE.InstancedMesh(mesh.geometry.clone(), mesh.material, k.props.length);
        k.props.forEach((p, i) => caster.instanceMatrix.array.set(slot.get(p.id).matrices[part], i * 16));
        caster.name = `detail shadow ${kind}`;
        caster.count = 0;
        caster.userData.shadowCount = k.props.length;
        caster.castShadow = true;
        caster.receiveShadow = false;
        caster.frustumCulled = false;
        caster.matrixAutoUpdate = false;
        opts.staticCaster(caster);
        group.add(caster);
      }
    }
  }

  // Soft contact blobs under the pebbles and loose stones (one mesh each, faded with the same
  // distances as the models; with geometry:screen only those in view and within the fade end
  // are drawn).
  const blobSets = [];
  if (opts.terrain) {
    for (const g of ['pebbles', 'stone']) {
      const list = items.filter((p) => detailGroup(p.kind) === g);
      const blobs = createBlobs(level, list, opts.terrain, data,
        { grid: BLOB_GRID, fade: live[g], cull: quality.geometry === 'screen' }); // high: all, as designed
      if (blobs.mesh) { blobs.mesh.name = `detail blobs ${g}`; group.add(blobs.mesh); blobSets.push(blobs); }
    }
  }

  let lastKey = '';
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  let minY = Infinity, maxY = -Infinity;
  for (const p of items) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }

  /** The ground rectangle the view reaches, clipped to the fade distance; null when nothing is near. */
  function viewRect(camera) {
    camera.updateMatrixWorld();
    const c = camera.position, fade = reach;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const y0 of [minY, maxY]) {
      for (const [x, y] of corners) {
        _ray.set(x, y, 0.5).unproject(camera).sub(c);
        const t = _ray.y < -1e-6 ? (y0 - c.y) / _ray.y : Infinity;
        const px = t < Infinity ? c.x + _ray.x * t : c.x + Math.sign(_ray.x) * fade;
        const pz = t < Infinity ? c.z + _ray.z * t : c.z - fade;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
      }
    }
    x0 = Math.max(x0 - MARGIN, c.x - fade); x1 = Math.min(x1 + MARGIN, c.x + fade);
    z0 = Math.max(z0 - MARGIN, c.z - fade); z1 = Math.min(z1 + MARGIN, c.z + fade);
    if (x0 > x1 || z0 > z1 || c.y - maxY > fade) return null;
    return { minX: x0, minZ: z0, maxX: x1, maxZ: z1 };
  }

  function refill(cells) {
    for (const k of kinds.values()) for (const m of k.meshes) m.mesh.count = 0;
    for (const cell of cells) {
      for (const p of index.cells.get(cell) ?? []) {
        const k = kinds.get(p.kind), d = slot.get(p.id);
        k.meshes.forEach(({ mesh }, part) => {
          const i = mesh.count++;
          mesh.instanceMatrix.array.set(d.matrices[part], i * 16);
          mesh.instanceColor.array.set(d.tint, i * 3);
          mesh.geometry.getAttribute('aBase').array.set(d.base, i * 2);
          mesh.geometry.getAttribute('aProp').array.set(d.prop, i * 4);
          mesh.geometry.getAttribute('aGround').array.set(d.ground, i * 2);
        });
      }
    }
    let drawn = 0;
    for (const k of kinds.values()) {
      for (const { mesh } of k.meshes) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        mesh.geometry.getAttribute('aBase').needsUpdate = true;
        mesh.geometry.getAttribute('aProp').needsUpdate = true;
        mesh.geometry.getAttribute('aGround').needsUpdate = true;
        mesh.visible = mesh.count > 0;
      }
      drawn += k.meshes[0].mesh.count;
    }
    stats.drawn = drawn;
    stats.refills++;
  }

  function update(camera) {
    shared.uViewPos.value.copy(camera.position);
    for (const b of blobSets) b.update(camera);
    const rect = viewRect(camera);
    const cells = rect ? cellsInRect(index, rect) : [];
    const key = cells.length ? `${cells[0]}:${cells[cells.length - 1]}:${cells.length}` : '';
    if (key === lastKey) return;
    lastKey = key;
    refill(cells);
  }

  /**
   * Phones (geometry:screen, props_view.js setScreenDistance): things are as small on the canvas at `distance` as on the
   * laptop at LOD_DISTANCE, so tufts, pebbles and stones shrink away, and are not drawn, that much nearer (same look,
   * far fewer instances). 1 is as designed.
   */
  function setFadeScale(k) {
    for (const g of Object.keys(fades)) {
      live[g][0] = base[g][0] * k; live[g][1] = base[g][1] * k;
      materials[g]?.userData.lod.set(live[g][0], 0, live[g][1]);
    }
    reach = setting.fade * k;
    lastKey = '';
  }

  return { group, update, stats, setFadeScale };
}
