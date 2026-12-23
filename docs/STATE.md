# Where things stand

Updated 2026-12-23, end of round 9. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Stable: https://rqalgo.github.io/pdf-measure/ from `main`. Dev: https://rqalgo.github.io/pdf-measure/dev/ from `dev`, with a DEV label.
- Rounds 1 to 8 are on `main` and `dev` (last release 2026-12-23, #38).
- Reading pipe sizes from the drawing (#33, #34) was taken out again in round 7 and is parked; docs/PLAN.md says where the code is.
- Round 9 is Isometric gen: the export as a pipe list (task 30, #40), the model and the page (tasks 31 and 32, #43). Both private
  examples give their expected tables.
- 765 unit tests and 694+ browser tests pass. The real-drawing acceptance test passed on 2026-12-23, with the updated kit (it also opens Isometric gen).
- Save files with a DN are version 2, files without one stay version 1. Both sites open both.

## Next

**The user tries Isometric gen on dev.** Then **round 10** (tasks 33 and 34):

- a save file of its own, with title, footer, floors and positions;
- custom sections: drawing new routes;
- dragging labels, gaps where pipes cross.

`docs/ISOMETRIC.md` describes the page; sections 6 and 7 are the later parts. The rows and expected tables of the private examples are in the
project document `claude/isometric-examples.md` (read it with the project tool; never copy it here).

All work goes to `dev`; the user says when `dev` is merged into `main` (docs/WORKFLOW.md, "Dev and stable").

## Later (in docs/PLAN.md, "Planned for later")

Round 10 of Isometric gen (saving, custom sections, fine adjustment) comes first. Then: reading pipe sizes from the drawing (parked); one-click route selection (vector PDFs first), then one-click tees; speed; an Excel file with a summary sheet.

## Housekeeping

- Merged branches are deleted by GitHub automatically. The ruleset "Keep dev" protects `dev` from that. The old merged branches are gone.
- Some old commits hold details from the real drawings that were replaced before merging (in round 5: a few label texts, on the first version of the branch of #33). Deleting the branches did not remove them: they can still be reached through the merged pull requests. Only GitHub Support can remove them.
- Publishing needs two repository settings: Pages source "GitHub Actions", and `dev` allowed in the `github-pages` environment.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat, or keeps them in the project, for the final test of a round. Since round 7 the kit also checks the DN field. Since round 4 the kit finds the scale button in the breakdown by its label (it is an icon) and checks the exported CSV; use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
