// Player settings, one JSON object in localStorage['wolfram.settings'] (the contract in
// wiki Polish-Overview). Pure logic with the storage passed in, so Node tests it; the page
// uses the module-level getSetting / setSetting / onSettingChange on the browser's storage.
// Storage that is missing or throws means the defaults, and writes live on in memory.
// The quality preset keeps its own key, `wolfram.preset` (main.js). The sheet is settings_sheet.js.

export const SETTINGS_KEY = 'wolfram.settings';

/** Every key with its default; the default's type is the key's type. Sliders are 0 to 1. */
export const SETTING_DEFAULTS = Object.freeze({ sound: 0.8, ambience: 0.6, haptics: true, showFps: false, hints: true, battleLog: true, foeEmotes: true, voice: true, unitSymbols: true, rangeCircles: true, aiDifficulty: 'normal' });
/** #302: the computer's difficulties, as src/net/protocol.js DIFFICULTIES (tests/lobby_difficulty.test.js keeps the two equal). */
export const AI_DIFFICULTIES = Object.freeze(['easy', 'normal', 'hard']);

/** The value a key accepts for `value` (sliders clamped), or undefined. */
function accept(key, value) {
  const base = SETTING_DEFAULTS[key];
  if (typeof base === 'string') return AI_DIFFICULTIES.includes(value) ? value : undefined;
  if (typeof base === 'boolean') return typeof value === 'boolean' ? value : undefined;
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
}

export function createSettings(storage) {
  const set = {}; // only what the player changed; the rest is the defaults
  try {
    const stored = JSON.parse(storage?.getItem(SETTINGS_KEY));
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      for (const key of Object.keys(SETTING_DEFAULTS)) {
        const v = stored[key];
        // a stored slider outside 0..1 is garbage, not a value to clamp
        if (accept(key, v) === v) set[key] = v;
      }
    }
  } catch { /* no storage, or not JSON: defaults */ }
  const listeners = new Set();

  const getSetting = (key) => (Object.hasOwn(SETTING_DEFAULTS, key) ? set[key] ?? SETTING_DEFAULTS[key] : undefined);

  /** @returns {boolean} false: unknown key or a value of the wrong type (nothing changed) */
  function setSetting(key, value) {
    const v = Object.hasOwn(SETTING_DEFAULTS, key) ? accept(key, value) : undefined;
    if (v === undefined) return false;
    const old = getSetting(key);
    if (v === old) return true;
    set[key] = v;
    try { storage?.setItem(SETTINGS_KEY, JSON.stringify(set)); } catch { /* kept in memory */ }
    for (const listener of [...listeners]) {
      try { listener(key, v, old); } catch { /* a broken listener must not stop the rest */ }
    }
    return true;
  }

  /** @returns {() => void} unsubscribe */
  function onSettingChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { getSetting, setSetting, onSettingChange };
}

let page = null;
const store = () => page ??= createSettings((() => { try { return globalThis.localStorage ?? null; } catch { return null; } })());
export const getSetting = (key) => store().getSetting(key);
export const setSetting = (key, value) => store().setSetting(key, value);
export const onSettingChange = (listener) => store().onSettingChange(listener);

/** The quality choices of the sheet, in order; 'auto' forgets the remembered preset (main.js). */
export const QUALITY_CHOICES = Object.freeze(['auto', 'high', 'medium', 'low']);

/** Which choice is pressed for the preset in force ({name, source} from quality.js choosePreset). */
export const qualityPressed = ({ name, source }) => (source === 'auto' ? 'auto' : name);
