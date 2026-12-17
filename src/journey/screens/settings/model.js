// The rows of the hangar's settings sheet (J03e, #274), without DOM. The same three tabs as the battle's sheet (src/ui/settings_sheet.js)
// and the same settings (src/ui/settings.js); here the sheet has no Leave the battle, and under Game the hangar's own rows.

import { SETTINGS_TABS } from '../../../ui/settings_sheet.js';
import { QUALITY_CHOICES, qualityPressed } from '../../../ui/settings.js';

export const TABS = SETTINGS_TABS;
export const QUALITY_LABEL = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' };
/** The row that goes back to the old game (the foundation's "New journey" switch). #283 turns it off for everybody but a debug page. */
export const SHOW_SWITCH = true;

/**
 * env: {isApp, fullscreen (the browser has it), vibrate, offline, preset: {name, source}, account: null | 'apple' | 'google' | 'play',
 *       accountRow: false until #282 is done}.
 * A row: {id, type: 'slider' | 'switch' | 'choice' | 'action', label, key?, value?, choices?, note?, disabled?}.
 */
export function rowsOf(tab, env) {
  if (tab === 'Sound') {
    return [
      { id: 'sound', type: 'slider', label: 'Sound', key: 'sound' },
      { id: 'ambience', type: 'slider', label: 'Ambience', key: 'ambience' },
      { id: 'voice', type: 'switch', label: 'Voice', key: 'voice' },
      ...(env.vibrate ? [{ id: 'haptics', type: 'switch', label: 'Haptics', key: 'haptics' }] : []),
    ];
  }
  if (tab === 'Display') {
    const pressed = qualityPressed(env.preset ?? { name: 'medium', source: 'auto' });
    return [
      { id: 'quality', type: 'choice', label: 'Quality', choices: QUALITY_CHOICES.map((id) => ({ id, label: QUALITY_LABEL[id], pressed: id === pressed })) },
      { id: 'showFps', type: 'switch', label: 'Show frame rate', key: 'showFps' },
      { id: 'unitSymbols', type: 'switch', label: 'Unit symbols when zoomed out', key: 'unitSymbols' },
      ...(!env.isApp && env.fullscreen ? [{ id: 'fullscreen', type: 'switch', label: 'Full screen' }] : []),
    ];
  }
  return [
    ...(env.accountRow ? [{ id: 'account', type: 'action', label: 'Account', note: env.account ? 'Signed in' : 'Not signed in', value: env.account ? 'Open' : 'Sign in' }] : []),
    { id: 'howto', type: 'action', label: 'How to play', value: 'Open' },
    { id: 'ai', type: 'action', label: 'Fight the AI', note: 'Earns parts, no rank points', value: 'Start', disabled: !!env.offline },
    { id: 'hints', type: 'switch', label: 'Hints', key: 'hints' },
    { id: 'battleLog', type: 'switch', label: 'Battle log', key: 'battleLog' },
    { id: 'hintsAgain', type: 'action', label: 'Show hints again', value: 'Reset' },
    ...(SHOW_SWITCH ? [{ id: 'oldGame', type: 'action', label: 'Developer', note: 'New journey: on', value: 'Switch off' }] : []),
  ];
}

/** The version line: 'Version ' and the short hash of the deployed commit (version.txt, 7 characters); 'dev' on a laptop or when the file is no hash. */
export const versionLine = (text) => { const hash = String(text ?? '').trim(); return `Version ${/^[0-9a-f]{7,40}$/i.test(hash) ? hash.slice(0, 7) : 'dev'}`; };

/** The address that opens the old game: ?journey=0 is read and remembered by the switch in index.html. */
export function oldGameUrl(href) {
  const url = new URL(href);
  for (const k of ['journey', 'screen', 'insets', 'stage', 'reduced']) url.searchParams.delete(k);
  url.searchParams.set('journey', '0');
  return url.toString();
}
/** The address after a quality choice, as the battle's sheet does it: ?q= goes; the choice is remembered on the device, else ?preset= carries it. */
export function presetUrl(href, name, remembered) {
  const url = new URL(href);
  url.searchParams.delete('q');
  if (name === 'auto' || remembered) url.searchParams.delete('preset'); else url.searchParams.set('preset', name);
  return url.toString();
}
