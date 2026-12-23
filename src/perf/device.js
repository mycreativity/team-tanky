// The device a battle is played on (#384), read once from an `env` that main.js fills in, so Node tests can pass their own.
//   env: {app: boolean, platform: the app's ('ios' | 'android') or null, nav: navigator, screen, width, height (the window),
//         dpr, gl: the renderer's WebGL context or null, safe(): [top, right, bottom, left] in CSS pixels}
// A browser hides much of it: an iPhone never tells its model, Chrome on Android says 'Android 10; K' in its user agent and tells
// the model only through userAgentData (refineDevice).

const match = (s, re) => re.exec(s)?.[1];
const dotted = (s) => s?.replaceAll('_', '.');

function systemOf(ua, touch) {
  if (/iPhone|iPod/.test(ua)) return ['iOS', iosVersion(ua), 'iPhone'];
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return ['iPadOS', iosVersion(ua), 'iPad'];
  if (/Android/.test(ua)) {
    const model = match(ua, /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/);
    return ['Android', match(ua, /Android ([\d.]+)/), model === 'K' || model === 'wv' ? undefined : model];
  }
  if (/Macintosh/.test(ua)) return ['macOS', dotted(match(ua, /Mac OS X ([\d_.]+)/))];
  if (/Windows/.test(ua)) return ['Windows', match(ua, /Windows NT ([\d.]+)/)];
  if (/CrOS/.test(ua)) return ['ChromeOS'];
  return [/Linux/.test(ua) ? 'Linux' : 'other'];
}

/**
 * WebKit froze the system in its user agent at iOS 18.6 and 18.7. From 26 on Safari's own version says which iOS it is; in
 * the app nothing does: '18.7+' is 18.7 or any newer one (#420).
 */
function iosVersion(ua) {
  const safari = match(ua, /Version\/([\d.]+)/);
  if (safari && Number(safari.split('.')[0]) >= 26) return safari;
  const told = dotted(match(ua, /OS ([\d_]+) like/));
  return !safari && /^18\.[67]/.test(told) ? `${told}+` : told ?? safari;
}

const BROWSERS = [['Edge', /(?:EdgiOS|EdgA|Edg)\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/], ['Opera', /(?:OPR|OPiOS)\/(\d+)/],
  ['Firefox', /(?:FxiOS|Firefox)\/(\d+)/], ['Chrome', /(?:CriOS|Chrome)\/(\d+)/], ['Safari', /Version\/(\d+)[\d.]* .*Safari\//]];

function browserOf(ua) {
  for (const [name, re] of BROWSERS) { const v = match(ua, re); if (v) return `${name} ${v}`; }
  return 'other';
}

/** The graphics chip's name, shortened from ANGLE's "ANGLE (maker, chip, driver)"; undefined when the context does not tell. */
export function gpuOf(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    if (typeof name !== 'string') return undefined;
    return (/^ANGLE \([^,]+, (.+), [^,]+\)$/.exec(name)?.[1] ?? name).replace(/^ANGLE Metal Renderer: /, '');
  } catch { return undefined; }
}

/** The record's `device` (speed_record.js); what is not known is left out. */
export function readDevice(env) {
  const { nav = {}, screen = {} } = env;
  const ua = nav.userAgent ?? '';
  const [system, version, model] = systemOf(ua, nav.maxTouchPoints ?? 0);
  const out = {
    app: !!env.app, system, version, model, browser: env.app ? 'app' : browserOf(ua), gpu: env.gl ? gpuOf(env.gl) : undefined,
    cores: nav.hardwareConcurrency, memory: nav.deviceMemory, screenW: screen.width, screenH: screen.height,
    winW: env.width, winH: env.height, dpr: env.dpr, safe: env.safe?.(),
  };
  if (env.platform === 'ios' && system !== 'iPadOS') out.system = 'iOS';
  if (env.platform === 'android') out.system = 'Android';
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}

/** Fills in what userAgentData tells besides (Chrome: the Android model and the real system version). Changes `device`; never rejects. */
export async function refineDevice(device, nav) {
  try {
    const got = await nav?.userAgentData?.getHighEntropyValues(['model', 'platformVersion']);
    if (got?.model) device.model = got.model;
    if (got?.platformVersion && device.system === 'Android') device.version = got.platformVersion;
  } catch { /* refused: what the user agent said stays */ }
  return device;
}
