# t42: Sounds section and unit names

- Admin app: new Sounds section (`src/admin/sounds_section.js`), reached by the tab, `/admin#sounds` or the old `?sounds` URL. Grouped list, search, filter (all / in the game / not), per-sound Play/Pause, Stop, seekable progress, Loop, own volume (localStorage, not the game), id button copies, Stop all in the top bar. Checked in a real browser: two sounds played together, Stop all stopped both, id copy answered "Copied". Headless screenshot tool cannot play (autoplay policy), so that check ran in Playwright with real clicks.
- Catalogue: `node tools/audio/catalogue.mjs` writes `assets/audio/catalogue.json` (44 sounds, 32 used by the game, 12 spare candidates). Ids like `shot.heavy.b1` follow the file name. No unlisted files on disk now; they would be listed as `unlisted.*`.
- `tools/audio/sounds.mjs` no longer deletes anything (unused files are reported); header warning rewritten; `--check` ignores catalogue.json and files with no recipe (still byte-identical: 46 files).
- Old board removed (`src/ui/sound_board.js`, its CSS); `src/audio/board.js` and its test stay (pure volley code, unused by the page).
- Names: `src/ui/names.js` (Jackal, Bison, Mule, Hornet) used by buy panel (aria labels and a visible name on each buy button), hints, How to play, admin group titles and explanations, catalogue titles; README and GAME_DESIGN updated.
- Shots: `admin-sounds.png` (1440x900, two sounds playing, one looped), `buy-bar.png` (844x390 phone).
