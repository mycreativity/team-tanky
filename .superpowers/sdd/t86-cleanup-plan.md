# Cleanup plan for #86, scope items 2 and 3 (DRY RUN, nothing has been removed)

Measured on 10 December 2026 against `origin/main` at `3ffb921`. The coordinator runs this after the #86 branch is merged and no other agent is active. Never `--force`.

Rules applied: a worktree is removable only if `git status --porcelain` is empty (untracked files count), its HEAD is an ancestor of `origin/main`, no file in it (outside `node_modules` and `.git`) changed in the last 2 hours, and it is not on the never-list.

## Step 0: re-check, then run from a checkout of `origin/main`

`git branch -d` compares against the HEAD of the checkout it runs in, and the main checkout (`~/team-tanky`) sits on `feat/eiland-wereld`, so `-d` would refuse branches that are merged into `main` only. Run everything from a detached checkout of the merged `origin/main`:

```bash
cd ~/team-tanky && git fetch --prune origin
git worktree add --detach /private/tmp/tidy-main origin/main   # remove it at the end: git worktree remove /private/tmp/tidy-main
cd /private/tmp/tidy-main
# before each removal, re-check the three conditions (clean, merged, quiet 2 h); skip a line that no longer holds:
chk() { [ -z "$(git -C "$1" status --porcelain)" ] && git merge-base --is-ancestor "$(git -C "$1" rev-parse HEAD)" origin/main && [ -z "$(find "$1" -mindepth 1 \( -path "$1/node_modules" -o -path "$1/.git" \) -prune -o -mmin -120 -print | head -1)" ]; }
```

## A. Worktrees to remove (25, 11.9 GB incl. their `node_modules`)

Each: clean, branch fully in `origin/main` (0 commits ahead), untouched for 2 h.

```bash
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/agent-a18c9581ddf22166e && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/agent-a18c9581ddf22166e   # feat/phone-performance: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/island-level && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/island-level   # feat/island-level: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/r-rocks && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/r-rocks   # r-rocks: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/r-trees && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/r-trees   # r-trees: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/t-grid && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/t-grid   # t-grid: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/t10-textures && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/t10-textures   # t10-textures: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/t14-island && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/t14-island   # t14-island: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/t15-effects && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/t15-effects   # t15-effects: merged, clean
chk /Users/jasper.steenweg/team-tanky/.claude/worktrees/t6-props && git worktree remove /Users/jasper.steenweg/team-tanky/.claude/worktrees/t6-props   # t6-props: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/audio && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/audio   # feat/audio-hardening: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/bot-small && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/bot-small   # feat/bot-deferred: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/polish-b && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/polish-b   # feat/polish-deferred-b: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/repo-tidy && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/repo-tidy   # chore/repo-tidy: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/smooth-units && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/smooth-units   # feat/smooth-units: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t-app-identity && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t-app-identity   # feat/app-identity: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t-interface-kit && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t-interface-kit   # feat/interface-kit: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t13 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t13   # feat/t13-start-screen: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t32 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t32   # feat/t32-money-k: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t34 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t34   # feat/t34-beach-strips: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t56 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t56   # feat/t56-group-slots: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t67 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t67   # feat/t67-mule-pickup: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t68 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t68   # feat/t68-island-fairness: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t71 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t71   # feat/t71-destructible-trees: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/t90 && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/t90   # feat/t90-rising-income: merged, clean
chk /Users/jasper.steenweg/team-tanky/.worktrees/ui-fixes && git worktree remove /Users/jasper.steenweg/team-tanky/.worktrees/ui-fixes   # feat/ui-deferred-fixes: merged, clean
```

## B. Local branches to delete (`git branch -d`, never `-D`)

Branches of the worktrees removed in A (merged into `origin/main`; `chore/repo-tidy` has no remote branch):

```bash
git branch -d feat/phone-performance
git branch -d feat/island-level
git branch -d r-rocks
git branch -d r-trees
git branch -d t-grid
git branch -d t10-textures
git branch -d t14-island
git branch -d t15-effects
git branch -d t6-props
git branch -d feat/audio-hardening
git branch -d feat/bot-deferred
git branch -d feat/polish-deferred-b
git branch -d chore/repo-tidy
git branch -d feat/smooth-units
git branch -d feat/app-identity
git branch -d feat/interface-kit
git branch -d feat/t13-start-screen
git branch -d feat/t32-money-k
git branch -d feat/t34-beach-strips
git branch -d feat/t56-group-slots
git branch -d feat/t67-mule-pickup
git branch -d feat/t68-island-fairness
git branch -d feat/t71-destructible-trees
git branch -d feat/t90-rising-income
git branch -d feat/ui-deferred-fixes
```

Merged local branches that never had a worktree or whose worktree is gone (the `worktree-agent-*` ones are leftovers of Claude sub-agents; the worktrees `agent-a18c9581ddf22166e`, `agent-a928ea201d658813c`, `agent-ad59eb5624beb9c14` use other branch names, so these are free):

```bash
git branch -d feat/bot-opponent
git branch -d feat/combat-look
git branch -d feat/combat-sim
git branch -d feat/game-server
git branch -d feat/gameplay-demo
git branch -d feat/level-select
git branch -d feat/mobile-geometry
git branch -d feat/mud-driving
git branch -d feat/online-client
git branch -d feat/tiny-island
git branch -d fix/camera-close-zoom
git branch -d worktree-agent-a0a9b105f0742673b
git branch -d worktree-agent-a18c9581ddf22166e
git branch -d worktree-agent-a30970dcd978f3a92
git branch -d worktree-agent-a311e22b5215ec77a
git branch -d worktree-agent-a3951fb6648a6ca1a
git branch -d worktree-agent-a4b9412bf43f3f8e9
git branch -d worktree-agent-a6c8d13f40dc9db97
git branch -d worktree-agent-a7a59bc36dd9e6967
git branch -d worktree-agent-a82fe36b5a663324c
git branch -d worktree-agent-a89f270e13d464218
git branch -d worktree-agent-a90f9fca48e81f536
git branch -d worktree-agent-a928ea201d658813c
git branch -d worktree-agent-ab710f242bf9824a0
git branch -d worktree-agent-abbcc8453e62d5793
git branch -d worktree-agent-ac38bf896f34580a2
git branch -d worktree-agent-ad59eb5624beb9c14
```

## C. Forgejo (remote `origin`) branches to delete

All fully in `origin/main`, and none has a worktree after A. Do not touch the `github` mirror remote.

```bash
git push origin --delete feat/app-identity
git push origin --delete feat/audio-hardening
git push origin --delete feat/bot-deferred
git push origin --delete feat/bot-opponent
git push origin --delete feat/combat-look
git push origin --delete feat/combat-sim
git push origin --delete feat/game-server
git push origin --delete feat/gameplay-demo
git push origin --delete feat/interface-kit
git push origin --delete feat/island-level
git push origin --delete feat/level-select
git push origin --delete feat/mobile-geometry
git push origin --delete feat/mud-driving
git push origin --delete feat/online-client
git push origin --delete feat/phone-performance
git push origin --delete feat/polish-deferred-b
git push origin --delete feat/smooth-units
git push origin --delete feat/t13-start-screen
git push origin --delete feat/t32-money-k
git push origin --delete feat/t34-beach-strips
git push origin --delete feat/t56-group-slots
git push origin --delete feat/t67-mule-pickup
git push origin --delete feat/t68-island-fairness
git push origin --delete feat/t71-destructible-trees
git push origin --delete feat/t90-rising-income
git push origin --delete feat/tiny-island
git push origin --delete feat/ui-deferred-fixes
git push origin --delete fix/camera-close-zoom
```

Open issue and wiki links to deleted branches: the polish #1-#14 links were repointed in #86; a quick `grep -r 'src/branch/feat/' ` over the wiki finds any left.

## D. What stays, and why

| Path / branch | Why it stays |
|---|---|
| `~/team-tanky` (main checkout, `feat/eiland-wereld`) | the main checkout; its branch is merged, but a checked-out branch cannot be deleted (and so `origin/feat/eiland-wereld` stays). Switch it to `main` first if the owner wants it gone |
| `.worktrees/t86`, `t87`, `t57`, `merge-t77`, `merge-t59` | never-list (t87 also has 9 unmerged commits, t57 has 55 modified files) |
| `.worktrees/t77` (`feat/t77-destruction-rules`), `.worktrees/t59` (`feat/t59-towing-alloc`) | merged and clean, but files changed in the last 2 h (their merge tails); remove in a later run |
| `.worktrees/polish` (`feat/polish`), `.worktrees/t-scorpion` (`feat/scorpion`) | merged and clean, but files changed in the last 2 h; remove in a later run (then also `git branch -d` and `git push origin --delete` for both) |
| `.worktrees/t89` (`feat/t89-oneplus-perf`) | 1 commit not in `origin/main`; open work |
| `.claude/worktrees/agent-a414d8266dee16763` (`worktree-agent-a414d8266dee16763`) | untracked `shots/` (not committed); the owner decides if it can go |
| `.claude/worktrees/agent-a928ea201d658813c` (`feat/tank-models`), `agent-ad59eb5624beb9c14` (`feat/small-island`) | untracked `.superpowers/` (not committed); branches merged. If the owner confirms the untracked files are copies or worthless, these two can be removed too (about 0.46 GB), with `origin/feat/tank-models` and `origin/feat/small-island` |
| `/private/tmp/.../scratchpad/ci-main` | a coordinator scratch worktree outside the repository, changed in the last 2 h; not in scope |
| `main` | always |

After running: `git worktree prune`, `git worktree remove /private/tmp/tidy-main`, then `du -sh .worktrees .claude/worktrees` (now 16 GB and 2.5 GB). Expected freed: about 11.9 GB.
