# 22 Admin page for balance values

**Model:** Sonnet. A desktop page, a rules-override loader, and a quick test start.

**Owner (6 December 2026):** an admin interface to tweak every game-balance setting and quickly start a game to test it. For desktop. No login needed.

## Design (approved)

1. **`?admin`** opens the admin page instead of the game (desktop layout; no phone polish needed).
2. **A form built from `RULES`** (`src/sim/rules.js`), walking the object, so new values appear by themselves. Group by top-level key (tanks per kind, money and buying, dodge and cover, slopes, match). Each number field shows its default beside it; changed fields are marked. Only numbers (and nested objects of numbers) are editable; skip anything else.
3. **Stored in `localStorage`** as a diff from the defaults (only the changed paths).
4. **Buttons:**
   - "Test starten": pick an island (the level choice list), then start an offline match against the bot with the overrides.
   - "Standaard terug": clear the overrides.
   - "Kopieer": copy the diff as JSON to the clipboard.
5. **Applying overrides:** only for offline play on this browser. At page start, before any match or module-load constant uses them, deep-merge the stored diff into `RULES`. Check for constants derived from `RULES` at module load (for example `SPAWN_CLEAR` in `src/sim/match.js`); make them read `RULES` at use, or apply the overrides before those modules load. Say in the report which ones you found.
6. **Online play and the server ignore the overrides.** The server never reads them, and the online page does not apply them.
7. **A banner "Testwaarden actief"** shows in an offline match while overrides are set, with a link back to `?admin`.
8. Validate input: a field must be a finite number; a negative value is refused where the default is positive. A bad stored diff is ignored, not fatal.

## Acceptance

- [ ] Node test: the deep-merge and diff helpers (unknown paths ignored, non-numbers refused, defaults untouched when the diff is cleared).
- [ ] Node test: the server does not apply overrides (it does not read the helper).
- [ ] Screenshot of the admin page, and of a test match with the banner.
- [ ] README: one row for `?admin`.
- [ ] `npm test` passes.
