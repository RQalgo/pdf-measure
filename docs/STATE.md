# Where things stand

Updated 2026-12-27. **Read this first in a new chat, with [WORKFLOW.md](WORKFLOW.md).** Read the others only where the task needs them:

| File | For |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | how PDF Measure is built: before changing its code |
| [ISOMETRIC.md](ISOMETRIC.md) | Isometric gen and the pipe list: before changing either |
| [PLAN.md](PLAN.md) | scope, what comes later, decisions and why: before proposing something new |
| [GUIDE.md](GUIDE.md) | the user guide: when something the user sees changes |
| [HISTORY.md](HISTORY.md), `docs-backup/` | the past. Not needed for work |

## Now

- Stable: https://rqalgo.github.io/pdf-measure/ from `main`. Dev: https://rqalgo.github.io/pdf-measure/dev/ from `dev`, with a DEV label.
- `main` has rounds 1 to 13. `dev` also has round 14, auto-trace, **on trial**.
- 1035 unit tests and 806 browser tests. The acceptance test on real drawings passed on 2026-12-27 with the kit of round 13.
- Save files: PDF Measure version 2 with a DN, else 1. Isometric gen version 2, and it opens version 1.

## Next

1. **Auto-trace.** The user traces 3 to 5 varied drawings as usual, each system to all its ends, and adds the PDFs and save files to the project's files. Then run `tools/compare` (WORKFLOW.md, "Reference drawings"), put one or two aside as the exam, and improve on the others.
   After that auto-trace proposes routes in a save file and the user corrects them. Useful to ask for each miss: which drawing, Safe or Aggressive, and where.
2. An independent review of `js/auto` once it has settled. Release when the user says so.
3. Split `js/iso/ui/stage.js` when that screen is next changed, not before.

Open question to the user: one pipe on a screenshot had no length. A pipe of exactly 0 m is fixed; if it comes back, ask for the saved sheet file.

## Known gaps

Auto-trace:

- on a scan it is less exact, knows no chambers and mixes up pipes that lie close together;
- two thin single-line pipes at most 16 pt apart, with ends that line up and no branches, are taken for the walls of one pipe;
- unfilled pipes of two walls with many fittings or in tight bundles are often followed only to the next fitting;
- where a pipe ends right on another that only passes at a different height, it is joined to it: a plan doesn't say otherwise;
- hatching in a pipe's own colour, or a click on hatching beside the pipe under it, can give wrong lines;
- on a very dense sheet the first click takes about 10 s, unless its pipes are filled;
- on filled pipes: pump branches of fittings only are left out; a pipe that drops onto another is followed along that one or stops; one hidden for a long way may end there; clicking where another pipe covers it traces that other pipe.

Isometric gen:

- a riser joined straight onto another riser gets no automatic length;
- a route taken off and joined again is listed last, which can change the numbers of the points;
- removing a floor or changing a level can turn a riser round; a tee on it may then change its kind;
- very large tanks or pump sets on short pipes can lie on each other in the automatic drawing (drag them apart); a pipe that crosses a manifold gets no gap;
- the arrows for pulling don't keep clear of tanks and labels; a double click on a label doesn't pick up the point under it;
- the pipe list can't hold sets of pumps, tank sizes or the title block; the save file does.

Both pages: the recovery copy lacks a route still being traced and the last 2 s before a crash.

Tests: "a dense drawing is let go after a while" (viewer.test.mjs) and "a dark pipe stays visible" (trace.test.mjs) fail now and then. Run them again before believing it.

## Housekeeping

- Merged branches are deleted by GitHub. The ruleset "Keep dev" protects `dev` from that.
- Publishing needs two repository settings: Pages source "GitHub Actions", and `dev` allowed in the `github-pages` environment.
- Some old commits hold a few label texts of a real drawing, replaced before merging (first version of the branch of #33). They can still be reached through merged pull requests; only GitHub Support can remove them.

## Real-drawing acceptance test

Outside the repo: Drawing A, Drawing B and the kit (`accept.mjs`, `A-grid.json`) are in the project's files or attached to the chat. The kit must be the one of round 13, which reads the exported Excel file. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
