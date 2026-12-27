# pdf-measure: plan, decisions and changes

A browser app for measuring pipe lengths on PDF floor plans (plumbing, sanitary and similar).
This file is the running record: what is being built, why, and what changed along the way.
Technical contracts between modules are in [ARCHITECTURE.md](ARCHITECTURE.md). The second page, Isometric gen, is described in [ISOMETRIC.md](ISOMETRIC.md).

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
13. **Isometric gen** (rounds 9 to 11): a page that turns the routes, or a list typed in Excel, into an isometric sheet of the whole system with a table by floor and DN.

### Not in this version

- Valves (switched off for now), equivalent lengths, touch support.
- In PDF Measure itself: risers and drops, and routes that span sheets. Isometric gen adds these.

### Planned for later

1. **Reading pipe sizes from the drawing (parked, KIV).** Built twice in rounds 5 and 6 and taken out again in round 7: it needs far more work to be dependable on drawings from different offices.
   Everything is in the history of `dev`: `8d59d88` (#33: labels beside pipes, drawn widths) and `0e8fefc` (#34: leaders, insulated and dashed pipes, colours per service). What was learned:
   - Offices differ: labels beside the pipe or on leaders with arrows; pipes drawn to scale as two walls, with or without insulation, or as single lines. Drawn width against the outside diameter is the best check of a size.
   - Measured on four real drawings: 23 of 26, 181 of 195, 197 of 198 and 168 of 168 pipes right, but it was tuned on those same drawings.
   - Not covered: sizes in inches, scans, drawings where all pipes have one line weight, sizes drawn nearly as wide as each other (25 and 32).
2. **One-click route selection.** Click a pipe once and the app traces the whole route. It must follow the right pipe where
   lines overlap or cross, through gaps, fittings and symbols, and ask at a branch when the way on isn't clear. The line
   data read for snapping and the route format are designed for this.
   - **On trial since round 14** (ARCHITECTURE.md, "Auto-trace"). Three methods were compared; the one that follows touching lines stayed, as one button, and scans are read from their picture.
   - **How it gets better.** The user traces a few varied drawings as usual and gives the PDFs with their save file. `tools/compare` clicks along each of those routes and shows where auto-trace differs. Some drawings are kept as an exam and
     never used for tuning (WORKFLOW.md, "Reference drawings"). Next step: auto-trace proposes the routes of a drawing in a save file and the user only corrects them; later he only checks the unclear spots.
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
4. **Two-pipe systems in Isometric gen** (chilled water, condenser water): one route shown as a supply and a return pipe side by side. The user's idea of 2026-12-23.
   To decide first: how the return is counted in the table (twice the length, or rows of its own), and how the pair is drawn at tees and risers.
5. **Smoother panning in PDF Measure (parked, KIV).** The user doesn't find it a problem yet (2026-12-25). Measured in round 13 on a generated A1 sheet (test machine): 9 ms a step with no routes, 19 with 20, 58 with 100, 88 with 200. Nearly all of it is the
   overlay being thrown away and rebuilt at every step (labels placed, widths measured, tees counted, about 1,150 elements for 100 routes). Tried in a throwaway copy: move the whole
   overlay with a CSS transform on a `pan` change and rebuild once about 120 ms after the last one: 47 to 15 ms at 3 times zoom with 100 routes, routes and tees exactly in place.
   Labels settle when the pan stops. Zooming is not helped. To test well: panning while tracing or dragging.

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

### Rounds 5 to 8 (user, 2026-12-22)

| # | Task | Needs | Status |
|---|---|---|---|
| 25 | Cleaner screen: no bottom bar, live info as one short line at the top right, Measurements collapsed, file tabs use the free width, file list as an icon, no page dropdown | - | Done (#32) |
| 26, 27 | Pipe sizes read from the drawing | - | Taken out in round 7 (#33, #34); see "Planned for later" |
| 28 | DN as a plain optional field per run in the breakdown and the CSV | - | Done (#35) |
| 29 | Faster DN input: standard sizes completed and rounded, take the size above or below, fill all empty, a click or Enter zooms to the run | 28 | Done (#36) |

### Rounds 9 to 11: Isometric gen (approved by the user, 2026-12-23)

Described in [ISOMETRIC.md](ISOMETRIC.md). The user approved this as "rounds 8 to 10"; round 8 had by then been used for task 29.

| # | Round | Task | Needs | Status |
|---|---|---|---|---|
| 30 | 9 | Export becomes one pipe list with compass directions (ISOMETRIC.md, 1). Opus review: it changes counts and lengths in the export | - | Done (#40) |
| 31 | 9 | Isometric gen model: floors, routes and risers, joining, editing, layout by hand, sheet settings (ISOMETRIC.md, 2 to 4). Independent review | 30 | Done (#43) |
| 32 | 9 | Isometric gen page: blocks and floor stack, drag to join and move, editing panel, button, CSV and paste, PDF and PNG, guide and help, DEV label | 31 | Done (#43) |
| 33 | 10 | The user's list of 2026-12-23: floor levels (FFL) and riser lengths that follow from them or from other risers; pump, tank or fitting at both ends of a route; arrows of flow; deleting routes and floors from the left bar, Unassigned always there; an eye per floor and route; a table along a chosen path; numbers at both ends of a riser; splitting with one click; moving ends that are joined; choosing which routes PDF Measure sends; single-pipe editing taken out. Independent review of the model | 32 | Done (#45) |
| 34 | 10 | Save file of its own; labels moved by hand; gaps where pipes cross | 33 | Done (#46) |
| 35 | 11 | Editing single pipes on the sheet by pulling them, with drawing new routes as the same tool (ISOMETRIC.md, 7), and the user's small changes after trying round 10 | 34 | Done (#49, #50, #51) |
| 36 | 12 | The user's list after trying round 11, Isometric gen: a point moved freely by a double click, − and + on every pipe's drawn length, a letter for each file in route names, reverse and duplicate beside the name, one size of end fitting, the branch of a tee that vanished on reversing; labels placed four times as fast | 35 | Done (#53) |
| 37 | 12 | PDF Measure: merging by a click on a route in the list; memory given back while the tab is hidden; both pages load their modules side by side | - | Done (#54) |
| 38 | 13 | Excel files instead of CSV: pipe list and summary; Load list takes Excel and CSV. Independent review | 37 | Done (#58) |
| 39 | 13 | Recovery copy of unsaved work on both pages. Independent review | 38 | Done (#59) |
| 40 | 14 | Auto-trace: one click traces a pipe with all its branches. Three methods to compare, then one button; one line and two walls told apart; the comparison tool | - | On `dev`, on trial |

Round 11 in parts: #49 the small changes (bends of risers, labels of short pipes, DN fields as in PDF Measure, top bar, names of routes, floors by level);
#50 the new look of the sheet, tanks, sets of pumps, merging routes; #51 pulling pipes and new routes.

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
| 2026-12-22 | Reading pipe sizes from the drawing is parked and all its code removed; DN is typed by hand, optional | User: harder than it seems without heavy investment. Nothing of it may cost speed |
| 2026-12-22 | DN takes standard sizes only: other numbers are rounded to the nearest, halfway up, and it says so. A click on a run zooms to it (it only centred before) | User: sizes are fixed; read the printed size faster |
| 2026-12-22 | Label wording from real drawings must not be used as an example in code, comments or tests | It happened once in round 5 and had to be taken out |
| 2026-12-23 | The export becomes one list that can be edited and read back; the summary above it goes. Its totals are shown in Isometric gen, by floor and DN and by route, and later on a second sheet of an Excel file | User's choice. Two tables in one CSV break easily when edited. Replaces the decision of 2026-12-22 |
| 2026-12-23 | Directions in the list are compass directions on the sheet (N is up), with Up and Down, not left and right | Left and right can't be drawn without a first direction, and one mistake turns everything after it |
| 2026-12-23 | Risers show their length and have their own table row, with a switch to hide them | User's choice; the hand-drawn sheets leave them out |
| 2026-12-23 | A fitting counts in the section of the pipe it ends, always | User: any rule, as long as it is consistent |
| 2026-12-23 | The section table shows either bends and tees, or 90°, 45°, tees straight and tees branch; the user switches | User's choice |
| 2026-12-23 | Small vertical drops count only when they have a row. Differences from a hand-counted sheet are not copied | User: such differences are either mistakes or small drops left out of the calculation |
| 2026-12-23 | The main path is drawn with stubs at the tees; a branch is drawn in full only when its route is included | User's choice |
| 2026-12-23 | Isometric gen shares no code or plan with the user's separate isometric piping app | User: separate but similar |
| 2026-12-23 | No company name in the code. The footer is typed by the user | The repo is public |
| 2026-12-23 | The pipe list reader refuses or marks anything it could misread (a lone quotation mark, a comma too many, a branch without its From), always with the row number | The review found pasted rows that lost a pipe without a word |
| 2026-12-23 | A route written against the way it was drawn is the counted sequence reversed, not the route counted again | A few shapes count differently the other way round; the list must equal the app |
| 2026-12-23 | A riser without a typed length works it out from the floor levels, else from other risers between the same floors. Typed lengths win; ones that disagree are not used | User: going from floor A to B and back, the same height had to be typed twice |
| 2026-12-23 | Hiding takes a route out of the drawing, the table, PDF and PNG; the CSV and the save file keep it | User's choice |
| 2026-12-23 | With a start and an end chosen, the table shows only the way between them, numbered in order; a tee on it counts as the path goes through it | User's choice; the way is what a pump head calculation needs |
| 2026-12-23 | Each end of a riser has its own number | User: every row of the table then reads from one point to another. Replaces one number for both ends |
| 2026-12-23 | PDF Measure asks which routes to send; only the selected one is ticked at first. Counts stay those of the whole drawing | User request |
| 2026-12-23 | Editing single pipes (direction pad, end fitting, branch list) is taken off the page until it is designed again. The model keeps the actions | User: compass directions feel unnatural on an isometric |
| 2026-12-23 | Single pipes are edited on the sheet itself: pull a corner, pipe or end, type the length; fittings by a click on the joint (ISOMETRIC.md, 7) | User picked it from three proposals. Turned down: editing on a flat plan beside the sheet, and a list of steps |
| 2026-12-23 | The sheet is framed with a title block at the bottom, the grid only behind the drawing, and nothing told by colour alone | User picked it from two looks; it is likely to be printed in black and white |
| 2026-12-23 | The elbows at both ends of a riser count in the riser's row. With risers hidden, each goes to the floor beside it, as before. Totals don't change | User: a riser between two routes should show 2 bends. Narrows "a fitting counts in the section of the pipe it ends" |
| 2026-12-23 | A set of 2 to 6 pumps on a manifold counts as one fitting: a tee (branch) joined at the centre, a 90° bend joined at an end | User's choice |
| 2026-12-23 | Tanks have a shape, a size and a height at which the pipe joins; this only changes the drawing | User request |
| 2026-12-23 | Routes with the same default name from several pages or files keep it, with the page or file after it | User: renumbering made it hard to tell which was which |
| 2026-12-23 | Arrows for 45° pipes show only while Shift is held. "2 x 45°" at a corner is left out. A pipe pulled up or down stays on its floor; risers come from joining | User's choice for the first two |
| 2026-12-23 | Merging in Isometric gen is for routes on one floor that are joined end to start; every joint counts what it counted | User request; totals must not change by it |
| 2026-12-24 | A point moved freely stretches the pipes joined to it and adds no bends; a pipe in the way turns round, or is one square long and pushes its neighbour | User's choice of two. Turned down: only the point moves and bends are added, which would change the table |
| 2026-12-24 | Routes of several files with one default name get a letter for the file, "Route 1 (A, p2)"; the grey line under the name says which file it is. Replaces the file name in the route's name (2026-12-23) | User's choice: file names can be very long |
| 2026-12-24 | PDF Measure and Isometric gen stay in two tabs. A dense drawing hidden for 2 minutes gives its parsed drawing back | Measured: the second tab costs about 20 MB and a hidden tab no processor time; in one tab the PDFs would have to be opened again each time. The parsed drawing is about 1 GB, and reading it again costs 2 to 3 s once |
| 2026-12-24 | The app writes Excel files, no longer CSV; it reads both, and pasted rows. Text is read exactly as before | User: Load must not be affected by the change of format |
| 2026-12-24 | The Summary sheet holds values, not formulas, and says so. In Isometric gen it has the table as on the sheet, then the whole list by floor and DN; no list by route there | The bend at a riser's foot counts in the riser's row, which formulas on the list could not follow, and which a list by route would contradict |
| 2026-12-24 | A workbook cell that Excel shows as something else than its number (a date, "3200 mm", a percentage) stops the import, naming row and column | The review found 3200 shown as mm read as 3200 m |
| 2026-12-24 | Unsaved work is kept as a copy in the browser on that computer and offered on reopening; routes and sheets, never the PDFs. Replaces "nothing is stored in the browser" | User's choice |
| 2026-12-25 | Turned down: updating a sheet in Isometric gen from a corrected trace in PDF Measure. Replace and Add stay the two choices | User doesn't like the idea |
| 2026-12-25 | Smoother panning is parked | User: not a problem yet |
| 2026-12-25 | Auto-trace is no default: three buttons beside Trace, one for each method, each on for the next click only | User: try different approaches and find the best |
| 2026-12-25 | Colour decides which lines belong to the clicked pipe, wherever the drawing has it | User: very important to use it |
| 2026-12-25 | The routes appear at once, in one undo step. The longest run through the clicked pipe is one route, each branch one that ends on another | User's choice; the tees then count by themselves |
| 2026-12-25 | Auto-trace stops at an inspection chamber, also when other pipes leave from there | User's choice |
| 2026-12-25 | Where the drawing is unclear, a switch decides: Safe stops and marks the spot, Aggressive takes the best guess | User's choice |
| 2026-12-25 | Where pipes are filled, methods 1 and 2 follow the filling, not the lines round it | Two more real drawings with coloured pipes: bundles and hidden pipes went wrong from the lines alone |
| 2026-12-25 | A branch that stops at the side of a filled pipe without a fitting is an unclear spot, no tee | In bundles it is as often a pipe that goes up or down there |
| 2026-12-25 | A pipe that has a route already is not auto-traced again | No pipe is measured twice; Undo before trying another method |
| 2026-12-25 | One auto-trace button instead of three: the method that follows touching lines, and the picture where a page has no lines | User agreed. It was the best on Drawings C and D, and three buttons left the choice to the user |
| 2026-12-25 | Whether a pipe is one line or two walls is decided from what the drawing shows around it, no longer from distance and line weight alone | User: a pipe seen from above got two routes |
| 2026-12-25 | Auto-trace is improved against routes the user traced himself. Following the right pipe counts; how a run is split into routes does not | User's choice |
| 2026-12-25 | A symbol in the line of a pipe is passed in any colour, except a circle or box | It may be a pump or tank, where the pipe ends |
| 2026-12-25 | After a click on a trash button in the routes list, the next click there deletes the next route at once | User: it took seconds of clicking to delete several |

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
| 2026-12-23 | Isometric gen added as rounds 9 to 11 (tasks 30 to 35) | User request |
| 2026-12-23 | Isometric gen is an editor (blocks on a stack of floors, editing on the drawing, no totals on screen). Now rounds 9 and 10 (tasks 30 to 34); save file and custom sections are round 10 | The user turned down the first screen |
| 2026-12-23 | Round 10 took the user's list first (task 33), then the save file, labels and gaps (task 34). Drawing new routes moved to round 11, with the redesign of pipe editing | User's choice |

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

### Result of round 12, 2026-12-24

Passed. Drawing B's printed dimensions and its section scale, Drawing A's grid and the two earlier paper measurements read as before; save, reload and load gave
identical data on both; Isometric gen took the routes and its table adds up. 941 unit tests and 764 browser tests, all passing.

### Result of round 13, 2026-12-24

Passed, with the kit changed for the Excel file. Drawing B's printed dimensions and its section scale, Drawing A's grid and the two earlier paper measurements read as before; save, reload and
load gave identical data on both; the exported workbook read back and loaded in Isometric gen with the same lengths. 972 unit tests pass, and
786 browser tests, of which one (a dense drawing let go while the tab is away) failed once in the full run and passes when repeated; it does so on the code of round 12 too.

### Result of round 14, 2026-12-25 (auto-trace on trial, on `dev`)

The acceptance test passed unchanged. 1002 unit tests and 804 browser tests pass. Auto-trace on the generated drawings: methods 1 and 2 give all 14 known routes within 3 pt, method 3 those
of single lines. On Drawing A one click with method 1 took a whole system with every branch, and each branch counted one tee; methods 2 and 3 took nearly all of it. On Drawing B, clicked beside 219 printed pipe
lengths, method 1 gave the printed length 185 times and method 2 174 times; many of the others are printed to another point than the pipe's end, or belong to another scale. Method 3 gave it 29 times in a sample of 47.

Second part, the same day, after trying Drawings C and D (3D exports: pale filled pipes with darker lines round them, tight bundles, plant rooms). From the lines alone methods 1 and 2 paired walls of neighbours,
stopped at bends and joined pipes that only cross. Now they follow the filling. 40 clicks at random on each, before and after, for method 1 on D: share of the traced length that ran along another service 4.1 % and 0.3 %,
over empty paper 1.2 % and 0.1 %; for method 2 8.6 % and 0.3 %, 1.6 % and 0.1 %. A click elsewhere on the same trace gave the same result 29 and 36 times of 40 (method 1). Mean time 4.8 s and 0.3 s. Method 2 joined the headers of neighbouring pump sets over a bit of paper, where method 1 kept them apart. On C both now give one whole system with its
pump sets. On Drawing A the result is the same but for a few branches that are now unclear spots; Aggressive takes them. Drawing B is unchanged. Method 3 got a check for ink at bends and stays the one for scans.
1016 unit tests and 804 browser tests pass, and the acceptance test unchanged.

Third part, the same day: the user found that a pipe drawn as two lines got two routes, and that new drawings still went badly. An exam of invented networks (one line and two walls; open, closed, jointed, dashed, with centrelines; 3 to 34 pt wide;
light and heavy; clicked in the middle, a quarter off and on a wall): right for 45 % of 15,408 clicks before and 95 % after. One-line pipes side by side, 3 to 32 pt apart: 43 % and 92 % of 4,800. These numbers are of invented drawings and
say little about real ones; the comparison with the user's own traces will. Drawing A is unchanged. On Drawing B the printed length came out 184 times of 219 (185 before). On C and D, whose pipes are filled, nothing changed; with the
filling taken away on purpose, auto-trace still finds only about half of a system there.
1035 unit tests and 806 browser tests pass; two of the browser tests failed in the full run and pass when repeated, one of which typed before the page was redrawn and now waits for it. The acceptance test passed unchanged.

## Known limits

- After closing a very dense drawing, the browser may take a while to give its memory back.
- A very dense drawing can use 2 to 3 GB of memory while open. Open only a few of those at a time.
- A branch on a curve drawn as many points about 1 pt apart or less, or on a corner made of three or more points that spread over more than 1 pt, can
  still count as a tee when the route is drawn one way and not the other. Corners of one or two points don't have this.
- In the exported pipe list, lengths are rounded to 0.01 m, so adding up the runs can differ slightly from the route's total.
- Tested in Chromium (Chrome and Edge use the same engine). Firefox has not been tested.
