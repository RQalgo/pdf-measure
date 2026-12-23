# Where things stand

Updated 2026-12-23, after round 10, ready for round 11. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Stable: https://rqalgo.github.io/pdf-measure/ from `main`. Dev: https://rqalgo.github.io/pdf-measure/dev/ from `dev`, with a DEV label.
- Rounds 1 to 8 are on `main` and `dev` (last release 2026-12-23, #38). Rounds 9 and 10 (Isometric gen) are on `dev` only.
- Round 9: the export as a pipe list (#40), the model and page of Isometric gen (#43).
- Round 10: the user's list of 15 points (#45: floor levels and automatic riser lengths, both ends of a route, eyes, Unassigned, table along a path,
  splitting, moving joined ends, flow arrows, choosing which routes to send) and the save file, movable labels and gaps where pipes cross (#46).
  Both parts had an independent review; what it found is fixed. Both private examples give their expected tables.
- 865 unit tests and 720 browser tests pass. The real-drawing acceptance test passed on 2026-12-23, with the updated kit (it now goes through the route picker).
- PDF Measure's save files with a DN are version 2, files without one stay version 1; both sites open both. Isometric gen has a save file of its own, version 1.

## Next

**Round 11** (task 35), started by the user in a new chat, together with small changes from trying round 10 on dev. The user picked how single pipes are
edited: **on the sheet itself, by pulling** (2026-12-23). Drawing new routes is the same tool. The design and the points to settle with the user before coding
are in `docs/ISOMETRIC.md`, section 7; the link to the picture of it is in the project document `claude/round-11-pipe-editing.md`. The model actions for single
pipes are still there and tested (`model-edit.js`), only the page no longer offers them.

Known gaps:

- a riser joined straight onto another riser, with no route between, gets no automatic length;
- a route that is taken off and joined again is listed last, which can change the numbers of the points;
- removing a floor can turn a loaded riser that ran against the floor order.

`docs/ISOMETRIC.md` describes the page. The rows and expected tables of the private examples are in the
project document `claude/isometric-examples.md` (read it with the project tool; never copy it here).

All work goes to `dev`; the user says when `dev` is merged into `main` (docs/WORKFLOW.md, "Dev and stable").

## Later (in docs/PLAN.md, "Planned for later")

Round 11 of Isometric gen comes first. Then: two-pipe systems (supply and return side by side); reading pipe sizes from the drawing (parked); one-click route selection (vector PDFs first), then one-click tees; speed; an Excel file with a summary sheet.

## Housekeeping

- Merged branches are deleted by GitHub automatically. The ruleset "Keep dev" protects `dev` from that. The old merged branches are gone.
- Some old commits hold details from the real drawings that were replaced before merging (in round 5: a few label texts, on the first version of the branch of #33). Deleting the branches did not remove them: they can still be reached through the merged pull requests. Only GitHub Support can remove them.
- Publishing needs two repository settings: Pages source "GitHub Actions", and `dev` allowed in the `github-pages` environment.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat, or keeps them in the project, for the final test of a round. The kit in the project files is the current one since round 10: it goes through the route picker. Since round 7 the kit also checks the DN field. Since round 4 the kit finds the scale button in the breakdown by its label (it is an icon) and checks the exported CSV; use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
