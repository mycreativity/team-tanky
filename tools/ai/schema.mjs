// Writes ai/ai_schema.json from src/sim/bot_brain.js (the one source of the observation and action order; story 12).
// Run after changing the brain's lists: node tools/ai/schema.mjs. tests/bot_brain.test.js checks the file is current.
import fs from 'node:fs';
import { schemaJson } from '../../src/sim/bot_brain.js';

fs.writeFileSync(new URL('../../ai/ai_schema.json', import.meta.url), schemaJson());
