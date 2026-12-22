# Where things stand

Updated 2026-12-23, after round 8, with the plan for rounds 9 to 11. Read this first in a new chat, with `docs/WORKFLOW.md`.

## Done

- Stable: https://rqalgo.github.io/pdf-measure/ from `main`. Dev: https://rqalgo.github.io/pdf-measure/dev/ from `dev`, with a DEV label.
- Rounds 1 to 4 (tasks 0 to 24) are on `main` and `dev`. On `dev` only: the cleaner screen of round 5 (#32), the DN field of round 7 (#35) and its faster input of round 8 (#36).
- Reading pipe sizes from the drawing (#33, #34) was taken out again in round 7 and is parked; docs/PLAN.md says where the code is.
- 648 unit tests and 666 browser tests pass. The real-drawing acceptance test passed on 2026-12-22.
- Save files with a DN are version 2, which `main` refuses until `dev` is merged. Files without one open in both.

## Next round

**Round 9: tasks 30 and 31, the first part of Isometric gen.** The user may call it round 8; that number was already used for the faster DN input.

The plan is approved and all its questions are answered. Read `docs/ISOMETRIC.md` in full: sections 1 to 5, 8 and 9 are this round, 6 and 7 are later ones.

1. Show the user a sketch of the Isometric gen screen (where the import, floor names, totals and switches sit beside the sheet) and get a yes. The sheet itself is settled.
2. Task 30, the pipe list, as one pull request with an Opus review. Then task 31, the page, as a second one.
3. Update the acceptance kit for the new CSV, run the full suite and the acceptance test, check the two private example sheets, and send the user the new kit.

The rows and expected tables of the private examples are in the project document `claude/isometric-examples.md` (read it with the project tool; never copy it here).

All work goes to `dev`; the user says when `dev` is merged into `main` (docs/WORKFLOW.md, "Dev and stable").

## Later (in docs/PLAN.md, "Planned for later")

Rounds 10 and 11 of Isometric gen (joining floors, editing, saving) come first. Then: reading pipe sizes from the drawing (parked); one-click route selection (vector PDFs first), then one-click tees; speed; an Excel file with a summary sheet.

## Housekeeping

- Merged branches are deleted by GitHub automatically. The ruleset "Keep dev" protects `dev` from that. The old merged branches are gone.
- Some old commits hold details from the real drawings that were replaced before merging (in round 5: a few label texts, on the first version of the branch of #33). Deleting the branches did not remove them: they can still be reached through the merged pull requests. Only GitHub Support can remove them.
- Publishing needs two repository settings: Pages source "GitHub Actions", and `dev` allowed in the `github-pages` environment. Until `dev` is first merged into `main`, the workflow is on `dev` only, so a direct change to `main` is published by the next push to `dev`.
- Row buttons in the route list are 22 px since #24. Since #28 a row has three (rename, breakdown, delete); a route's own scale is set from its breakdown.

## Real-drawing acceptance test

Kept outside the repo. The user attaches Drawing A, Drawing B and the acceptance kit (`accept.mjs`, `A-grid.json`) to the chat, or keeps them in the project, for the final test of a round. Since round 7 the kit also checks the DN field. Since round 4 the kit finds the scale button in the breakdown by its label (it is an icon) and checks the exported CSV; use the updated kit. Run it from the repo root:

```
REAL_DIR=<folder with A.pdf, B.pdf, A-grid.json> node <path>/accept.mjs .
```
