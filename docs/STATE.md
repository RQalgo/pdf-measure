# Where things stand

Updated 2026-12-22, after round 6. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Stable: https://rqalgo.github.io/pdf-measure/ from `main`. Dev: https://rqalgo.github.io/pdf-measure/dev/ from `dev`, with a DEV label.
- Rounds 1 to 4 (tasks 0 to 24) are on `main` and `dev`. Round 5 (tasks 25 and 26) is on `dev` only: cleaner screen (#32), pipe size column (#33).
- 690 unit tests and 676 browser tests pass. The real-drawing acceptance test passed on 2026-12-22.
- Round 6 (task 27) is on `dev` only: pipe sizes for drawings that label with leaders. Checked on four real drawings; C and D are private like A and B.
- Save files from `dev` are version 2 (sizes set by hand). `main` refuses them until `dev` is merged.

## Next round

No list yet. All work goes to `dev`; the user says when `dev` is merged into `main` (docs/WORKFLOW.md, "Dev and stable").

## Later (in docs/PLAN.md, "Planned for later")

Pipe sizes, next steps (inches, scans, more drawings to tune on, length per size); one-click route selection (vector PDFs first), then one-click tees; speed.

## Housekeeping

- Merged branches are deleted by GitHub automatically. The ruleset "Keep dev" protects `dev` from that. The old merged branches are gone.
- Some old commits hold details from the real drawings that were replaced before merging (in round 5: a few label texts, on the first version of the branch of #33). Deleting the branches did not remove them: they can still be reached through the merged pull requests. Only GitHub Support can remove them.
- Publishing needs two repository settings: Pages source "GitHub Actions", and `dev` allowed in the `github-pages` environment. Until `dev` is first merged into `main`, the workflow is on `dev` only, so a direct change to `main` is published by the next push to `dev`.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat for the final test of a round. Since round 4 the kit finds the scale button in the breakdown by its label (it is an icon) and checks the exported CSV; use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
