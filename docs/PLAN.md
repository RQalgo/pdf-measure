# Plan and decisions

What the app is for, what comes later, and the decisions in force **now** with their reasons. When a decision changes, replace it here; don't add the new one below the old one. What was done when is in [HISTORY.md](HISTORY.md).

## Scope

PDF Measure:

1. Open one or many PDFs of any page size, orientation or page count, and review them one at a time.
2. Zoom and pan large sheets easily with a mouse.
3. Set a scale from a known dimension or a ratio, before or after tracing, and check it against a second dimension.
4. One scale per page, reused on other pages and files with one click. A single route can have its own.
5. Trace a pipe route with live length, edit it, split and merge routes. Undo and redo.
6. Snap to drawing lines and to routes. Angle lock, also on scans.
7. Count elbows from bends and tees where a branch starts. Other tees are placed by the user.
8. Quick two-point measurements, kept out of the totals.
9. A list of every route of the file, a breakdown into runs with an optional DN, totals for page and file, export to Excel.
10. Save everything for all open PDFs to one text file and load it back.
11. Auto-trace: one click traces a pipe with its branches (on trial, `dev` only).

Isometric gen: turns the routes, or a list typed in Excel, into an isometric sheet of the whole system with a table by floor and DN.

Not included: valves (switched off), equivalent lengths, touch support. In PDF Measure also risers, drops and routes that span sheets; Isometric gen adds these.

## Planned for later

1. **Auto-trace** (current work, see STATE.md). It gets better against drawings the user traced himself (`tools/compare`). Then it proposes the routes of a drawing in a save file and the user only corrects them; later he only checks the unclear spots.
2. **Tees back to one click**, once auto-trace is settled: the pipe that joins there gives the direction. The second click stays where it can't be read.
3. **Two-pipe systems in Isometric gen** (chilled water, condenser water): one route shown as supply and return side by side. To decide first: how the return counts in the table, and how the pair is drawn at tees and risers.
4. **Speed.** Measure first (`npm run bench`), then take the largest cost. Ideas: drawing pages in a worker or as tiles, reading lines with the parse already done for display, keeping the snap index of recent pages.

Parked (KIV), not to be suggested again unless the user asks:

- **Reading pipe sizes from the drawing.** Built twice (rounds 5 and 6) and taken out: it needs far more work to be dependable across offices. The code is in the history of `dev`: `8d59d88` (#33) and `0e8fefc` (#34). Learned: labels stand beside the pipe or on leaders; drawn width against the outside
  diameter is the best check of a size; it was right on nearly all pipes of four real drawings, but tuned on those same drawings. If picked up again: one DN per section as drawn, never add or change drawn sections, best guess for the most coverage, the straight run through a tee keeps its size.
- **Smoother panning in PDF Measure.** Panning takes 58 ms a step with 100 routes on a page, because the overlay is rebuilt each time. Moving the overlay with a CSS transform and rebuilding once at the end brought 47 ms down to 15 in a trial. Zooming is not helped.

## Decisions

### Ground

| Decision | Why |
|---|---|
| Plain JavaScript modules, no framework, no build step; PDF.js in the repo, no CDN | Light, served as it is by GitHub Pages, works on locked-down office networks |
| Everything runs in the browser; PDFs are never uploaded | Drawings are often confidential |
| No real drawing, nothing from one, and no company name in the repo. Names and numbers in tests, docs and the app are plainly invented | The repo is public |
| Nothing is assumed from sample drawings | Files vary widely |
| Desktop browser with a mouse | User's choice |
| Every change goes to `dev`; `main` takes it only when the user says so. Only `dev` shows a DEV label | User: try changes live without affecting the stable version |
| Unsaved work is kept as a copy in this browser and offered on reopening; routes and sheets, never PDFs | User's choice |

### Scale

| Decision | Why |
|---|---|
| Coordinates are stored in page points; every scale is one number N, as in 1:N | Lengths stay exact, and changing a scale updates everything |
| One scale per page; a route can have its own. Quick measurements use the page scale | User: simpler |
| Reusing a scale is one click on each page, never automatic | Each page still gets a look |
| Unclear numbers are refused with an example, never guessed. `8,400` is fine for mm; `8,4` and `0,500` are not | A wrong guess could be 1000 times out |
| Short references are refused or warned about, unlikely scales need an extra click | Click errors, and metres typed as millimetres |
| Lengths never change silently: a change says how many it affects, with Undo | |

### Routes and fittings

| Decision | Why |
|---|---|
| A route is one continuous line on one sheet. Merging joins ends and shows the length of a gap first; branches are added by the totals | Lengths stay explainable |
| Fittings are counted only, with no equivalent length | User's choice |
| Elbows: under 15° straight, to 67.5° a 45, to 150° a 90. Two close fittings count as two. The user can correct any | |
| Tee (straight) and tee (branch) follow from the shape and aren't stored. Where a route ends on another, the passing route counts one tee. A tee at a corner replaces the elbow | User's choice |
| Ends that only meet count nothing, three or more count one tee | Usually a tee drawn as three pipes |
| A tee placed by hand takes two clicks: where, then which way | A branch tee can be fitted two ways |
| A fitting placed where routes overlap goes to the selected route | User's choice |
| Elbows aren't marked on the drawing; right-click a corner | User: less clutter |
| Snapping takes the nearest; it never offers a point where nothing is drawn, except the middle of one double-line pipe | A trace between two pipes would look right and be wrong |
| Joined corners move together, branches follow a moved pipe; Ctrl moves only the selected route | User request |
| Valves are off; those in old files are kept, not shown | User's choice |
| DN is typed by hand, optional, standard sizes only | Reading it is parked |
| Left and right in the breakdown are as seen on the drawing in the direction of travel. The inlet of a fitting's picture is always at the left | User's choice |
| Totals leave out quick measurements, and name routes without a scale | A total must mean one thing |
| In the routes list, a click on a trash button leaves the next route under the pointer | User: deleting several took too long |

### Saving and export

| Decision | Why |
|---|---|
| One save file for all open PDFs, matched by content, then name | Survives renaming and flags changed drawings |
| Measurements of a closed or missing PDF are kept and written to the next save. If part of a file wasn't taken over, the next save asks where | Saving must never drop work without saying so |
| Export is one list that can be edited and read back, with N, E, S, W, Up and Down | Left and right can't be drawn without a first direction |
| Excel files are written, no longer CSV; both are read, and pasted rows | User's choice |
| The Summary sheet holds values, not formulas | Formulas could not follow the bend at a riser's foot |
| The reader refuses or marks anything it could misread, with the row number | Reviews found lost pipes and 3200 mm read as metres |

### Isometric gen

| Decision | Why |
|---|---|
| An editor on the sheet itself: pull corners, pipes and ends, type the length | User picked it from three proposals |
| A page of its own in a second tab | Costs about 20 MB; in one tab the PDFs would have to be opened again each time |
| It shares no code or plan with the user's separate isometric piping app | User |
| Framed sheet, title block at the bottom, nothing told by colour alone | User's pick; likely printed in black and white |
| A fitting counts in the section of the pipe it ends; both bends of a riser count in the riser's row | User: consistent, and a riser between two routes shows 2 bends |
| A set of 2 to 6 pumps counts as one fitting: tee (branch) at the centre, 90° bend at an end | User's choice |
| Small vertical drops count only when they have a row. Differences from a hand-counted sheet are not copied | User |
| Riser lengths follow from floor levels, else from other risers; typed ones win | User: the same height had to be typed twice |
| Hiding takes a route off drawing and table; Excel and the save file keep it | User's choice |
| With a start and end chosen, the table lists only the way between them | What a pump head calculation needs |
| Default route names keep their number, with the page or a letter for the file after it | Renumbering made it hard to tell which was which |
| 45° arrows only while Shift is held; no "2 x 45°" at a corner | User's choice |
| A point moved freely stretches its pipes and adds no bends | The table must not change |

### Auto-trace

| Decision | Why |
|---|---|
| One button beside Trace, on for the next click only, never a default | User's choice |
| Colour decides which lines belong to the pipe, wherever the drawing has it | User: very important |
| The longest run is one route, each branch one that ends on it, in one undo step | The tees then count by themselves |
| It stops at chambers, also when other pipes leave from there | User's choice |
| Safe stops and marks unclear spots, Aggressive takes the best guess | User's choice |
| A pipe of two walls gets one route, along its middle, wherever it is clicked | User |
| Filled pipes are followed by their filling | Bundles and hidden pipes went wrong from the lines alone |
| A pipe that has a route is not traced again | No pipe is measured twice |
| A symbol in the line of a pipe is passed, except a circle or box | It may be a pump or tank |
| Following the right pipe counts when it is scored; how a run is split into routes doesn't | User's choice |

### Turned down

Not to be suggested again: updating a sheet in Isometric gen from a corrected trace in PDF Measure; editing pipes on a flat plan beside the sheet or as a list of steps; several auto-trace buttons.

## Known limits

- A very dense drawing can use 2 to 3 GB of memory while open, and the browser may take a while to give it back.
- A branch on a curve of points about 1 pt apart, or on a corner of three or more points spread over more than 1 pt, can count as a tee when the route is drawn one way and not the other.
- Lengths in the exported list are rounded to 0.01 m, so their sum can differ slightly from the route's total.
- Tested in Chromium (Chrome and Edge use the same engine), not in Firefox.
- Gaps of auto-trace and Isometric gen are in STATE.md.
