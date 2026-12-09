# AGENTS.md

Instructions for every agent working on Team Tanky. The full version is the wiki page [Way of working](https://git.home.mycreativity.nl/mycreativity/team-tanky/wiki/Way-of-Working); read it before your first task.

## Where everything is

| What | Where |
|---|---|
| Tasks (source of truth) | Forgejo issues: https://git.home.mycreativity.nl/mycreativity/team-tanky/issues |
| Epics | Milestones: https://git.home.mycreativity.nl/mycreativity/team-tanky/milestones |
| Board | https://git.home.mycreativity.nl/mycreativity/team-tanky/projects (Team Tanky) |
| Documentation | Wiki: https://git.home.mycreativity.nl/mycreativity/team-tanky/wiki (clone `ssh://git@git.home.mycreativity.nl:2222/mycreativity/team-tanky.wiki.git`) |
| What the game is now | Wiki page `Game-Overview` |
| Run, test, deploy | `README.md` in this repository |
| API | `https://git.home.mycreativity.nl/api/v1/repos/mycreativity/team-tanky`, token in `~/.config/forgejo/claude-token` (never print it) |

GitHub (`github.com/mycreativity/team-tanky`) is a read-only mirror. Its issues are turned off.

## Rules

1. **Every task is an issue first.** That includes ad-hoc requests the owner makes in a chat. Create it with `tools/forgejo/issue.sh "<title>" <body.md> "<labels>"` before you change anything, then give the owner the number. The only exception is a question or a read-only investigation.
2. **An issue has** a story, a scope, testable acceptance criteria and its dependencies. It gets one `model:` label, one `status:` label, area labels, and `priority: high` or `priority: low` only when the owner says so. Put it in the matching epic (milestone). Work that is too big becomes several issues; each says "Part of #N".
3. **Keep the labels current; the board follows them** within 5 minutes (`tools/forgejo/board-sync.sql`, cron on jarvis). Use `status: queued`, then `status: in progress` when you start, then `status: review`, and close the issue with the merge commit when the work is live. Never edit the board itself.
4. **Pick up work in this order:** `priority: high` first, then `status: queued` issues whose dependencies are closed, lowest number first.
5. **Never skip a spec item without asking the owner.**
6. **Several agents work at the same time.** Work in your own worktree (`.worktrees/tNN`, branch `feat/tNN-<name>`). Never remove another worktree, reset someone else's branch or force-push.
7. **Every push to `main` deploys.** Run `npm test` first; after the push, check that `https://team-tanky.home.mycreativity.nl/version.txt` shows the new hash.
8. **Docs go in the wiki**, not in this repository. Specs, plans, task files, research, reviews and measurements are wiki pages. Name a page by its kind: `Spec-`, `Plan-`, `Stories-<group>-`, `Polish-`, `Art-`, `Research-`, `Review-`. A page that is no longer true gets a banner at the top that says what replaced it.
    - Until #86 is done, `docs/` and some design files still exist in this repository. Do not add new docs there. If you change one that is already there, make the same change in its wiki page (the first line of each wiki page names its file).
9. **Language:** the owner talks with Claude in Dutch. Everything written down is in English: code, names, commits, issues, wiki pages.
10. **Standing decisions** (detail in Way of working):
    - build at high detail on the laptop first, then optimise for phones without visible loss;
    - never rebuild levels (`levels/*/build.py`) or overwrite exported level files;
    - no build step and no new dependencies;
    - use individual agents (builder and reviewer), not workflows.
