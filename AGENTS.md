# AGENTS.md

Instructions for every agent working on Wolfram Valley. The full version is the wiki page [Way of working](https://git.home.mycreativity.nl/mycreativity/team-tanky/wiki/Way-of-Working); read it before your first task.

**The game was called Team Tanky until 23 December 2026 (#473).** Write Wolfram Valley in everything new. The old name still works where branches from before need it: `window.tanky`, `tankyJourney`, `tankyHost`, the old address. It stays in the name of the repository on Forgejo (the owner still has to rename it there, #476; use `mycreativity/team-tanky` until then, and after it that address redirects), the FigCraft file, the test database (`tanky-pgtest`, `tanky_test`), the local folder `~/team-tanky` and the exported levels. A new storage key starts with `wolfram.`; an old `tanky.` key is copied once (index.html).

## Where everything is

| What | Where |
|---|---|
| Tasks (source of truth) | Forgejo issues: https://git.home.mycreativity.nl/mycreativity/team-tanky/issues |
| Epics | Milestones: https://git.home.mycreativity.nl/mycreativity/team-tanky/milestones |
| Open issues per status | [queued](https://git.home.mycreativity.nl/mycreativity/team-tanky/issues?state=open&labels=197) · [in progress](https://git.home.mycreativity.nl/mycreativity/team-tanky/issues?state=open&labels=198) · [review](https://git.home.mycreativity.nl/mycreativity/team-tanky/issues?state=open&labels=199) |
| Documentation | Wiki: https://git.home.mycreativity.nl/mycreativity/team-tanky/wiki (clone `ssh://git@git.home.mycreativity.nl:2222/mycreativity/team-tanky.wiki.git`) |
| What the game is now | Wiki page `Game-Overview` |
| Run, test, deploy | `README.md` in this repository |
| API | `https://git.home.mycreativity.nl/api/v1/repos/mycreativity/team-tanky`, token in `~/.config/forgejo/claude-token` (never print it) |
| Forgejo MCP | The `forgejo` MCP server (user scope, every project): repo, issue, label, PR, branch and file tools for this instance (no wiki, board or job-log tools). Setup and re-install: wiki.home.mycreativity.nl, page `agents` (Access). `tools/forgejo/issue.sh` still works |

GitHub (`github.com/mycreativity/wolfram-valley`) is a read-only mirror. Its issues are turned off.

## Rules

1. **Every task is an issue first.** That includes ad-hoc requests the owner makes in a chat. Create it with `tools/forgejo/issue.sh "<title>" <body.md> "<labels>"` before you change anything, then give the owner the number. The only exception is a question or a read-only investigation.
2. **An issue has** a story, a scope, testable acceptance criteria and its dependencies. It gets one `model:` label, one `status:` label, area labels, and `priority: high` or `priority: low` only when the owner says so. Put it in the matching epic (milestone). Work that is too big becomes several issues; each says "Part of #N".
3. **Keep the labels current: they are the only place that says where a task stands.** Use `status: queued`, then `status: in progress` when you start, then `status: review`, and close the issue with the merge commit when the work is live. There is no project board (removed in #215); do not make one.
4. **Pick up work in this order:** `priority: high` first, then `status: queued` issues whose dependencies are closed, lowest number first.
5. **Never skip a spec item without asking the owner.**
6. **Several agents work at the same time.** Work in your own worktree (`.worktrees/tNN`, branch `feat/tNN-<name>`). Never remove another worktree, reset someone else's branch or force-push.
7. **Every push to `main` deploys; CI runs only there.** A push to a feature branch starts no CI run, because the one runner on jarvis takes ~15 minutes per run and several agents push at once (#185). So:
   - while working, run only the tests the change touches: `node --test tests/<name>.test.js`;
   - the server tests need the local PostgreSQL container (README, Tests; `podman start tanky-pgtest`);
   - run the full `npm test` once, on the merged result in your worktree, right before you push `main`;
   - merge several finished branches together when you can, so one run covers them;
   - after the push, check that `https://wolfram-valley.home.mycreativity.nl/version.txt` shows the new hash (a newer push to `main` cancels the older run; the newest push's own run deploys it; if that deploy failed, `deploy.yml` catches up every 12 hours, or ask the owner to run it by hand).
8. **Docs go in the wiki**, not in this repository. Specs, plans, task files, research, reviews and measurements are wiki pages. Name a page by its kind: `Spec-`, `Plan-`, `Stories-<group>-`, `Polish-`, `Art-`, `Research-`, `Review-`. A page that is no longer true gets a banner at the top that says what replaced it.
9. **Language:** the owner talks with Claude in Dutch. Everything written down is in English: code, names, commits, issues, wiki pages.
10. **Stop only your own processes.** Kill a process you started by its PID (`node server/main.js & pid=$!` … `kill $pid`) or by its port (`lsof -ti:8142 | xargs kill`). Never use `pkill`/`killall` with a broad pattern, and never put an option after the pattern: on macOS `pkill -f "node server/main.js" -n` reads `-n` as a second pattern and killed every VS Code window (#153).
11. **Standing decisions** (detail in Way of working):
    - build at high detail on the laptop first, then optimise for phones in the same task, before it goes live (rule 12);
    - never rebuild levels (`levels/*/build.py`) or overwrite exported level files;
    - levels are fair, but not symmetric: each side plays a little differently, nothing is a mirrored or turned copy, and measuring shows that it is fair (#388);
    - no build step and no new dependencies; exceptions: native Capacitor plugins in `app/package.json` for signing in (#181) and for links, sharing and notifications (#389), and the PostgreSQL client `pg` (#333);
    - the server keeps its data in PostgreSQL only, never in files (#333);
    - use individual agents (builder and reviewer), not workflows.
    - FigCraft is always leading for design: rule 13.
12. **Fast on phones, with high quality; when the two clash, fast wins.** A hard rule of the owner (22 December 2026) for everything we do: art, effects, levels, game rules, screens, sound and server.
    - **The floor:** 30 frames a second on the owner's iPhone 16 and OnePlus 7, also in the busiest moment the change brings (a full fight, the biggest blast, the widest zoom). Nothing goes live below it.
    - **Measure before and after** on phone settings (`medium` and `low` preset, 844 x 390, the same scene) and put both in the issue: frame time, draw calls and triangles; for new files also the download and the memory; for game rules and the server the time per step and the bytes per second.
    - **Say what you measured on.** The laptop in phone emulation is not a phone. With a phone attached, use `tools/phone/`.
    - **Slower? Fix it in the same issue,** not in a later one. First drop what a small screen cannot show anyway. If that is not enough, give up looks on the phone presets until it is fast; no need to ask. Say in the issue what was given up, with a before and after picture. The `high` preset (laptop) keeps its look.
13. **FigCraft first, for every UX change.** A hard rule of the owner (21 and 22 December 2026, #344, #409). FigCraft is leading: the game never runs ahead of the design.
    - **How:** the skill `figcraft-design` (`.claude/skills/figcraft-design/SKILL.md`): one script per issue, the screen codes, and merging. Read it before you touch `art/brand-v2`; git cannot merge the `.figcraft` file.
    - **What counts:** every screen, button, icon, text, marker, message and gesture a player sees or uses, in the battle as much as in the hangar; also a small one, a fix, and one the owner asks for in a chat. Also what disappears: remove it from the design first.
    - **The order:** (1) change the design in `art/brand-v2` (the `.figcraft` file, the picture in `art/brand-v2/screens/`, the note on the wiki's screens page) and commit it; (2) show the owner the picture and wait for approval when it is a new screen or a new way of working; (3) only then change the game.
    - **Every commit that touches the interface says so** on a line of its own: `Design: <hash of the design commit>`, or `Design: none, <reason>` when a player sees no difference. `npm test` fails without it (`tools/design_first.mjs`, which lists the files). Never write `none` to skip the design.
    - **A game rule that changes a screen** (a unit, a price, a maximum, a match time) changes the design in the same issue.
    - **Reviewers compare** the game's screenshot with the design's picture; a difference goes back to the builder.
