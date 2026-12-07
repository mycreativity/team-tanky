// Import first in a test file that needs tanks on the field at t=0 for something other than the opening rule:
// the old opening (2 light a side, no money). Each test file runs in its own process, so this changes no other file.
import { RULES } from '../../src/sim/rules.js';

RULES.duelStart = { light: 2, heavy: 0 };
RULES.startMoney = 0;
