// The rows of the hangar's settings sheet (J03e, #274), without DOM. The same three tabs as the battle's sheet (src/ui/settings_sheet.js)
// and the same settings (src/ui/settings.js); here the sheet has no Leave the battle, and under Game the hangar's own rows.

import { SETTINGS_TABS } from '../../../ui/settings_sheet.js';
import { QUALITY_CHOICES, qualityPressed, AI_DIFFICULTIES } from '../../../ui/settings.js';

export const TABS = SETTINGS_TABS;
export const DIFFICULTY_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const QUALITY_LABEL = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' };

/**
 * env: {ai: false when the owner switched Fight the AI off (#480), aiDifficulty ('easy' | 'normal' | 'hard', #302), isApp, fullscreen (the browser has it), vibrate, offline, preset: {name, source}, account: null | 'apple' | 'google' | 'play',
 *       accountRow: false until #282 is done, developer: ?debug or localStorage wolfram.dev (ui/settings_sheet.js developerVisible)}.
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
      { id: 'rangeCircles', type: 'switch', label: 'Range circles', key: 'rangeCircles' },
      ...(!env.isApp && env.fullscreen ? [{ id: 'fullscreen', type: 'switch', label: 'Full screen' }] : []),
    ];
  }
  return [
    ...(env.accountRow ? [{ id: 'account', type: 'action', label: 'Account', note: env.account ? 'Signed in' : 'Not signed in', value: env.account ? 'Open' : 'Sign in' }] : []),
    { id: 'howto', type: 'action', label: 'How to play', value: 'Open' },
    ...(env.ai === false ? [] : [{ id: 'ai', type: 'action', label: 'Fight the AI', note: 'Earns parts, no rank points', value: 'Start', disabled: !!env.offline },
    { id: 'aiDifficulty', type: 'choice', label: 'AI difficulty', choices: AI_DIFFICULTIES.map((id) => ({ id, label: DIFFICULTY_LABEL[id], pressed: id === (env.aiDifficulty ?? 'normal') })) }]), // off (#480): neither row, the difficulty is of nothing else
    { id: 'hints', type: 'switch', label: 'Hints', key: 'hints' },
    { id: 'battleLog', type: 'switch', label: 'Battle log', key: 'battleLog' },
    { id: 'foeEmotes', type: 'switch', label: "Opponent's emotes", key: 'foeEmotes' }, // #503
    { id: 'hintsAgain', type: 'action', label: 'Show hints again', value: 'Reset' },
    ...(env.developer ? [{ id: 'oldGame', type: 'action', label: 'Developer', note: 'The battle page alone, watching', value: 'Open' }] : []), // #283: a test page only
  ];
}

/** The version line: 'Version ' and the short hash of the deployed commit (version.txt, 7 characters); 'dev' on a laptop or when the file is no hash. */
export const versionLine = (text) => { const hash = String(text ?? '').trim(); return `Version ${/^[0-9a-f]{7,40}$/i.test(hash) ? hash.slice(0, 7) : 'dev'}`; };

/** The address of the battle page without the journey (#283: ?journey=0 counts for that page only; it watches the island). */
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
