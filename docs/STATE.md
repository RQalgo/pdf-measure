# Where things stand

Updated 2026-12-21, after round 2. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Live at https://rqalgo.github.io/pdf-measure/ from `main`.
- Round 1 (tasks 0 to 12) and round 2 (tasks 13 to 18) are merged. Last change: route breakdown (#24) and the plan update (#25).
- On `main`: 600 unit tests and 641 browser tests pass. The real-drawing acceptance test passed on 2026-12-21.

## Next round (decided, not built)

1. **Tee (straight) says the branch side.** The breakdown reads "tee (straight), branch left" or "branch right", as seen in the direction of travel. User: yes (2026-12-21).
2. **Quick measurements keep the page scale.** No own scale for them. User: no (2026-12-21). Nothing to build; the guide already says so.
3. More changes from the user may come with the round's list.

## Later (in docs/PLAN.md, "Planned for later")

Pipe sizes from the labels next to pipes; one-click route selection; CSV export.

## Housekeeping

- The build environment can't delete branches on GitHub. About 25 merged branches remain. The user can turn on Settings, General, "Automatically delete head branches" and delete the existing ones by hand.
- Some old branch commits hold details from the real drawings that were replaced before merging. Deleting those branches removes them from view.
- Row buttons in the route list are 22 px since #24, so that names keep at least 14 characters at 1280x720.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat for the final test of a round. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
