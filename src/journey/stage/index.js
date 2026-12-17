// Picks the hangar behind the screens: the live 3D hangar (hangar.js, #272) when there is a renderer, else, and with &stage=placeholder,
// the still pictures (placeholder.js, #267). A hangar that fails to start falls back to the pictures: no screen notices.
import { createStage as createPlaceholder } from './placeholder.js';

export async function pickStage(opts) {
  if (!opts.still && opts.renderer) {
    try {
      return (await import('./hangar.js')).createStage(opts);
    } catch (err) {
      console.warn('hangar: the still pictures instead:', err);
    }
  }
  return createPlaceholder(opts);
}
