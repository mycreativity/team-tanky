// The commander's lines per moment (#157): the sound names are the ids of tools/audio/voice.json (one manifest
// sound each, its variants the good takes). The mapping is data here because tools/ is not served; the test
// (tests/voice.test.js) checks it against voice.json and the sound manifest.
// gap: the least ms between two lines of the moment. warn: a warning waits for the line that is playing
// (one waits at most); any other line is dropped while the commander speaks.
import { HQ_ALERT_GAP_MS } from './cues.js';

export const MOMENTS = {
  build_started: { gap: 4000, lines: ['vo_build_started_1', 'vo_build_started_2', 'vo_build_started_3', 'vo_build_started_4', 'vo_build_started_5'] },
  unit_ready: { gap: 4000, lines: ['vo_unit_ready_1', 'vo_unit_ready_2', 'vo_unit_ready_3', 'vo_unit_ready_4', 'vo_unit_ready_5'] },
  building_placed: { gap: 4000, lines: ['vo_building_placed_1', 'vo_building_placed_2', 'vo_building_placed_3', 'vo_building_placed_4'] },
  structure_done: { gap: 4000, lines: ['vo_structure_done_1', 'vo_structure_done_2', 'vo_structure_done_3', 'vo_structure_done_4'] },
  funds_low: { gap: 4000, lines: ['vo_funds_low_1', 'vo_funds_low_2', 'vo_funds_low_3', 'vo_funds_low_4'] },
  base_attack: { gap: HQ_ALERT_GAP_MS, warn: true, lines: ['vo_base_attack_1', 'vo_base_attack_2', 'vo_base_attack_3', 'vo_base_attack_4'] },
  unit_lost: { gap: 8000, lines: ['vo_unit_lost_1', 'vo_unit_lost_2', 'vo_unit_lost_3', 'vo_unit_lost_4'] },
  last_minute: { gap: 0, warn: true, lines: ['vo_last_minute_1', 'vo_last_minute_2', 'vo_last_minute_3'] },
  win: { gap: 0, warn: true, lines: ['vo_win_1', 'vo_win_2'] },
  lose: { gap: 0, warn: true, lines: ['vo_lose_1', 'vo_lose_2'] },
};
