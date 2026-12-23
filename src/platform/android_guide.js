// The Android install guide (#119): who gets it, and the choice to play in the browser instead.
// Pure logic with the storage passed in, so Node tests it (the screen itself is ui/android_guide.js).
// Android browsers see the guide before the start screen until they pick [Play in the browser];
// that pick is kept on the device. The app (isApp) and every other browser never see it.

export const ANDROID_CHOICE_KEY = 'wolfram.androidChoice';

export function isAndroidBrowser(userAgent) {
  return typeof userAgent === 'string' && /Android/i.test(userAgent);
}

/** 'browser' when the player chose to play in the browser on this device, else null. */
export function androidChoice(storage) {
  try { return storage?.getItem(ANDROID_CHOICE_KEY) === 'browser' ? 'browser' : null; } catch { return null; }
}

export function rememberBrowserChoice(storage) {
  try { storage?.setItem(ANDROID_CHOICE_KEY, 'browser'); } catch { /* private mode: this visit only */ }
}

export function forgetChoice(storage) {
  try { storage?.removeItem(ANDROID_CHOICE_KEY); } catch { /* nothing to forget */ }
}

export function shouldShowAndroidGuide({ userAgent, isApp = false, storage } = {}) {
  return !isApp && isAndroidBrowser(userAgent) && androidChoice(storage) === null;
}

/** "43 MB" (decimal megabytes, as Android's own download screen counts). */
export function formatSize(bytes) {
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** "Version 1.0 · 43 MB" from downloads/app.json; parts that are missing are left out. */
export function versionLine(info) {
  if (!info || typeof info.versionName !== 'string') return '';
  const parts = [`Version ${info.versionName}`];
  if (Number.isFinite(info.bytes) && info.bytes > 0) parts.push(formatSize(info.bytes));
  return parts.join(' · ');
}
