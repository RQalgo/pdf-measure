# Where things stand

Updated 2026-12-22, during round 4. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Live at https://rqalgo.github.io/pdf-measure/ from `main`.
- Rounds 1 to 3 (tasks 0 to 20) are merged. Last changes: tee direction (#27) and panel and help (#28).
- After round 3: 614 unit tests and 648 browser tests pass. The real-drawing acceptance test passed on 2026-12-21.

## Round 4 (in progress)

- Task 21, tee count at a corner made of two close points: merged (#29), reviewed. What is left is under Known limits in docs/PLAN.md.
- Task 22, readable breakdown and detailed Export: examples are with the user. No code before they choose. CSV is not part of it.
- The complete suite and the real-drawing test run once, after task 22.

## Later (in docs/PLAN.md, "Planned for later")

Pipe sizes from the labels next to pipes; one-click route selection (vector PDFs first), then one-click tees; CSV export; speed.

## Housekeeping

- The build environment can't delete branches on GitHub. About 25 merged branches remain. The user can turn on Settings, General, "Automatically delete head branches" and delete the existing ones by hand.
- Some old branch commits hold details from the real drawings that were replaced before merging. Deleting those branches removes them from view.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat for the final test of a round. Since round 3 the kit opens a route's scale from the route's breakdown (the row has no scale button); use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
