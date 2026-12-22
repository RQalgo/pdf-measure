# Where things stand

Updated 2026-12-22, after round 4. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Live at https://rqalgo.github.io/pdf-measure/ from `main`.
- Rounds 1 to 4 (tasks 0 to 24) are merged. Last changes: tee count (#29); breakdown table, CSV export and joined corners (#30).
- After round 4: 640 unit tests and 654 browser tests pass. The real-drawing acceptance test passed on 2026-12-22.

## Next round

Nothing decided yet. The user wants the bigger planned changes kept off the live site until approved, with a stable and a dev version both online. A `dev` branch
published under `/dev/` was proposed; it is not set up.

## Later (in docs/PLAN.md, "Planned for later")

Pipe sizes from the labels next to pipes; one-click route selection (vector PDFs first), then one-click tees; speed.

## Housekeeping

- The build environment can't delete branches on GitHub. About 25 merged branches remain. The user can turn on Settings, General, "Automatically delete head branches" and delete the existing ones by hand.
- Some old branch commits hold details from the real drawings that were replaced before merging. Deleting those branches removes them from view.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat for the final test of a round. Since round 4 the kit finds the scale button in the breakdown by its label (it is an icon) and checks the exported CSV; use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
