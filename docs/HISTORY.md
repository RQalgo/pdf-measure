# History

One line per round. Not needed for work on the app. The long version, with every task, dated decision and test result up to round 14, is in [docs-backup/2026-12-27](../docs-backup/2026-12-27/PLAN.md).

| Round | Date | What | PRs |
|---|---|---|---|
| 1 | 2026-12-16 | First version: viewer, scale, tracing, snapping, fittings, quick measure, save and load, split and merge | #1 to #14 |
| 2 | 2026-12-21 | One scale per page, automatic tees, routes of the whole file, export, breakdown | #19 to #24 |
| 3 | 2026-12-21 | Tee directions, totals, shorter help, fewer keys | #27, #28 |
| 4 | 2026-12-22 | Breakdown as a table, joined corners move together | #29, #30 |
| 5, 6 | 2026-12-22 | Cleaner screen (#32). Pipe sizes read from the drawing, taken out again (#33, #34) | #32 to #34 |
| 7, 8 | 2026-12-22 | DN as a typed field, then faster to type | #35, #36 |
| 9 | 2026-12-23 | Export as a pipe list; Isometric gen: floors, routes, risers, sheet, downloads | #40, #43 |
| 10 | 2026-12-23 | Floor levels, hiding, table path, choosing routes, save file, labels, crossings | #45, #46 |
| 11 | 2026-12-23 | Look of the sheet, tanks and pump sets, merging, pulling pipes | #49 to #51 |
| 12 | 2026-12-24 | Points moved freely, drawn length, letters for files; faster start, memory while away | #53, #54 |
| 13 | 2026-12-24 | Excel instead of CSV, recovery copy. **Last release to `main`** (2026-12-25) | #58, #59 |
| 14 | 2026-12-25 | Auto-trace, on `dev`: three methods, then one button; filled pipes; one line or two walls; comparison tool | #64 to #67 |
| - | 2026-12-27 | Docs rewritten to describe the app as it is now; Trace, Quick measure and Set scale share their pointer code; removed keys and old button names taken out of the help | #68 |

## Acceptance test on real drawings

Passed at the end of rounds 1 to 4 and 12 to 14: every printed dimension on Drawings A and B read within 1 mm at its scale, two earlier paper measurements agreed, and save, reload and load gave identical data.

## How auto-trace scored (round 14)

- Invented networks of one line and two walls: right for 95 % of 15,408 clicks (45 % before `walls.js`). One-line pipes side by side: 92 % of 4,800 (43 % before). This says little about real drawings.
- Drawing B, clicked beside 219 printed pipe lengths: the printed length came out 184 times.
- Drawings C and D (coloured, filled pipes): following the filling cut the share that ran along another service from 4.1 % to 0.3 % on D. Without the filling, only about half of a system is found.
- The user's verdict on new drawings: still poor, above all with pipes drawn as two lines. That led to the comparison with his own traces.
