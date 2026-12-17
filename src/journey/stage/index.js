// Picks the hangar behind the screens (#267): the still pictures until stage/hangar.js is there (#272), and always with &stage=placeholder.
// #272 adds here: `if (!still) return (await import('./hangar.js')).createStage(opts)`, falling back to the placeholder when it fails.
import { createStage as createPlaceholder } from './placeholder.js';

export async function pickStage(opts) {
  return createPlaceholder(opts);
}
