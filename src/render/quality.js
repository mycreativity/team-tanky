// Quality layers: every effect that costs real frame time can be switched with ?q=layer:level,...
// No Three.js here, so Node tests can import it.

export const QUALITY_LAYERS = [
  { name: 'shadows', levels: ['off', 'low', 'high'], default: 'high' },
  { name: 'detail', levels: ['off', 'low', 'high'], default: 'high' },
  { name: 'effects', levels: ['off', 'on'], default: 'on' },
  { name: 'textures', levels: ['low', 'high'], default: 'high' },
  { name: 'water', levels: ['low', 'high'], default: 'high' },
  { name: 'resolution', levels: ['low', 'medium', 'high'], default: 'high' },
];

/** Largest device pixel ratio drawn per `resolution` level (a phone's 3 becomes at most this). */
export const PIXEL_RATIO_CAP = { low: 1, medium: 1.5, high: 2 };

/** The ?q= text for `quality`: only the layers that differ from their default, in layer order. */
export function formatQuality(quality) {
  return QUALITY_LAYERS.filter((l) => quality[l.name] && quality[l.name] !== l.default)
    .map((l) => `${l.name}:${quality[l.name]}`).join(',');
}

/** Parses "shadows:low,effects:off". Unknown layers or levels are ignored with a console note. */
export function parseQuality(text) {
  const result = {};
  for (const l of QUALITY_LAYERS) result[l.name] = l.default;
  if (!text) return result;
  for (const item of String(text).split(',')) {
    if (item === '') continue;
    const [name, level] = item.split(':');
    const layer = QUALITY_LAYERS.find((l) => l.name === name);
    if (!layer) { console.warn(`?q=: unknown layer "${name}" ignored`); continue; }
    if (!layer.levels.includes(level)) { console.warn(`?q=: unknown level "${level}" for layer "${name}" ignored`); continue; }
    result[name] = level;
  }
  return result;
}

const WINDOW = 60;
const STALL_MS = 250;

/** Mean frame time over the last 60 frames; one frame above 250 ms (tab switch, load) is ignored. */
export function createFpsMeter() {
  const times = [];
  const meter = {
    ms: 0,
    fps: 0,
    frame(ms) {
      if (!(ms >= 0) || ms > STALL_MS) return;
      times.push(ms);
      if (times.length > WINDOW) times.shift();
      let sum = 0;
      for (const t of times) sum += t;
      meter.ms = sum / times.length;
      meter.fps = meter.ms > 0 ? 1000 / meter.ms : 0;
    },
  };
  return meter;
}
