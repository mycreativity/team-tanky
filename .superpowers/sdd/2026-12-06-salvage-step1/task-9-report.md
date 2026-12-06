# Task 9 report

- Rules docs, balance table (`botDuels`/`botTable` in tools/balance.mjs), test and DEFERRED line were committed earlier as 3d89acf. This run added the GAME_DESIGN.md rules paragraph (Dutch, under "Winst") and verification.
- npm test: 924 tests, pass 924, fail 0.
- `node tools/balance.mjs --bots 4` (island_03 only, the only level in LEVELS): wins 3 / 1, reasons base 2, damage 2, length 805 s, bought 33/9/10 vs 34/7/10, salvaged 374 / 223 per duel.
- grep for capture_points|scoreTarget|incomePerPoint|plateau: only audio comments/sound names (`cue_plateau_*`, sound-board "plateau" spot, path_selftest.py), no rules code.
- Server smoke (PORT=8097, ws script, playBot): full state hq [1500,1500]; buy salvage accepted; salvage tank set to auto; reconnect with the same token returns the same hq, match time and the tank's tow/auto fields.
- Screenshot: task-9-sandbox-phone.png (844x390).
- Not verified: an actual tow and delivery paying the share online, killing the HQ (result card, ruin, soot), soot restore (none existed yet), two-browser play, the mode-choice buttons (code is on feat/polish, not this branch; README of feat/polish already carries that wording).
