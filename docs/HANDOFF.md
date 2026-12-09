# Handoff, 9 December 2026

Status of the work for whoever continues on another account.

## Rules (from the owner)

- **Forgejo issues are the source of truth.** Every task gets an issue first: a detailed spec, dependencies, a `model:` label and a `status:` label. Work from the issue. When a task ships, close the issue with the merge commit.
  - API: `https://git.home.mycreativity.nl/api/v1/repos/mycreativity/team-tanky`.
  - Auth: basic auth from `git credential fill`. Never print the token.
- **Never skip a spec item without asking the owner.** Either build it or ask.
- **Ship flow, per task:**
  1. Create a worktree in `.worktrees/tNN` on branch `feat/tNN-...`.
  2. An agent builds it (Sonnet or Opus, as the issue's label says).
  3. A Sonnet reviewer reviews it (`git diff feat/polish...HEAD`) and the fixes go back to the agent.
  4. Merge into `feat/polish` with `--no-ff`, then run `npm ci` and `npm test`.
  5. Push with `git push origin feat/polish:main`. Push main alone; feat/polish is never pushed under its own name.
  6. Check that `https://team-tanky.home.mycreativity.nl/version.txt` shows the new short hash.
- **Known flaky tests:** "base to base is found quickly" (`tests/nav.test.js`) and "a reconnect late in a busy match" (`tests/server_match.test.js`). If one fails, rerun that file on its own.
- **If the deploy hangs:** the CI deploy job POSTs to Coolify at 192.168.0.11:8000. If Coolify is unhealthy, ask the owner before running `ssh jarvis docker restart coolify`, then push an empty commit.

## Live now

All of these are live and their issues are closed:

- Stories 04–15 and t61.
- #31, task 19: yellow selection look, merge `4840c29`.

## Not done yet, by issue

**#30, task 18: room to place buildings, tree felling, softer hex overlay** (branch `feat/t69-placement`)
- Review fixes are done and the suite is green.
- Merged and pushed as `7404a56` (1233 pass). At handoff `version.txt` still showed `4840c29`: check the deploy (Forgejo Actions, Coolify), then close #30.
- Close #30 once it is live.
- The computer bot keeps the old strict placement (`strict: true` in `pickSite`) because it lost too often under the loose rules. This was reported to the owner.

**#29, task 17: island_03 fairness** (branch `feat/t68-island-fairness`, pushed; Opus)
- Findings are in `docs/stories/2026-12-07-units-buildings/17-island-fairness.md` on that branch:
  - The bias started at the story 11 win rule: 65/31 over 96 seeds.
  - The cause is where the bot puts its Workshops. The ground behind the two bases is not mirrored, so one Workshop ends up hidden and the other ends up on the attack path.
- The owner chose **fix the level** (not the mirrored-spots option or the HQ-only clock).
- Next steps:
  1. Pick new point-symmetric base sites in `levels/island_03/base_sites.json`, with mirrored room behind both HQs for a Workshop. Edit the terrain via `levels/island_03/build.py` only if base sites alone cannot do it.
  2. Gate: at least 200 seeds, with the side win share between 45 and 55 %.
  3. Then restore the per-side check in `tests/bot.test.js`, re-measure the bar numbers honestly, and re-record `kinds_determinism` only if the level change requires it.
- The branch has `feat/polish` merged in, but no level work has started.
- The measurement scripts were in the old session's scratchpad, which may be gone. Use `tools/balance.mjs --bots` instead.

**#28, story 16: Mule reverses up to scrap** (branch `feat/t67-mule-pickup`, pushed; Sonnet)
- Built and reviewed, and the review fixes are done.
- Blocked: the island_03 bot bar test gives 12/48 base kills, and the bar is 15.
- Do not tune parameters until it passes.
- Re-measure after #29 ships. If it still fails, ask the owner whether to lower the bar or retrain the ONNX bot (`tools/ai/teacher.mjs`, `record.mjs`, `ai/train_and_export.py`).

## Queue after these

The order and dependencies are in the Forgejo issues:

1. #32: money ×1000, shown with a "K" suffix, income 2500/s. Depends on #29. The ONNX bot must be retrained.
2. #33: destructible trees. Depends on #30.
3. #34: beach paths. Needs the owner's map and location; labelled `question`.
4. #35: Scorpion (HIMARS), with the owner decisions in `01-himars.md`.
5. #36: Moles.
6. #37: Mines.
7. #38–#59 and #11–#14: polish.

New level stories are in `docs/stories/2026-12-08-new-levels/`. They are untracked and have no issues yet.
