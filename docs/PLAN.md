# pdf-measure: plan, decisions and changes

A browser app for measuring pipe lengths on PDF floor plans (plumbing, sanitary and similar).
This file is the running record: what is being built, why, and what changed along the way.
Technical contracts between modules are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Scope

1. Open one or many PDFs, any page size, orientation or page count, and review them one at a time.
2. Zoom and pan large sheets easily with a mouse.
3. Set a scale from a known dimension or a ratio such as 1:100. Before or after tracing.
4. One scale per page, reused on other pages and files with one click. A single route can have its own scale.
5. Check a scale against a second known dimension.
6. Trace a pipe route with live length, then edit it. Undo and redo.
7. Snap to drawing lines when the PDF has them. Angle lock always available, including on scans.
8. Count elbows from bends automatically, and tees where a branch route starts. Other tees are placed by the user.
9. Quick two-point measurements, kept out of route totals.
10. Save everything for all open PDFs to one readable text file and load it back with the same PDFs.
11. Split a route in two, and merge two routes end to end.
12. A list of every route in the current file, and totals with fittings for this page and the whole file.

### Not in this version

- Valves (switched off for now), risers and drops, equivalent lengths, routes that span sheets, touch support.

### Planned for later

1. **Pipe sizes, next steps.** The first version is in (task 26): vector PDFs, one column in the breakdown. To add: sizes in inches,
   text recognition for scans, more drawings from different offices to tune the matching on, lengths added up per size.
2. **One-click route selection.** Click a pipe once and the app traces the whole route. It must follow the right pipe where
   lines overlap or cross, through gaps, fittings and symbols, and ask at a branch when the way on isn't clear. The line
   data read for snapping and the route format are designed for this.
   - **First step: vector PDFs only**, where lines and text can be read from the file without image recognition. On a scan
     the command is off and says why.
   - **Then: tees back to one click.** With the pipes recognised, a tee takes its direction from the pipe that joins there,
     so the second click goes. It stays only where the direction can't be read: scans, no pipe drawn at the tee, or more
     than one possible pipe.
3. **Speed.** Measure first (`npm run bench`, `tests/bench/snap-bench.mjs`), then take the largest cost. PDF.js parsing, line
   clean-up and the snap index already run in workers; drawing the page runs on the main thread. To consider:
   - drawing pages in a worker (OffscreenCanvas), so zoom and pan never wait for a dense sheet;
   - drawing a dense sheet as tiles, shared between several workers;
   - reading lines with the parse already done for display, instead of a second one;
   - keeping the lines and snap index of recent pages, within a memory limit;
   - running one-click route selection in a worker from the start.

## Tasks

Each task is one branch and one pull request, squash-merged to `main`. Rounds 1 and 2 had one Sonnet agent and one Opus
review per task; from round 3 the leaner way in `docs/WORKFLOW.md` applies.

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

### Second round (user feedback, 2026-12-16)

| # | Task | Needs | Status |
|---|---|---|---|
| 13 | Layout: left bar removed, tools and page control in the top bar | - | Done (#19) |
| 14 | Simpler scale: one per page, own scale for a single route, shorter panel, grouped suggestions | 13 | Done (#21) |
| 15 | Junctions: automatic tees where a branch starts, two kinds of tee, fitting goes to the selected route, no elbow tags, valves switched off | - | Done (#20) |
| 16 | Routes of the whole file in one list, totals for page and file, Copy removed, Export | 15 | Done (#22) |
| 17 | Guide and help updated, full test on generated and real drawings | 13 to 16 | Done (#23) |
| 18 | Breakdown of a route, a page or the file: each straight run and fitting in order, from a button on each route and on the totals | 16 | Done (#24) |

### Third round (user list, 2026-12-21)

| # | Task | Needs | Status |
|---|---|---|---|
| 19 | Tee direction: a tee (straight) says which side the branch leaves, a tee (branch) whether the route comes in at the branch or the straight. Placing a tee takes two clicks (where, then which way); automatic tees read it from the joining route; the T symbol points the right way | - | Done (#27) |
| 20 | Panel and help: totals show this page above this file, in the large style of the selected route; the rounding note leaves the breakdown; a shorter help window; keys F, X, J, + and -, [ and ], Ctrl+O and Ctrl+Shift+O removed; the route scale button moves into the route's breakdown | - | Done (#28) |

### Fourth round (user list, 2026-12-22)

| # | Task | Needs | Status |
|---|---|---|---|
| 21 | Tee count at a corner, or a loop's start, made of two points very close together: a branch that runs along the pipe no longer counts as a tee when the route is drawn one way and not the other | - | Done (#29) |
| 22 | Breakdown as a table of runs, each with the fitting at its end, under a totals line and a strip to scale; up to 15 rows, then the table scrolls and Close stays in view; the scale is behind a ruler icon | - | Done (#30) |
| 23 | Export downloads one CSV file: a summary, then every run of every route | 22 | Done (#30) |
| 24 | Dragging a corner where routes are joined moves it on all of them, and branches partway along a moved pipe follow; Ctrl moves only the selected route | - | Done (#30) |

### Fifth round (user list, 2026-12-22)

| # | Task | Needs | Status |
|---|---|---|---|
| 25 | Cleaner screen: no bottom bar, live info as one short line at the top right, Measurements collapsed, file tabs use the free width, file list as an icon, no page dropdown | - | Done (#32) |
| 26 | Pipe sizes: a DN column in the breakdown and the CSV with the best guess for every section, from the labels, leader lines and drawn widths of vector PDFs; a size can be corrected by hand | - | Done (#33) |

### Sixth round (user, 2026-12-22: sizes hardly work on two more drawings)

| # | Task | Needs | Status |
|---|---|---|---|
| 27 | Pipe sizes on drawings that label with leaders: arrowheads and bent leaders are followed, insulated and dashed pipes recognised, services told apart by colour, every label on the page used whether its pipe is traced or not | 26 | Done |

## Decisions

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
| 2026-12-16 | One scale per page replaces the list of scales. Changing it recalculates every length on the page that uses it | User: simpler |
| 2026-12-16 | A route can be given its own scale, by ratio or by measuring a dimension, from a button beside rename. Quick measurements always use the page scale | User: for sheets with parts at different scales |
| 2026-12-16 | A loaded file that has two scales on a page keeps every length: the active one becomes the page scale, the others become the own scale of the routes using them | Lengths must never change silently |
| 2026-12-16 | Valves are switched off for now. Valves in older save files are kept in the file, not shown or counted, and the app says so | User's choice |
| 2026-12-16 | The scale factor entry, the scale shortcut, the scale tool button and "use for new pages and files" are removed. Scale is set only from the side panel | User's choice |
| 2026-12-16 | Reusing a scale is one click on each page. Pages of this file are grouped by scale; scales from other files are in a dropdown | User's choice; each page still gets a look |
| 2026-12-16 | Two kinds of tee: tee (straight) where the pipe runs straight through, tee (branch) where it turns. The kind follows from the shape of the route and isn't stored | User's choice |
| 2026-12-16 | Where a route starts or ends on another route that passes through, the passing route counts one tee by itself and the branch counts nothing there. This replaces the elbow at a corner | User's choice |
| 2026-12-16 | Routes that only meet end to end get no automatic fitting, because none of them passes through. Merge two of them to count it | Follows from the rule above |
| 2026-12-16 | Tracing snaps to routes already drawn, before drawing lines | Junctions must be exact to be counted |
| 2026-12-16 | A fitting placed where routes overlap goes to the selected route | User's choice |
| 2026-12-16 | Elbows are no longer marked on the drawing. Right-click a corner to correct one | User: less clutter |
| 2026-12-16 | Totals cover this page and the whole file, not all open files. Export lists the whole file with page numbers | User's choice |
| 2026-12-20 | Three or more route ends meeting at one point with nothing passing through count one tee | Usually a tee drawn as three separate pipes |
| 2026-12-20 | Snapping takes the nearest of drawing lines and routes already drawn; a route only wins when it is within about 2 px of the nearest line | Strict "routes first" pulled neighbouring pipes onto a traced route |
| 2026-12-20 | A route that stops just short of another says so, with a Join button that moves its end onto it | A near miss silently counted nothing |
| 2026-12-20 | A branch that joins a route with a different scale is flagged | The two lengths would be read at different scales |
| 2026-12-20 | A route with its own scale shows that scale on its row and on its label on the drawing | It must be visible that a length is not at the page scale |
| 2026-12-20 | Scale suggestions are grouped by the text shown, so equal scales appear once | Several pages with 1:100 gave a long list |
| 2026-12-20 | In the route list, double-click zooms to a route on every page; renaming is by the pencil or F2. Presses in the list are ignored for half a second after a click that changes the list | A double-click on another page's route could hit the button that moved under the pointer |
| 2026-12-20 | Export lists every route first, then one empty row, then the page totals and the file total | So the route column can be summed or filtered in Excel |
| 2026-12-21 | With a route selected, a click with the fitting tool on that route always places on it; a nearby tee on another route doesn't take the click. With nothing selected, a click near a tee means that tee | A hand tee could land on the branch beside an automatic tee |
| 2026-12-21 | Messages about a page or file disappear when the page or file changes, unless they still apply there; the same message is not shown twice | A message about page 1 stayed on page 2 |
| 2026-12-21 | Breakdown: elbows and tees on a route say left or right as seen in the direction of travel on the drawing. A tee where the route doesn't turn says no side. Runs are measured between fittings; corners that are not elbows don't split a run | User request |
| 2026-12-21 | The breakdown is a panel docked on the drawing, not a blocking dialog; clicking a step moves the view to it | The marks it highlights must stay visible |
| 2026-12-22 | Breakdown: every run is listed, with no grouping of repeats. The symbol of a fitting always has the inlet at the left, whatever the drawing shows | User's choice from drawn examples |
| 2026-12-22 | Export is a plain CSV download with no formatting, and replaces copying. Summary first, one list of all runs below it | User's choice |
| 2026-12-22 | A joined corner moves on every route that has a point there. A branch joined partway along a straight pipe follows when that pipe moves, keeping its share of the pipe's length; dragging the branch's own end still takes it off | User request |
| 2026-12-22 | Pipe sizes: only a column is added. The user's own points are the reference; a section has one size. Every section gets the best guess, and guesses are marked "~" | User's choice: cover as much as possible, improve accuracy together |
| 2026-12-22 | The size carries on straight through a tee unless something says otherwise | User: the usual case |
| 2026-12-22 | A run is shown as 1a, 1b where a size changes at a point the user placed. The number of runs stays the same | A count must not depend on whether the text could be read |
| 2026-12-22 | A size set by hand holds for exactly the stretch it was set on, also when a corner or branch is added there later. It never changes the section across an existing tee | Sizes usually change at tees |
| 2026-12-22 | Real label wording from Drawings A and B must not be used as an example in code, comments or tests either | It happened once in round 5 and had to be taken out |

## Changes to the plan

| Date | Change | Reason |
|---|---|---|
| 2026-12-15 | One scale per page became several per page; second-dimension check added; snapping made generic; varied test set added | User: the first sample is only an example |
| 2026-12-15 | Viewer moves a cached picture while zooming or panning, then sharpens it | A second sample with about 650,000 line paths takes 1.4 to 2.3 s to redraw |
| 2026-12-15 | Second real drawing added to the final test | User request |
| 2026-12-15 | Task 7 started before Task 6 | It depends only on the foundation |
| 2026-12-15 | Merged branches are not deleted by the build environment, which has no permission to | Needs the GitHub setting "Automatically delete head branches", or deletion by hand |
| 2026-12-16 | Task 12 added: merge and split routes, totals at the bottom. Built before the final test | User request |
| 2026-12-16 | Sample file names in code and tests must be plainly invented | A name resembling a real drawing's had been used as an example on a branch. It was replaced before merging |
| 2026-12-16 | A help dialog was added to the user guide task, and an independent tester tried the finished app as a new user | Found typing problems in the scale dialogs that scripted tests had missed |
| 2026-12-16 | Second round of changes after the user tried the app: tasks 13 to 17 | User request |
| 2026-12-16 | Added to the second round: valves switched off, and an own scale for a single route | User request |
| 2026-12-21 | Task 18 added: breakdown of a route, page or file | User request |
| 2026-12-21 | The example length in the app and guide changed to 5600 mm | Kept clearly apart from figures on the real test drawings |
| 2026-12-21 | Round 3: tasks 19 and 20. Decided with the user: two clicks for every hand-placed tee, also on corners (a branch tee can be fitted two ways); no compatibility work for old save files (a tee without a direction just shows none); removed keys are gone, not just hidden (0/Home, PgUp/PgDn, F2 still work but are not in the help) | User request |
| 2026-12-21 | Leaner way of working from round 3: a new chat per round, one list per round, design confirmed first, one Sonnet coder per chat, Opus review only for logic and data, tests by scope (docs/WORKFLOW.md, docs/STATE.md) | User: too much usage per round |
| 2026-12-22 | Planned for later: one-click route selection starts with vector PDFs only; tees go back to one click once it is in; speed improvements added | User request |
| 2026-12-22 | All changes go to a `dev` branch, published at `/dev/` with a DEV label; `main` stays the stable site and takes `dev` only when the user says so | User request: try changes live without affecting the stable version |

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

### Result of the second round, 2026-12-21

Passed, with the new interface. On Drawing B every printed left-side dimension read within 1 mm at the page scale set by
measuring one of them, and a route in the section, given its own scale by measuring a printed dimension there, got the scale printed for that section.
Drawing A's grid and the two earlier paper measurements agreed. Save, reload and load gave identical data on both. Routes
traced along real pipes gave breakdowns that read correctly. The complete suite has 600 unit tests and 641 browser tests,
all passing.

### Result of the third round, 2026-12-21

Passed. Drawing B's printed dimensions and the section route's own scale (now set from the route's breakdown) read as before; Drawing A's grid and the
earlier paper measurements agreed; save, reload and load gave identical data on both. The complete suite has 614 unit tests and 648 browser tests,
all passing.

### Result of the fourth round, 2026-12-22

Passed. Drawing B's printed dimensions and its section scale, Drawing A's grid and the two earlier paper measurements read as before; save, reload and
load gave identical data on both; the runs in the exported CSV add up to each route's length. 640 unit tests and 654 browser tests, all passing.

### Result of the fifth round, 2026-12-22

Passed. All dimension checks of the earlier rounds read as before, and save, reload and load gave identical data on both drawings. The size matching was
checked on every pipe that could be found by its drawn width: 168 on Drawing A, all right, and 233 on Drawing B, 232 right. It was tuned on these two drawings, so
expect less on others. With every pipe redrawn as one thin line, labelled pipes still came out right almost always; unlabelled ones then depend on the size carried along the route.
690 unit tests and 676 browser tests pass.

### Result of the sixth round, 2026-12-22

Two more real drawings, C and D (kept private like A and B). Compared with the outside diameter each pipe is drawn with: C from 0 of 26 to 23 of 26 (two of the other three are errors of
the check itself), D from 139 to 181 of 195, B 197 of 198, A 168 of 168. On D every size shown as read from a label was right. On D sizes 25 and 32 are drawn within one rounding step of each other, so
unlabelled pipes of those sizes can be mixed up. The logic was developed on these four drawings, so expect less on others.

## Known limits

- After closing a very dense drawing, the browser may take a while to give its memory back.
- A very dense drawing can use 2 to 3 GB of memory while open. Open only a few of those at a time.
- A branch on a curve drawn as many points about 1 pt apart or less, or on a corner made of three or more points that spread over more than 1 pt, can
  still count as a tee when the route is drawn one way and not the other. Corners of one or two points don't have this.
- In the exported CSV, lengths are rounded to 0.01 m, so adding up the runs can differ slightly from the route's total. Excel may read a route name such as 1-2 or 0012 as a date or a number.
- Tested in Chromium (Chrome and Edge use the same engine). Firefox has not been tested.
