// Haptics: a thin wrapper over navigator.vibrate that follows the `haptics` setting (src/ui/settings.js)
// and does nothing where the API is missing. Safari on iPhone has no vibration API and there is no
// way around that, so an iPhone gets sound only (the settings sheet hides the Haptics switch there).
// Patterns are in milliseconds (the vibrate API's on, off, on...): a tick is just enough to feel on an
// Android phone's motor (much shorter is not felt), a double is two ticks with a gap, a long one is
// about three ticks in one. Node tests: tests/haptics.test.js.

export const PATTERNS = {
  tick: [15],
  double: [15, 70, 15],
  long: [45],
};

/**
 * @param {{vibrate?: ((pattern: number[]) => boolean) | undefined, getSetting(key: string): any}} opts
 * @returns {{supported: boolean, buzz(name: string): boolean}} buzz: true when the phone was asked to vibrate
 */
export function createHaptics({ vibrate, getSetting }) {
  return {
    supported: typeof vibrate === 'function',
    buzz(name) {
      const pattern = PATTERNS[name];
      if (!pattern || typeof vibrate !== 'function' || getSetting('haptics') !== true) return false;
      try { return vibrate(pattern) !== false; } catch { return false; }
    },
  };
}
