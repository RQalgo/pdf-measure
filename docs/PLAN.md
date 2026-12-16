# pdf-measure: plan, decisions and changes

A browser app for measuring pipe lengths on PDF floor plans (plumbing, sanitary and similar).
This file is the running record: what is being built, why, and what changed along the way.
Technical contracts between modules are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Scope

1. Open one or many PDFs, any page size, orientation or page count, and review them one at a time.
2. Zoom and pan large sheets easily with a mouse.
3. Set a scale from a known dimension, a ratio such as 1:100, or a mm-to-metres factor. Before or after tracing.
4. Several scales on one page, each route keeping its own. Scales can be carried to other pages and files.
5. Check a scale against a second known dimension.
6. Trace a pipe route with live length, then edit it. Undo and redo.
7. Snap to drawing lines when the PDF has them. Angle lock always available, including on scans.
8. Count elbows from bends automatically. Tees and valves are placed by the user.
9. Quick two-point measurements, kept out of route totals.
10. Save everything for all open PDFs to one readable text file and load it back with the same PDFs.

11. Split a route in two, and merge two routes end to end.
12. Totals for all routes, with fittings, always visible at the bottom of the side panel.

### Not in this version

- One-click automatic tracing. The line data and route format are designed so it can be added.
- Risers and drops, pipe sizes, equivalent lengths, routes that span sheets, touch support.

## Tasks

Each task is one branch and one pull request, coded by a Sonnet agent, reviewed by a separate Opus
agent, then squash-merged to `main` and the branch deleted.

| # | Task | Needs | Status |
|---|---|---|---|
| 0 | Plan and architecture documents | - | Done (#1) |
| 1 | App shell, shared data model, PDF.js, generated test drawings, test setup | 0 | Done (#2) |
| 2 | Drawing viewer: sharp rendering, zoom and pan | 1 | Done (#4) |
| 3 | Length, scale and bend calculations | 1 | Done (#3) |
| 4 | Multiple PDFs, tabs and pages | 2 | Done (#9) |
| 5 | Scale panel, scale check, carry-over between pages and files | 2, 3 | Done (#10) |
| 6 | Route tracing, editing, undo and redo | 3 | Done (#5) |
| 7 | Snapping to lines and angle lock | 1 | Done (#6) |
| 8 | Elbow count, tees and valves | 6 | Done (#8) |
| 9 | Quick measure and results panel | 5, 6 | Done (#11) |
| 10 | Save and load | 4, 5, 8, 9 | Done (#12) |
| 12 | Merge and split routes, totals at the bottom | 9, 10 | Done (#13) |
| 11 | Full test on generated and real drawings, fixes, user guide | all | Done (#14) |

## Decisions
| 2026-12-16 | Keep a scale picked on one file with that file, even if another file opens meanwhile | Review found it could be saved to the wrong file |
| 2026-12-16 | A failed scale check never suggests that the sheet was resized unless the numbers support it. It offers adding a second scale, and says how many routes a change would affect | Sheets often mix scales; the first wording led users to replace a correct scale |
| 2026-12-16 | Unlikely scales (below 1:1 or above 1:5000) need a deliberate extra click | Catches metres typed as millimetres |
| 2026-12-16 | A typed PDF password is kept in memory only while that file is open, never saved | Needed for line reading |
| 2026-12-16 | Copied results hold the scale as a plain number and names as text | Spreadsheets turn `1:50` into a time and `=...` into a formula |
| 2026-12-16 | Measurements of a closed or missing PDF are kept and written to the next save | Saving must never drop work without saying so |
| 2026-12-16 | If any part of a loaded file isn't taken over, the next save asks where to save | Prevents overwriting the file that was just loaded |
| 2026-12-16 | A route stays one continuous line. Merging joins ends; a gap adds a straight piece whose length is shown first. Branches can't be merged, and the totals add them up | Keeps lengths explainable |
| 2026-12-16 | An elbow at a split becomes an end and is no longer counted, and the app says so | An end has no turn to count |
| 2026-12-16 | Totals leave out quick measurements. Routes without a scale are named and not added to the length | A total must mean one thing |
| 2026-12-16 | A tee on a corner replaces the elbow there, unless the user sets one. Nothing is stored, so removing the tee brings the elbow back | A pipe that turns at a tee has a tee, not an elbow as well |
| 2026-12-16 | Pointing at a piece of the selected route shows that piece's length, and Copy lists every piece. The count of straight runs was dropped | A new user found the count confusing and wanted the lengths |

| Date | Decision | Why |
|---|---|---|
| 2026-12-15 | Plain JavaScript modules, no framework and no build step | Light, and GitHub Pages can serve `main` as it is |
| 2026-12-15 | PDF.js (legacy build) stored in the repo, no CDN | Works on locked-down office networks and slightly older browsers |
| 2026-12-15 | Everything runs in the browser; PDFs are never uploaded | Drawings are often confidential |
| 2026-12-15 | No real drawings in this repo. `*.pdf` is git-ignored and test PDFs are generated by a script | The repo is public |
| 2026-12-15 | Nothing is assumed from sample drawings: no fixed paper size, colour, line weight, layer or scale text | Files vary widely |
| 2026-12-15 | Coordinates are stored in page points, never screen pixels or metres | Lengths stay exact at any zoom, and changing a scale updates everything |
| 2026-12-15 | Every scale is reduced to one number N, as in 1:N | One formula for all input methods |
| 2026-12-15 | More than one scale per page | Sheets often mix a plan with details or sections at another scale |
| 2026-12-15 | One save file for all open PDFs; PDFs matched by content first, then name | User's choice; content matching survives renaming and flags changed drawings |
| 2026-12-15 | Fittings are counted only, with no equivalent length | User's choice |
| 2026-12-15 | Desktop browser with a mouse is the target | User's choice |
| 2026-12-15 | Unclear numbers are refused with an example, never guessed. `8,400` is fine for mm; `8,4`, `0,500` and `8.400` mm are not | A wrong guess could make a scale 1000 times out |
| 2026-12-15 | Elbows: a turn under 15° is straight, 15 to 67.5° is a 45, 67.5 to 150° is a 90. Two close fittings count as two. Only a run of small turns in the same direction counts as one swept bend. The user can correct any of them | Review found that the first rule dropped real elbows set close together |
| 2026-12-15 | A reference under 10 mm on paper is refused, and under 25 mm gives a warning | Click error on a short reference makes every length wrong |
| 2026-12-15 | While a route is being drawn, Undo and Redo only affect its corners, from the keyboard or the buttons | Review found the buttons could change a finished route |
| 2026-12-15 | Closing a file with an unfinished route asks first | Work must not be lost silently |
| 2026-12-15 | When zoomed in, the viewer skips shapes outside the view, but always runs everything that can affect later shapes | Five times faster on dense sheets; skipping more made stamps and highlighter marks draw wrongly |
| 2026-12-15 | Snapping never offers a point where nothing is drawn, except the middle of one double-line pipe. When unsure it offers the real line or nothing | A trace snapped to the gap between two pipes would look right and be wrong |
| 2026-12-15 | Fit is `0` or Home, fittings F, scale S, trace T, snap on or off N | One key per function |

## Changes to the plan
| 2026-12-16 | Task 12 added: merge and split routes, totals at the bottom. Built before the final test | User request |
| 2026-12-16 | Sample file names in code and tests must be plainly invented | A name resembling a real drawing's had been used as an example on a branch. It was replaced before merging |
| 2026-12-16 | A help dialog was added to the user guide task, and an independent tester tried the finished app as a new user | Found typing problems in the scale dialogs that scripted tests had missed |

| Date | Change | Reason |
|---|---|---|
| 2026-12-15 | One scale per page became several per page; second-dimension check added; snapping made generic; varied test set added | User: the first sample is only an example |
| 2026-12-15 | Viewer moves a cached picture while zooming or panning, then sharpens it | A second sample with about 650,000 line paths takes 1.4 to 2.3 s to redraw |
| 2026-12-15 | Second real drawing added to the final test | User request |
| 2026-12-15 | Task 7 started before Task 6 | It depends only on the foundation |
| 2026-12-15 | Merged branches are not deleted by the build environment, which has no permission to | Needs the GitHub setting "Automatically delete head branches", or deletion by hand |

## Final acceptance

Run on the generated set and, outside the repo, on two real drawings:

- **Drawing A** (plumbing, one scale): printed grid dimensions and two earlier paper measurements must match.
- **Drawing B** (sanitary, very dense, a plan and sections at different scales): every printed grid dimension
  along the left side must read within 10 mm, and so must a section on the same sheet at its own scale.
- Save, reload and compare: every route, scale and count is identical.

### Result, 2026-12-16

Passed. Every printed left-side dimension on Drawing B read within 1 mm and its section scale matched. Drawing A's grid read
within 1 mm, and the two earlier paper measurements agreed. Save, reload and load gave identical data on both. The complete suite
has 528 unit tests and 510 browser tests, all passing.

## Known limits

- After closing a very dense drawing, the browser may take a while to give its memory back.
- A very dense drawing can use 2 to 3 GB of memory while open. Open only a few of those at a time.
- Tested in Chromium (Chrome and Edge use the same engine). Firefox has not been tested.
