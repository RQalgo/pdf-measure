# Isometric gen

What the second page does and how it is built **now**. Change this file in the same pull request when something is built differently. Comments in the code refer to the section numbers, so keep them.

**Purpose.** The team draws an isometric sheet by hand for each pump set: the pipe path on an isometric grid with lengths, and a table of distance, bends and tees below it. Isometric gen makes that sheet from routes traced in PDF Measure,
from an Excel or CSV file, or from rows typed by hand, and joins the floors of a building into one system.

It is a page of its own (`isometric.html`), opened in a new tab by the **Isometric gen** button in PDF Measure. It never needs a PDF. All examples and numbers here are invented.

## 1. The pipe list

One flat list, one header row, one row per pipe between two fittings, in flow order. PDF Measure exports it, Isometric gen reads and writes it as the first sheet of an Excel file, and a person can type it.

| No. | Floor | Route | Direction | Length (m) | DN | End | Branch | From |
|---|---|---|---|---|---|---|---|---|
| 1 | B2 | Route 1 | N | 3.20 | 100 | Tee | E | Pump |
| 2 | B2 | Route 1 | N | 6.00 | 100 | Elbow 90 | | |
| 3 | B2 | Route 1 | E | 2.50 | 100 | Elbow 90 | | |
| 4 | Riser | | Up | 18.00 | 100 | | | |
| 5 | B2 | Route 2 | E | 4.00 | 50 | Fitting | | 1 |

| Column | Values |
|---|---|
| No. | Any whole number, used only by From. May be blank or out of order: the order of the rows counts. Two rows with one number is an error only if a From uses it |
| Floor | Free text. `Riser` marks the pipe between floors |
| Route | Free text, may be blank |
| Direction | `N NE E SE S SW W NW Up Down`. N is the top of the drawing sheet, not true north |
| Length (m) | Metres. `3.2 m` is fine; `3200 mm` and `3,2` are refused with an example. May be blank |
| DN | A size, `DN100` is fine, may be blank. Rounded to a standard size like the DN field, and it says so |
| End | What is at the end of the pipe: blank, `Tee`, `Tee (straight)`, `Tee (branch)`, `Elbow 90`, `Elbow 45`, `None`, `Pump`, `Tank`, `Fitting`. Only tees and elbows count |
| Branch | For a tee: the direction its branch leaves. May be blank |
| From | Blank: follows the row above. A number: leaves the tee at the end of that row. `Pump` or `Tank`: the list starts here with that symbol. `Start`: a new piece, not joined to anything yet |

- **Elbows follow from the directions.** With End blank, a change of 45 is a 45° elbow, 90 or 135 a 90° elbow, 180 an error. `None` is a turn that counts nothing. Up and Down are 90 from the eight directions.
- **A plain `Tee`** is straight when the next pipe goes on in the same direction, and a branch tee when it turns. At the end of a path it is straight when a pipe that leaves it by From goes straight on, or none leaves. One function says this (`plainTee`).
- **When End and the directions disagree**, End decides the count, Direction the drawing, and the row is marked with a message. A mark never stops an import. `None` never disagrees.
- **Also marked:** a Branch on a row whose End is no tee; a Branch that points along the pipe or along the way on; a blank From where the Route name changes (is it missing?).

**The workbook** (`core/xlsx.js`, `iso/pipe-list.js`, `iso/summary.js`).

- Sheet **Pipe list**: header frozen with a filter. Numbers are number cells, all else text cells, so `1-2`, `0012` and `=x` stay what they are.
- Sheet **Summary**: values, not formulas, and it says it was made at download. Blocks with Distance, Bends, Tees, 90°, 45°, Tees straight, Tees branch and a note. Unknown lengths give the known part and "Some lengths are not known".
  - From PDF Measure: by page and DN, then by route.
  - From Isometric gen: the table as it is on the sheet, then the whole list by floor and DN. No block by route, because the bend at a riser's foot is in the riser's row.

**Reading** gives the same rows from Excel, CSV and pasted rows.

- Columns are found by name in any order; unknown ones are ignored and named. Without a header the order above is assumed. Comma, semicolon and tab are accepted. Text is decoded as UTF-8, UTF-16 or windows-1252.
- Values are matched without case, spaces, degree signs, brackets, dots and hyphens (`90° elbow`, `North`, `Tee straight`).
- Empty rows are skipped. Row numbers in messages count as Excel does. The first row with a blank From counts as `Start`. Nothing is filled in from the row above.
- **A row that can't be read stops the import**, and nothing is loaded: every such row is listed. So do a row with too many cells and signs of a lone quotation mark, which would swallow rows.
- **From a workbook** the sheet **Pipe list** is read, else the first that looks like a list, never **Summary**. A cell that Excel shows as something else than its number (a date, a percentage, `3200 mm`) stops the import, naming row and column.
  Cells to the right of the list are ignored with a note, except a From value just beside it: that row looks pushed one cell over and is refused. Old `.xls`, protected, damaged or huge files are refused with a sentence.

### What PDF Measure writes

- **Direction.** The straight line from the start to the end of a run. All routes of a page are first turned by one angle of at most 22.5° that fits them best, so a building drawn askew still gives N and E.
- **End.** Always what PDF Measure counts (`routeFittings`), so the list equals the app's totals. A tee is plain, or spelled out where plain would read as the other kind.
- **Counted once, as stored.** A route written the other way round is its sequence reversed, never the route counted again, because a few shapes count differently the other way.
- **A fitting with no pipe before it** has a row of its own with length 0.00.
- **Branch** is an absolute direction, so writing a route reversed doesn't change it.
- **Which way a route is written:** with its start on another route's tee it leaves that row; with its end there it is reversed; else it is a `Start`. An end that only meets another end makes no link.
- **Order.** Pages in order; on each the routes that start with `Start`, each followed by the routes on its tees.
- **Floor** is `Page 1`, `Page 2`: PDF Measure knows no floors. A route without a scale has blank lengths.
- The message after Export names routes without a scale and ends the list can't join. Lengths have two decimals. The file is "<PDF name> - pipe lengths.xlsx".

## 2. The model, and getting routes in

`js/iso/model.js` holds what is on the sheet. A state is never changed: every action gives a new one that shares what stayed the same, so undo is a list of states.

- **Floors**, from bottom to top, each with a name and, when typed, its finished floor level in metres (`ffl`).
- **Pieces**: routes and risers, each a chain of pipes. A piece not joined to anything before it is a *root*; any other begins at the end of a pipe (`from`). A riser's pipes are Up or Down. **A route is on one floor. Different floors are only
  ever joined by a riser.** Routes joined directly to each other are a *floor group*; everything joined together is a *component*.
- **Tanks and pump sets** (`ends.js`) belong to an end of a route: `tank` is `{ shape: Box|Round, length, width, height (2 to 12 squares), join: Top|Middle|Bottom }`, `set` is `{ pumps: 2 to 6, join: Left|Centre|Right }`. They stay with
  their end through every edit. The pipe list has no place for them.
- **Settings**: title, footer, `project`, `date`, `drawnBy`, `detailed`, `showFloor`, `showDn`, `showRisers`, `showFlow`. **`placed`**: the layout by hand. **`hidden`**: floors and routes that don't show. **`path`**: the two ends picked for
  the table. **`labels`**: labels moved by hand.

### In: pipe-list rows (`addRows`)

- A path is cut where the row is or isn't a riser, where the floor or the route name changes, and where a branch starts.
- **Telling routes apart** (`route-names.js`). A default name ("Route n") is never renumbered. When sources clash, each gets what tells them apart: "Route 1 (p2)", "Route 1 (A)", "Route 1 (A, p2)". A file has one letter on the whole sheet. The same source
  sent again gives "Route 1 (2)". A typed name is never changed.
- A Floor name is matched without case. A blank one and `Page 3` are no floor: those routes wait in Unassigned. A new floor goes beside the floor a riser joins it to, else on top.
- A floor change without a riser row gets a riser of blank length, and this is told.
- Every end counts what it counted in the list, except beside an added riser.

### Out: `rowsOf`

For the drawing, the table and the Excel file. Parts that start at a pump first; a piece, then what goes on from its far end, then its branches in order. The rows always read back without errors.

### Actions

- **A new sheet** has one empty floor, which gives way to a list that names floors of its own.
- **Floors**: add, rename, move, set the level, remove (its routes are then without a floor). Floors with levels stand in the order of their levels; one without stays above the floor it was above.
- **Riser lengths.** Without a typed length a riser is automatic where its height is known (`riserHeights`): from the levels of its floors, else from typed risers between the same floors that agree. What is found is never stored. A typed length that a join
  cuts in two is shared by position, and both shares are marked as guesses.
- **Risers and floors**: a riser points the way the order of the floors says, and is set again when the order changes. It is never made to double back. Partway up a riser only a floor between its known levels may be joined.
- **Join** the start or end of a piece to the end of a pipe, a point along a pipe, or the free start of another component:
  - along a pipe, it is split there with a tee and its metres shared by position;
  - on a pipe's end in the middle of a route, its End becomes a tee; on a free end the route goes on;
  - a pump or tank in the middle of a route refuses a join there;
  - on a free start one side may be turned round, so that the flow leaves the pump. When neither can be, it is refused;
  - where a route at the point is on another floor, a riser of blank length is put in.
- **Unjoin** puts back what was there before the join. A riser that the join made goes with it when nothing else is on it; one that was loaded or added by hand stays.
- **Remove** a route or riser: it is unjoined first, so no riser, tee or cut pipe is left behind.
- **Move an end** (`moveEnd`): it comes off what it is joined to, then joins the new target or is left free.
- **Routes**: rename, one DN for all, start, end, reverse, turn by a quarter, mirror, duplicate, remove, split in two, add a riser on a free end.
- **Merge** (`model-merge.js`): routes on one floor that follow each other end to start become one. Each former joint counts what it counted, so the totals stay. Refused, with a sentence, for other floors, branches and routes that aren't joined.
- **Hide and show** a floor, a route or the routes without a floor. A riser is hidden when all the routes at one of its ends are.
- **Path**: two ends of pipes in one joined part, or none. When one of them is gone, the path is dropped and this is told.
- **Pipes**: direction, length, DN, End, Branch, insert, halve, cut, remove (what follows closes up). Setting a direction or Branch, inserting and halving have no control on the page.
- **Pulling** (`model-pull.js`): `pull` adds a pipe of so many drawn squares with a blank length and the DN of the pipe it leaves.
  - From a free end or start, the same route goes on, and a pump, tank or fitting there moves to the new end.
  - From a corner, a tee or along a pipe a new route starts on the same floor, with its tee.
  - From a riser a route without a floor starts.
  - Up or Down from a route is a vertical pipe on that floor, not a riser.
- **Sliding** (`slide`): a corner or pipe moves along the grid and only drawn lengths change, each staying at least 1 square.
- **Moving a point freely** (`model-point.js`): a corner, tee, joint or end moves by whole squares on its level. The pipes joined to it stretch, with no new bends, and nothing else moves. A pipe in the way turns round, or is one square long and pushes its
  neighbour. Metres, DN, fittings and joins stay.
- **Fittings** (`setFitting`): at a corner the elbow or none; at a tee whose branch isn't drawn tee or none; at a free end nothing, pump, tank or fitting.
- **A new route** (`newRoute`): the next free "Route n", no floor, one pipe of unknown length.
- **Checks** (`model-checks.js`): blank lengths, routes without a floor, parts not joined, risers that go against the floors, an End that disagrees with the directions, and what loading told.

### Getting routes in

- **From PDF Measure.** `postMessage` between the two tabs, checking origin and source; the rows are the ones the export writes. The tab's name includes the path, so stable and dev never share one. Counting is done on the whole file: a tee stays when the
  route that made it isn't sent. With content on the sheet the user chooses to replace, add or cancel.
- **Files** by **Load list** or dropped on the page, one or several, Excel or CSV. **Paste**: rows copied from Excel.

### The sheet file

`js/iso/save-file.js` (pure). **Save** writes one text file, `<title>.isometric.txt`: a few lines for people, then JSON between two marks with `format: 'isometric-gen'` and `version: 2` (version 1 is read too).

- It holds the whole state, not the selection or undo. What is worked out, such as automatic riser lengths, is never written as typed.
- **Reading trusts nothing**: types, ranges, ids, known words and the rules of `invariants.js`. A file is loaded whole or refused whole with the reason, unknown fields and newer versions included. The writer reads its text back first, so a file
  that can't be loaded is never written.
- **Limits**: a length at most 10000 m, a level from -10000 to 10000 m, a pipe drawn at most 600 squares.
- PDFs, lists and PDF Measure's save files are told apart by content and get a sentence saying where they go.
- Chrome and Edge ask where once, then overwrite; elsewhere it is a download. Loading clears undo. Replacing the sheet with other routes forgets the file.
- A sheet is **unsaved** while it differs from the last saved or loaded one. The recovery copy works as in PDF Measure ([ARCHITECTURE.md](ARCHITECTURE.md), "Save file").

## 3. The drawing

- **Axes.** N goes up to the right, E down to the right, S down to the left, W up to the left (all 30° from horizontal), Up and Down vertical.
- **Not to scale.** A straight pipe is `max(1, round(1.6 × √metres))` squares long: a stretch with one direction and one DN, through tees.
- **45° pipes** lie off the grid lines, or SE and NW would look like risers: SE and NW at 60° from horizontal, NE and SW at about 16°, drawn in steps of two so what follows stays on the grid.
- **Risers** are as long as needed for the floors not to overlap, at least 4 squares.
- **Flow.** A small arrow on every straight pipe (switch **Arrows**).
- **Hidden** floors and routes are left out of drawing and table. What leaves a hidden piece starts on its own.
- **Keeping things apart.** Where a corner or symbol would lie on a pipe it is no part of, straight pipes are made a little longer or shorter. The tries are capped by counted work, so the same list is always drawn the same way. Each component is laid out alone and
  remembered, so an edit lays out only what it changed. Components are drawn one below another.
- **Tank.** A box or a standing cylinder. Up and Down pipes meet it in the middle of the lid or bottom, others a side at the set height. It stands off so that no pipe end is ever hidden.
- **Set of pumps.** A manifold across the pipe with 2 squares between pumps: behind the point at a start, beyond it at an end. Only at a start or a far end; a pump in the middle of a path is a single one.
- **Labels.** One length per straight pipe, one decimal (two where it would read 0.0), on a white ground. Placed where they cross the fewest things, with a thin line when far off. "Not to scale" stands in a corner.
- **Moved labels** keep their offset in grid squares from their pipe or point, so they follow edits. They are placed before the others.
- **Crossings.** Where two pipes cross without meeting, the one behind has a gap of 3 pt each side. The viewer looks from the south-east and above.
- **Symbols.** Pump: a circle with a triangle pointing the way of the flow. Fitting: a small ellipse. A tee whose branch isn't in the list gets a short stub with an open circle, or only a dot where its Branch is blank or lies on a pipe.
- **Points** are numbered from the pump, at each change of floor or DN and at a tee whose branch is drawn. Names can be changed. Path ends are called Pump, Tank or Fitting, otherwise Start and End, with the route's name when there are several.
- **By hand.** The first drag freezes the picture: every pipe keeps its drawn length and every component its place, and nothing is moved to keep things apart any more. Dragging sideways moves the component; up and down moves the floor group and
  stretches its risers. **Tidy** goes back to automatic.

## 4. The table

Under the drawing: Section ("Pump to Point 1"), Floor, DN, Distance (m), and the fittings.

- A new section starts where the floor or DN changes, and where a branch starts.
- **A fitting counts in the section of the pipe it ends**, always.
- **The bend at the foot of a riser counts in the riser's row**, so that row shows both of its bends. A tee stays with the route it is on.
- **Risers** have their own row. The switch **Risers** hides it; its bends then count with the floors beside it, so none disappear, and a line says "Riser lengths not included".
- **A set of 2 or more pumps** counts as one fitting in the section that touches it: a branch tee joined at the centre, a 90° bend joined at an end. One pump counts nothing.
- **Fittings switch:** *Combined* (Bends, Tees) or *Detailed* (90°, 45°, tees straight, tees branch). The **Floor** and **DN** columns can be left out.
- A distance with a blank length shows the known part and `+ ?`.
- **A path** lists only the pipes from the first point to the second, numbered along it. A pipe passed against the flow counts what is passed that way.
- Only what is in the list is counted. A small vertical drop counts when it has a row (`Down`). No totals are shown on screen.

## 5. The sheet

A4 portrait, in points: a frame 28 to 567 across and 28 to 814 down. From the top: the drawing on the isometric grid, the table, the title block. The grid is only behind the drawing.

- **Table**: grey header, rows of 19 pt, down to 13 when there are many. Notes stand under the rows.
- **Title block**: title over footer, and cells for **Project**, **Date** and **Drawn by** when filled. Nothing filled, no block.
- **Black and white**: pipes dark blue, all else nearly black, the grid light. No meaning rests on a hue.
- The grid square shrinks from 19 to 8 pt to fit the drawing; below that the page says the drawing is too large. A table too long for the sheet shows the rows that fit and says how many are left out.
- All words of the title block are typed by the user. **The repo is public: no company name or logo in the code, tests or docs.**
- Output: PDF (vector, `pdf-lib`, loaded only then), PNG, Excel. Screen and PDF are drawn from one list of lines, shapes and texts, so they can't differ. Characters the PDF font lacks become "?" and are reported.

## 6. The page

Calm and mostly icons, each with a tooltip. Works from 1280 x 720.

- **Top bar**: Load list, Paste rows | Save, Load | undo, redo; at the right the checks (a click selects their thing), Download and help.
- **Left**: the floors from the top one down with their routes, risers between, and last **Unassigned routes**, always there. Names and levels (FFL) are typed in place; eyes hide, trash buttons remove. Routes are dragged onto floors. A grey line says
  where a route is from when there are several sources. Below: title block, switches, and the table's path.
- **The sheet**: every route has a soft block of colour under its pipe, never in a download. A click selects the route or riser, the next one the pipe, corner, tee or end under it. A block is dragged by grid steps; the selected corner or pipe slides.
  Round handles are on free ends and on the selected piece. Dragged onto an end, a pipe or a riser, the place lights up and letting go joins; dragged to empty paper a joined end comes off. A label wins over the pipe under it, a handle over a label.
- **Moving a point freely** (`ui/free-move.js`): a double click picks it up, it follows the pointer with no button held, and the next click puts it down as one step of undo. Escape, a right click, another key or a change of the sheet puts it back.
- **Pulling a pipe** (`ui/pull.js`): round arrows stand round the selected point or spot, one for each free direction; the 45° ones only while Shift is held. An arrow dragged out draws a pipe, a click on it adds 3 squares. A box takes the metres. Pipe and length are
  one step of undo.
- **Fitting**: a selected corner, tee or end has a small choice beside it.
- **Picking** (the table's path, splitting): a line at the top says what to click; Escape leaves.
- **Several routes**: Shift, Ctrl or Cmd and a click. The right bar then has only **Merge** and **Delete**.
- **Right**: edits what is selected. A route: name, reverse, duplicate, trash, floor, DN for all, turn, mirror, split, start and end (with unjoin, and the settings of a tank or pumps), and its pipes with length, DN and − and + for the drawn length. A riser: its floors,
  length, DN and free ends. The DN fields are PDF Measure's (`ui/size-fields.js`).
- **Keys**: Ctrl+S, Delete, Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z, Escape, ? for help. Delete on a selected pipe closes up what follows; on a corner or end it does nothing.

## 7. Later

Two-pipe systems (supply and return): see PLAN.md, "Planned for later".

## 8. Code

Ground rules as in [ARCHITECTURE.md](ARCHITECTURE.md). Everything in `js/iso/` is pure except `main.js`, `draw-svg.js`, `draw-pdf.js`, `hand-over.js` and `ui/`.

```
js/core/xlsx.js, pipe-rows.js     Excel workbooks; routes of a file -> pipe-list rows
js/iso/pipe-list.js, summary.js   the pipe list and the Summary sheet
js/iso/paths.js, sections.js, table-rows.js   paths, points and sections, the rows of the table
js/iso/layout.js, crossings.js, labels.js     rows -> grid squares; gaps; label places
js/iso/model.js                   every action on the sheet: the door to the model-*.js modules
  model-base  the state, how pieces hang together, the rows out      model-load   rows in
  model-join  join, unjoin, reverse                                  model-move   taking ends apart and moving them
  model-edit  floors, settings, routes, pipes                        model-merge  routes made one
  model-pull  pulling, sliding, fittings, new routes                 model-point  a point moved freely
  model-hand  the layout by hand, and the sheet of a state           model-view   hiding, path, moved labels
  model-checks  what is worth a look
js/iso/heights.js, ends.js, route-names.js    riser lengths; tanks and pump sets; telling names apart
js/iso/invariants.js, save-file.js            what holds for every state; the sheet file
js/iso/sheet.js, text-width.js    everything -> one list of lines, shapes and texts
js/iso/draw-svg.js, draw-pdf.js   that list -> screen and PNG, or PDF
js/iso/hand-over.js               PDF Measure -> Isometric gen, both sides
js/iso/ui/                        store, stage (zoom, selecting, drags, picking), pull, free-move, floors (left), inspector (right), topbar, save-load, import
```

`js/iso/ui/stage.js` is one very long function. Split it (dragging, picking, handles) when that screen is next changed, not before.

## 9. How it is checked

- Unit tests with invented data: counts and lengths of the list equal `projectTotals`; written rows read back the same; every refusal names its row; bends add up the same with risers shown or hidden.
- The model: one test per rule, and long random runs of actions after which the invariants hold and metres and fittings changed only where the action says.
- Browser tests: `tests/e2e/iso-*.test.mjs`.
- **Private examples**: two finished sheets and the blank one, with rows and expected tables in the project document `claude/isometric-examples.md`. The page must give those tables. Nothing from them goes into the repo.
