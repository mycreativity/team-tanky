// The quality of this page load: which preset (src/render/quality.js), with ?q= and the remembered automatic step on top.
// Out of main.js (#267) so the player journey's hangar, which makes the renderer before the battle loads, uses the same.

import { choosePreset, isPhone, isMidGpu, isWeakGpu, parseAutoStep, parseQuality, pinsTextures, PRESETS } from './quality.js';

const PRESET_KEY = 'wolfram.preset'; // localStorage
export const AUTO_TEXTURES_KEY = 'wolfram.autoTextures'; // localStorage: the textures level the automatic downgrade settled on (preset 'auto' only)

/** {phone, preset, quality, autoPinned, autoTextures} for a page with `params`. */
export function pageQuality(params) {
  const phone = isPhone({
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches, screenWidth: screen.width, screenHeight: screen.height,
  });
  const preset = resolvePreset(params, phone);
  const lightGround = phone && preset.name === 'medium' && isMidGpu(gpuName()); // #497
  const quality = parseQuality(params.get('q'), lightGround ? { ...PRESETS.medium, ground: 'light' } : PRESETS[preset.name]);
  // The automatic downgrade's remembered step: only for an auto preset, never above the preset's level, and ?q= wins.
  const autoPinned = pinsTextures(params.get('q'));
  const autoTextures = preset.source === 'auto' && !autoPinned ? readAutoTextures() : null;
  if (autoTextures) quality.textures = autoTextures;
  return { phone, preset, quality, autoPinned, autoTextures };
}

/**
 * The preset for this page load (quality.js choosePreset): ?preset=, else the one remembered on
 * this device, else by device. A preset from the URL is remembered; ?preset=auto forgets.
 */
function resolvePreset(params, phone) {
  const url = params.get('preset');
  if (url === 'auto') { storePreset(null); storeAutoTextures(null); }
  let choice = choosePreset({ url, stored: readStoredPreset(), phone });
  // Only an automatic choice and medium on a phone ask for the GPU's name (a throwaway context, so not on every load).
  if (choice.source === 'auto' && isWeakGpu(gpuName())) choice = { name: 'low', source: 'auto' };
  if (choice.source === 'url') storePreset(choice.name);
  return choice;
}

/** The WebGL renderer's name (e.g. "ANGLE (Qualcomm, Adreno (TM) 640, OpenGL ES 3.2)"), or null. */
let gpu; // asked once a page
function gpuName() {
  if (gpu !== undefined) return gpu;
  return (gpu = askGpu());
}
function askGpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // give the context back at once
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
}

/** The remembered preset name, or null (none, or no storage: private mode, blocked). */
function readStoredPreset() {
  try {
    return localStorage.getItem(PRESET_KEY);
  } catch {
    return null;
  }
}

/** The remembered automatic textures step, or null; read as a layer level. */
function readAutoTextures() {
  try {
    return parseAutoStep(localStorage.getItem(AUTO_TEXTURES_KEY), Date.now());
  } catch {
    return null;
  }
}

export function storeAutoTextures(level) {
  try {
    if (level) localStorage.setItem(AUTO_TEXTURES_KEY, level); else localStorage.removeItem(AUTO_TEXTURES_KEY);
  } catch { /* nothing to forget */ }
}

/** Remembers `name` on this device (null forgets). Returns false when the browser does not allow it. */
export function storePreset(name) {
  try {
    if (name) localStorage.setItem(PRESET_KEY, name); else localStorage.removeItem(PRESET_KEY);
    return true;
  } catch {
    return false;
  }
}
