---
name: figcraft-design
description: Use when changing Wolfram Valley's FigCraft design (art/brand-v2, the .figcraft file, a picture in art/brand-v2/screens, a J-code such as J08ab), before any UX change in the game (AGENTS.md rule 13), when a merge conflicts on team-tanky-brand-v2.figcraft or prototype.html, or when two branches or laptops change the design at the same time.
---

# Change the FigCraft design

The design is one binary file, `art/brand-v2/figcraft/team-tanky-brand-v2.figcraft`. Git cannot merge it. So **every change is a script, one per issue, that can run again on somebody else's version of the file.** The script is the change; the file is its result.

**Never run `art/brand-v2/build.mjs`.** It writes the whole file anew from an early state: 8552 layers became 2193 and all journey screens were gone.
**Never save the file from the FigCraft app.** A change made by hand is lost at the next merge. Look in the app at a copy.

## Order of work

1. Issue and worktree (AGENTS.md). `git fetch`, and start from the file on `origin/main`.
2. New screen? Take the next free code and write it in the issue **before** you draw. Another branch may hold a code you cannot see in the file, so look in all three places: the file (`info`, below), the wiki page [Spec-2026-12-17-player-journey-screens](https://git.home.mycreativity.nl/mycreativity/wolfram-valley/wiki/Spec-2026-12-17-player-journey-screens), and the open issues. J08ad to J08ag belong to #437.
3. Copy [template.py](template.py) to `art/brand-v2/<name>_<issue>.py`. Change `OWN` and the part between the two `====` lines.
4. Try it on a copy (below) until the picture is right. **Read every picture.**
5. Run it on the real file, twice. The second run must give the same number of layers.
6. Commit the script, new pictures in `img/`, the `.figcraft`, `prototype.html` and `screens/*.jpg` together. Write the screen's note and picture link on the wiki page of step 2.
7. New screen or new way of working: show the owner the picture and **wait for approval**.
8. Only then the game. Its commits carry `Design: <hash of the commit of step 6>`.

```
F=/Applications/FigCraft.app/Contents/MacOS/figcraft-cli
D=art/brand-v2/figcraft/team-tanky-brand-v2.figcraft
git fetch && git show origin/main:$D > <scratch>/main.figcraft && $F info <scratch>/main.figcraft | grep -E 'nodes, 0|FRAME'   # codes in use on main, number of layers
$F commands                                           # every command one() can call
cp $D <scratch>/try.figcraft
python3 art/brand-v2/<name>_<issue>.py --file <scratch>/try.figcraft --out <scratch>/pictures --no-prototype
python3 art/brand-v2/<name>_<issue>.py                # the real file, all pictures and prototype.html
```

## What the script must do

- **Find layers by name, never by id.** Two branches give the same id to different layers.
- **A second run changes nothing more.** New frames: list them in `OWN`, they are removed first. A change inside an existing screen: set a value instead of adding to it, or remove your own layer by its name first.
- **Touch only what the issue is about.** Something that is on many screens (top bar, tile, button) you change in its master on the Components page.
- **No screen on top of another.** The template stops when one of `shown` overlaps; keep that check in your script.
- **Write the picture of every screen that looks different now,** also other people's: put them in `shown`.

Examples to read: new screens `condor_375.py`, masters `battle_410.py`, one part on many screens `plates_436.py`, another background `halls_400.py`.

## The screens

- 844 x 390 on the page "B · Forged · Screens". Check the smallest one too: 667 x 375.
- Name: `J08ab · Battle · what it shows`. J03 is the hangar, J08 the battle, J09 the end; the wiki page has the rest.
- No text under 12 px. Fonts are in `art/brand-v2/fonts` and must be installed: FigCraft draws a missing one in another font without an error. The template stops when one is missing.
- The note on a frame says what the player sees, what a tap does and what comes next, with the issue number.
- Backgrounds are real pictures of the game, 844 x 390 at 2x, as **JPEG** in `art/brand-v2/img/`.
- **Size.** 40 MB since #442 (it was 99 MB). `python3 art/brand-v2/shrink_figcraft.py` makes the PNGs in the file JPEG (opaque) or WebP (transparent), with as many pixels; run it last, before the commit; a second run changes nothing. Put new pictures in as JPEG or WebP. GitHub, our mirror, refuses a file from about 104 MB: above 80 MB, stop and tell the owner.

## Merging

Do this when `main` has another version of the design, also when git reports no conflict in your script:

```
git merge origin/main                                 # conflict on the .figcraft, often on prototype.html and screens/
git checkout --theirs -- <each conflicted file under art/brand-v2/figcraft and art/brand-v2/screens>
python3 art/brand-v2/<name>_<issue>.py                # your change again, on main's file; run it twice, the number of layers stays the same
python3 art/brand-v2/shrink_figcraft.py               # the PNGs your change brought, smaller
$F info $D | grep -E 'nodes,|FRAME'                   # main's new screens and yours are both there
git add art/brand-v2 && git commit
```

- `--theirs` is main's version **only** while you merge main into your branch. In a rebase it is the other way round: merge, do not rebase.
- More than one script on your branch: run them all, in the order of their issues.
- The script stops on a name it cannot find? Main changed that screen. Look at the new screen and repair the script; do not go back to your own file.
- Look at the pictures again. Main may have changed what is under your change.
- Two people took the same code? The one who merges last takes the next free one, in the script, the wiki and the issue.
