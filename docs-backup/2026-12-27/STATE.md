# Where things stand

Updated 2026-12-25, third part of round 14. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Stable: https://rqalgo.github.io/pdf-measure/ from `main`. Dev: https://rqalgo.github.io/pdf-measure/dev/ from `dev`, with a DEV label.
- Rounds 1 to 13 are on `main` and `dev` (last release 2026-12-25).
- Round 9: the export as a pipe list (#40), the model and page of Isometric gen (#43).
- Round 10: the user's list of 15 points (#45: floor levels and automatic riser lengths, both ends of a route, eyes, Unassigned, table along a path,
  splitting, moving joined ends, flow arrows, choosing which routes to send) and the save file, movable labels and gaps where pipes cross (#46).
  Both parts had an independent review; what it found is fixed. Both private examples give their expected tables.
- Round 11: the user's 18 points and the pulling of pipes (#49, #50, #51; what each holds is in PLAN.md). Checked by the lead. Both private examples give their
  expected tables, with the riser's row showing one bend more and the row before it one less (the user's choice, see the decisions).
- Round 12: the user's list (#53, #54; what each holds is in PLAN.md). Checked by the lead; both private examples give their expected tables.
- Round 13: Excel files instead of CSV (#58) and the recovery copy (#59). Each had an independent review; what it found is fixed. Both private examples give their expected tables, also through a workbook and back.
- Round 14, on `dev` only: auto-trace, one button, Safe or Aggressive (ARCHITECTURE.md, "Auto-trace"). Checked by the lead, no independent review yet.
  Improved on two more real drawings with coloured, filled pipes (Drawings C and D, private like A and B), then with invented networks: it tells pipes of one line from pipes of two walls. The three methods became one.
  `tools/compare` scores it against routes the user traced (WORKFLOW.md, "Reference drawings"). Deleting many routes with the trash button no longer waits between clicks.
- 1035 unit tests and 806 browser tests pass (one or two of them now and then don't, see the known gaps). The real-drawing acceptance test passed on 2026-12-25 with the kit of round 13.
- PDF Measure's save files with a DN are version 2, files without one stay version 1; both sites open both. Isometric gen has a save file of its own, version 2 since round 11; it opens version 1.

## Next

Round 14, auto-trace, is on `dev` and on trial. The user traces 3 to 5 varied drawings as usual, each system to all its ends, and adds the PDFs and save files to the project's files. Then:
run `tools/compare`, put one or two of the drawings aside as the exam, improve on the others. After that auto-trace proposes routes in a save file and the user corrects them.
An independent review of js/auto once it has settled, and release when the user says so.
Useful to ask for each miss: which drawing, Safe or Aggressive, and where.
Not to be suggested again: updating a sheet from PDF Measure (turned down), smoother panning (parked). A downloaded workbook opens fine in the user's Excel (2026-12-25).

Open question to the user: one pipe on a screenshot had no length. Only a pipe of exactly 0 m could be drawn without one, which is fixed; if it comes back,
ask for the saved sheet file.

Known gaps of auto-trace:

- on a scan it is less exact, knows no chambers and mixes up pipes that lie close together;
- two pipes drawn as thin single lines at most 16 pt apart, with ends that line up and no branches, look just like the walls of one pipe and are taken for it;
- pipes of two walls without filling, with many fittings or in tight bundles, are often followed only as far as the next fitting; it then stops at an unclear spot;
- where a pipe ends right on another that only passes at a different height, it is joined to it: a plan doesn't say otherwise;
- hatching in a pipe's own colour, or a click on hatching beside the pipe under it, can give wrong lines;
- on a very dense sheet the first click takes about 10 s, unless its pipes are filled;
- on filled pipes: pump branches made up of fittings only, with no straight piece of pipe, are left out; where a pipe drops down right on top of another it is followed along that one or stops;
  a pipe hidden under another service for a long way may end there; clicking where another pipe covers it traces that other pipe.

Known gaps:

- a riser joined straight onto another riser, with no route between, gets no automatic length;
- a route that is taken off and joined again is listed last, which can change the numbers of the points;
- removing a floor, or changing a level, can turn a riser round; a tee on it may then change between straight and branch;
- very large tanks or sets of pumps on short pipes can lie on each other in the automatic drawing (drag them apart); a pipe that crosses a manifold gets no gap;
- the arrows for pulling keep clear of pipes and each other, not of tanks and labels;
- a double click on a label doesn't pick up the point under it, because labels come first;
- panning PDF Measure with about 100 routes on a page takes about 58 ms a step (9 ms without); parked, see PLAN.md, "Planned for later", 5;
- the pipe list can't hold sets of pumps, tank sizes or the title block; the save file does;
- the browser test "a dense drawing is let go after a while" (viewer.test.mjs) fails now and then, on the code of round 12 as well: it compares two pictures of a dense sheet bit by bit
  and sometimes finds a small difference. Not looked into yet; run it again before believing it. "a dark pipe stays visible" (trace.test.mjs) did the same once;
- the recovery copy lacks a route still being traced and the last 2 s before a crash; a page left on purpose with unsaved work is offered too.

`docs/ISOMETRIC.md` describes the page. The rows and expected tables of the private examples are in the
project document `claude/isometric-examples.md` (read it with the project tool; never copy it here).

All work goes to `dev`; the user says when `dev` is merged into `main` (docs/WORKFLOW.md, "Dev and stable").

## Later (in docs/PLAN.md, "Planned for later")

Two-pipe systems (supply and return side by side); reading pipe sizes from the drawing (parked); one-click tees, once auto-trace is settled; speed; smoother panning (parked).

## Housekeeping

- Merged branches are deleted by GitHub automatically. The ruleset "Keep dev" protects `dev` from that. The old merged branches are gone.
- Some old commits hold details from the real drawings that were replaced before merging (in round 5: a few label texts, on the first version of the branch of #33). Deleting the branches did not remove them: they can still be reached through the merged pull requests. Only GitHub Support can remove them.
- Publishing needs two repository settings: Pages source "GitHub Actions", and `dev` allowed in the `github-pages` environment.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat, or keeps them in the project, for the final test of a round. The kit in the project files must be the one of round 13: it reads the exported Excel file and loads it in Isometric gen. Since round 7 the kit also checks the DN field. Since round 4 the kit finds the scale button in the breakdown by its label (it is an icon) and checks the exported list; use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
