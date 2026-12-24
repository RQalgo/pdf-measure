# Where things stand

Updated 2026-12-24, after round 12. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Stable: https://rqalgo.github.io/pdf-measure/ from `main`. Dev: https://rqalgo.github.io/pdf-measure/dev/ from `dev`, with a DEV label.
- Rounds 1 to 8 are on `main` and `dev` (last release 2026-12-23, #38). Rounds 9 to 12 (Isometric gen, and the changes to PDF Measure of round 12) are on `dev` only.
- Round 9: the export as a pipe list (#40), the model and page of Isometric gen (#43).
- Round 10: the user's list of 15 points (#45: floor levels and automatic riser lengths, both ends of a route, eyes, Unassigned, table along a path,
  splitting, moving joined ends, flow arrows, choosing which routes to send) and the save file, movable labels and gaps where pipes cross (#46).
  Both parts had an independent review; what it found is fixed. Both private examples give their expected tables.
- Round 11: the user's 18 points and the pulling of pipes (#49, #50, #51; what each holds is in PLAN.md). Checked by the lead. Both private examples give their
  expected tables, with the riser's row showing one bend more and the row before it one less (the user's choice, see the decisions).
- Round 12: the user's list (#53, #54; what each holds is in PLAN.md). Checked by the lead; both private examples give their expected tables.
- 941 unit tests and 764 browser tests pass. The real-drawing acceptance test passed on 2026-12-24 with the kit of round 11, which needs no change.
- PDF Measure's save files with a DN are version 2, files without one stay version 1; both sites open both. Isometric gen has a save file of its own, version 2 since round 11; it opens version 1.

## Next

The user tries round 12 on dev and brings a list. Then, when the user says so, `dev` is released to `main` (rounds 9 to 12 together).

Open question to the user: one pipe on a screenshot had no length. Only a pipe of exactly 0 m could be drawn without one, which is fixed; if it comes back,
ask for the saved sheet file.

Known gaps:

- a riser joined straight onto another riser, with no route between, gets no automatic length;
- a route that is taken off and joined again is listed last, which can change the numbers of the points;
- removing a floor, or changing a level, can turn a riser round; a tee on it may then change between straight and branch;
- very large tanks or sets of pumps on short pipes can lie on each other in the automatic drawing (drag them apart); a pipe that crosses a manifold gets no gap;
- the arrows for pulling keep clear of pipes and each other, not of tanks and labels;
- a double click on a label doesn't pick up the point under it, because labels come first;
- panning PDF Measure with about 100 routes on a page takes about 58 ms a step (10 ms without): the overlay is redrawn at every step. Moving it as a whole while
  panning would solve it, and is the next thing to do for speed;
- the CSV can't hold sets of pumps, tank sizes or the title block; the save file does.

`docs/ISOMETRIC.md` describes the page. The rows and expected tables of the private examples are in the
project document `claude/isometric-examples.md` (read it with the project tool; never copy it here).

All work goes to `dev`; the user says when `dev` is merged into `main` (docs/WORKFLOW.md, "Dev and stable").

## Later (in docs/PLAN.md, "Planned for later")

Two-pipe systems (supply and return side by side); reading pipe sizes from the drawing (parked); one-click route selection (vector PDFs first), then one-click tees; speed; an Excel file with a summary sheet.

## Housekeeping

- Merged branches are deleted by GitHub automatically. The ruleset "Keep dev" protects `dev` from that. The old merged branches are gone.
- Some old commits hold details from the real drawings that were replaced before merging (in round 5: a few label texts, on the first version of the branch of #33). Deleting the branches did not remove them: they can still be reached through the merged pull requests. Only GitHub Support can remove them.
- Publishing needs two repository settings: Pages source "GitHub Actions", and `dev` allowed in the `github-pages` environment.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat, or keeps them in the project, for the final test of a round. The kit in the project files must be the one of round 11: it goes through the route picker and reads the table without "m". Since round 7 the kit also checks the DN field. Since round 4 the kit finds the scale button in the breakdown by its label (it is an icon) and checks the exported CSV; use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
