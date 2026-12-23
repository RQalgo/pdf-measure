# Isometric gen: what it does and how it is built

Approved by the user on 2026-12-23. Built so far: the pipe list (section 1) and Export. Rounds and tasks are in [PLAN.md](PLAN.md). Change this file in the
same pull request when something is built differently.

**Purpose.** The team draws an isometric sheet by hand for each pump set: the pipe path on an isometric grid with lengths, and a table
of distance, bends and tees below it. Isometric gen makes that sheet from the routes traced in PDF Measure, from a CSV, or from rows
typed by hand, and joins the floors of a building into one system.

It is a page of its own (`isometric.html`), opened in a new tab by an **Isometric gen** button at the top right of PDF Measure (left of
Help), so open drawings stay as they are. It never needs a PDF. All examples and numbers in this file are invented.

## 1. The pipe list (CSV)

One flat list, one header row, one row per pipe between two fittings, in flow order. It is the only table in the file. PDF Measure
exports it, Isometric gen reads and writes it, and a person can type it in Excel. It replaces the two-table export of round 4.

| No. | Floor | Route | Direction | Length (m) | DN | End | Branch | From |
|---|---|---|---|---|---|---|---|---|
| 1 | B2 | Route 1 | N | 3.20 | 100 | Tee | E | Pump |
| 2 | B2 | Route 1 | N | 6.00 | 100 | Elbow 90 | | |
| 3 | B2 | Route 1 | E | 2.50 | 100 | Elbow 90 | | |
| 4 | Riser | | Up | 18.00 | 100 | | | |
| 5 | B2 | Route 2 | E | 4.00 | 50 | Fitting | | 1 |

| Column | Values |
|---|---|
| No. | Any whole number, used only by From. Anything else counts as blank. May be blank or out of order (a row inserted in Excel); the order of the rows is what counts. Two rows with one number is an error only if a From uses it |
| Floor | Free text. `Riser` marks the pipe between floors |
| Route | Free text, may be blank |
| Direction | `N NE E SE S SW W NW Up Down`. N is the top of the drawing sheet, not true north |
| Length (m) | Metres. `3.2 m` is fine; `3200 mm` and `3,2` are refused with an example, as everywhere in the app. Blank: see "Checks" |
| DN | A size, `DN100` is fine, may be blank. Same standard sizes and rounding as the DN field (`core/dn-sizes.js`), and it says so |
| End | What is at the end of the pipe: blank, `Tee`, `Elbow 90`, `Elbow 45`, `None`, `Pump`, `Tank`, `Fitting`. Also `Tee (straight)` and `Tee (branch)`. Only the tees and elbows count |
| Branch | For a tee: the direction its branch leaves, same words as Direction. May be blank |
| From | Blank: follows the row above. A number: leaves the tee at the end of that row. `Pump` or `Tank`: the list starts here with that symbol. `Start`: a new piece that is not joined to anything yet |

**Elbows follow from the directions.** The export writes them so the file reads well; they can be left out when typing. With End blank, a
change of direction of 45 is a 45° elbow, 90 or 135 a 90° elbow (the same limits as `core/bends.js`), and 180 is an error. `None` means a
turn that counts nothing. The next pipe of a row is the row below it when that row's From is blank. Up and Down are 90 from the eight
directions and 180 from each other.

**A plain `Tee`** is straight when the next pipe goes on in the same direction and a branch tee when it turns. At the end of a path (no
next pipe) it is straight when a pipe that leaves it by From goes on in the same direction, or none leaves; else a branch tee. One
function says this (`plainTee`), for writing and reading.

**When End and the directions disagree**, End decides the count, Direction decides the drawing, and the row is marked with a message
that says what is wrong and what is counted ("Row 7: End says Elbow 90, but the pipe goes straight on. The elbow is counted, the drawing
follows the directions."). A mark never stops an import. Disagreeing are: an elbow word with another turn to the next
pipe (also 180); `Tee (straight)` or `Tee (branch)` where the plain word would mean the other and there is a pipe to compare with;
`Pump`, `Tank` or `Fitting` on a turn. `None` never disagrees. 180 is an error only when End is blank.

**Also marked:** a Branch on a row whose End is no tee (none is counted); a Branch back along the pipe, the way the next pipe goes, or, on a
straight tee that no pipe leaves that way, straight on; a blank From on a row whose Route differs from the Route of the row above (both
filled in): is its From missing?

**Reading** (`js/iso/pipe-list.js`): columns are found by header name in any order, case ignored; unknown columns are ignored and named.
Without a header row the order above is assumed. Comma, semicolon and tab are accepted, with or without a byte order mark, so rows pasted
from Excel work; the delimiter is the one that fits the header. A file is decoded as UTF-8, as UTF-16 when it has that byte order mark,
else as windows-1252, which is how Excel saves a plain CSV (`decodeText`). An export from before this change is refused with "Export it
again from PDF Measure". The name guard against formulas (`rowsToCsv`: one apostrophe before a name that starts, after any apostrophes, with
`= + - @`) is undone when reading. A header without a From, End or Floor column is noted, with what follows from that.

- A header is recognised by its names ("No", "No.", "Length", "Length (m)"). A header without a Direction or a Length column is refused,
  naming it.
- Values are matched without case, spaces, degree signs, brackets, dots and hyphens (`90° elbow`, `Elbow 90°`, `North`, `Tee straight`).
- Empty rows are skipped. Row numbers in messages count as Excel does: with a header, it is row 1.
- The first row with a blank From counts as `Start`. Nothing is filled in from the row above.
- A length of 0 is fine, a negative one is not.

**Checks.** A row that can't be read (direction, length, DN, or a From that names no earlier tee) stops the import; every such row is
listed by row number and nothing is loaded. So do a row with more cells than the header (without a header, a filled cell beyond the ninth),
usually a comma in a number or name, and signs of a lone quotation mark, which would take in the rows after it: a quote never closed, text
after a closing quote, or a tab inside a quoted cell of pasted rows. A blank length is allowed: the pipe is drawn one square long with "?", and its section says the
distance is incomplete. A blank DN groups by itself as "-". A DN that is not a standard size is rounded and noted (sizes from 1301 to 2400, which only a save
file can hold, are kept).

### What PDF Measure writes

- **Direction.** A run's direction is the straight line from its start to its end on the page. All routes of a page are first turned by one
  angle of at most 22.5°, the length-weighted best fit to the eight directions, so a building drawn askew still gives N and E. Then each is
  rounded to the nearest of the eight. Beside a swept bend the line is taken from where the bend before the run is over to where the bend
  after it begins.
- **End.** Always what PDF Measure counts (`routeFittings`), so the counts of the list equal the app's totals. An elbow is always written
  with its word; a free end is blank. A tee is written plain, or as `Tee (straight)` / `Tee (branch)` when plain would read as the other
  kind. A turn corrected to "not an elbow" does not split a run, as today.
- **Counted once, as stored.** Runs and fittings come from `routeBreakdown` of the route as it is stored. A route written the other way
  round is that sequence reversed (rows, ends, directions turned by 180), never the reversed route counted again, because a few shapes
  count differently the other way round. DN is the size typed for the run (`runSize`).
- **A fitting with no pipe before it** (two fittings in one place, or a tee at the start of a route as written) has a row of its own with
  length 0.00 and the direction and DN of the pipe that arrives there, else of the one that leaves. Round a closed loop the last pipe
  arrives at the start. Such a row takes no squares in the drawing.
- **Branch.** From `teeFrame(...).third` (`core/tee-branch.js`), turned and rounded like a direction; it is an absolute direction, so
  writing the route reversed does not change it. A hand-placed tee without one takes that of the automatic tee it replaces. Blank when unknown.
  When exactly one route leaves the tee by From, Branch is the direction of that route's first row.
- **From and which way a route is written**, in this order: its start is on another route's tee: as it is, From that row. Else its end is:
  reversed, From that row. Else `Start`, reversed when its start is on its own middle, or when it owns a three-way tee at its start and
  none at its end (so it ends with the tee). An end that only meets another end makes no link. An end is on a tee when the app joins it
  there, or a tee placed by hand is at that place (`routeFittings` gives such a tee the automatic ones it `replaces`).
- **Ends left open**, named after Export: the second end of a route that is on a tee; an end on the route's own middle; an end on a pipe
  where the app counts no tee (a corner corrected to an elbow).
- **Order.** Pages in order. On each, the routes that start with `Start`, in list order, each followed by the routes on its tees (in
  order along it), each with theirs. A route left over whose other end is on a tee already written starts there. Routes that start on each
  other in a circle: the first route of the circle in the list begins with
  `Start`, and the routes hanging on the circle keep their From.
- **Routes that only meet end to end** are two starts. The message after Export names the first such pair and the number of others, to be merged.
- **Three ends at one place:** the route that owns the tee ends with `Tee`; the other two leave that row.
- **Floor.** PDF Measure knows no floors, so it writes `Page 1`, `Page 2`. The name is typed in Isometric gen or in Excel.
- **Route without a scale:** lengths are blank (0.00 on a row with no pipe) and the export message names it.
- Lengths have two decimals. The file keeps its name, "<PDF name> - pipe lengths.csv". The message after Export names at most two
  routes of each kind and the number of the rest.

## 2. Getting routes in

- **From PDF Measure.** The button opens the page and hands over the routes of all open files as pipe-list rows, the same rows the export
  writes, so there is one reader and one set of checks. Use `postMessage` between the two tabs, checking origin and source; store nothing in the
  browser. The tab's name includes the path, so stable and dev never share one. If the sheet already has content, ask: replace, add, or cancel.
  The routes are sent once per click; a tab that is already open is not loaded again, and a blocked tab is reported.
- **Loaded lists** (`js/iso/sources.js`): No. and From are renumbered, so numbers never clash. Each Floor of a list but Riser has a name box; an empty
  box keeps the Floor as it is. Ticks go by floor and route name: a row without a Route belongs to the route above it in the path, a riser to the
  floor it comes from, and a list without route names has no ticks. Leaving a route out changes no count: its tee stays and gets a stub, what
  followed it starts anew, and where the shorter list would read differently, End is written in words.
- **Load CSV**: one or several files, or drop them on the page. **Paste**: rows copied from Excel.
- Each page or file becomes a group with a box for its floor name, and each route a tick to include it.

## 3. The drawing

- **Axes.** N goes up to the right, E down to the right, S down to the left, W up to the left (all 30° from horizontal), Up and Down vertical.
- **Not to scale.** A straight pipe is drawn `max(1, round(1.6 × √metres))` grid squares long. This follows the hand-drawn sheets within
  one square on nearly every pipe. A straight pipe is a stretch of rows with one direction and one DN, through tees; its squares are shared among
  its rows, at least one each.
- **45° pipes** lie off the grid lines, or SE and NW would look like risers. They are drawn halfway between the N-S axis and their true
  isometric angle: SE and NW at 60° from horizontal (SE down to the left, NW up to the right), NE and SW at 15° (NE up to the right, SW down to the left).
- **Risers** are drawn as long as needed for the floors not to overlap, at least 4 squares. Short vertical pipes on a floor use the normal rule.
- **Grid.** NE and SW pipes are drawn in steps of two (about 16°), so what follows them stays on the grid lines. A diagonal step counts as 1.75
  squares. A From that names a row which isn't drawn starts a new piece.
- **Keeping things apart.** Where a corner, tee or symbol would lie on a pipe it is no part of, two symbols on each other, or a pipe across a tank,
  straight pipes are made a little longer or shorter. This is tried a fixed number of times, so a very large list is only partly tidied.
- **Tank.** 4 squares N to S, 5 E to W, 3 high. A `Down` pipe ends in the middle of the top; other pipes meet a side. On the three sides that can't be
  seen (north, west, bottom) the box stands off so that the pipe's end is on its outline. A diagonal pipe counts as the nearest axis.
- **Labels.** One length per straight pipe, its total, one decimal. Placed automatically: try places along both sides of the pipe and take the one
  that crosses the fewest pipes, symbols and labels. Point names are placed first.
- **Symbols.** Pump: circle with a triangle. Tank: a box. Fitting: a small ellipse, larger at the end of the main path. A tee whose branch isn't
  in the list gets a short stub with an ellipse; a branch that is in the list and ticked is drawn in full instead.
- **Points.** Numbered from the pump: at each riser (one number, shown at both ends) and each change of DN, and at a tee whose branch is drawn. Names can be changed.
  A riser stretch with no point inside it has one number; if one end already has a name, only the other end is numbered. A pump or tank in the middle of
  a path keeps its name instead of a number. A tee whose branch is drawn gets a point but does not split the section of the pipe running through it.
- **Path ends** are called Pump, Tank or Fitting, otherwise Start and End, or "Start of Route 2" and "End of Route 2" when the list has route names;
  those last names are written on the drawing only when there is more than one path.
- **Pieces not joined** (`Start`) are drawn one below another.

## 4. The table and the totals

**Section table**, under the drawing on the sheet: Section ("Pump to Point 1"), Floor, DN, Distance (m), and the fittings.

- A new section starts where the floor or the DN changes, and where a branch starts.
- **A fitting counts in the section of the pipe it ends** (user: any rule, as long as it is always the same). So a bend at a change of size, or at the foot
  of a riser, belongs to the section before it.
- **Risers** have their own row and show their length. A switch, **Show riser lengths**, hides both. The bend at the end of a hidden riser then counts in the
  next section, so bends never disappear from the table, and a line under the table says "Riser lengths not included".
- **Fittings switch:** *Bends and tees* (two columns) or *Detailed* (90°, 45°, tees straight, tees branch).
- A distance with a blank length in it shows the known part and `+ ?`. A section made only of rows with no length and no fittings is left out.
- Only what is in the list is counted. A small vertical drop counts when it has a row (`Down`), and the app never adds one by itself.

**Totals**, beside the sheet: by floor and DN (sections of one floor and size added together), by route, and overall. These take over from the summary
part of the old export. They become the second sheet of the Excel file planned for later.

## 5. The sheet

A4 portrait: frame, underlined title, isometric grid, a line, the table on the same grid, a footer. Measured from the team's blank sheet, in points from the
top left of 595 × 842: frame 28 to 567 across and 28 to 814 down; title centred at about 98 with its line at 105; grid from 109 to 782; dividing line at about 598;
footer centred at about 793; grid square 14.2 along the axes.

- The dividing line moves up when the table needs more rows. The square shrinks to fit the drawing, down to 8 pt; below that the page says the drawing is too large.
- Names that don't fit their column are cut short with "...". If the table alone is too long for the sheet, the rows that fit are drawn and the page
  says how many are left out. Text widths come from one Helvetica table, for the screen and the PDF alike; a character the PDF font can't show becomes
  "?" and is reported.
- The title and the footer are typed by the user. **The repo is public: no company name or logo in the code, tests or docs.**
- Output: PDF (vector, one click), PNG, and the pipe list as CSV. For the PDF use `pdf-lib`, stored in `vendor/` and loaded only when a PDF is made.
- Screen and PDF are drawn from one list of lines, shapes and texts, so they cannot differ.

## 6. Editing (round 10)

- **Joining floors.** Each route is a block in a list. Put blocks in order, reverse one traced against the flow, turn a floor by 90° steps when its sheet
  lies another way. Between blocks on different floors a riser is added; its length comes from floor heights typed once, or is typed.
- **On the drawing.** Click a pipe end, press a direction key (N, S, E, W, U, D as in the list, or click one of the arrows shown), type the length, Enter; the next
  pipe starts there. Insert a pipe, delete one (what follows closes up), change its length, DN, end symbol or branch.
- **In the table** beside the drawing: the same columns as the CSV, always in step with the drawing. Paste from Excel works.
- Undo and redo for everything.

## 7. Saving and fine adjustment (round 11)

- A save file of its own (text, checked like the PDF Measure one, with a version number): list, title, footer, floor heights, switches, names and adjustments.
- Drag a label; stretch or shorten a pipe on the drawing without changing its length; move a whole floor. **Tidy** goes back to automatic.
- A small gap in the pipe behind where two pipes cross.

## 8. Code

Same ground rules as ARCHITECTURE.md: plain modules, no framework, relative paths, `textContent` only.

```
isometric.html          shell of the page
css/iso.css             its styles; colours and controls come from app.css
js/core/pipe-rows.js    routes of a file -> pipe-list rows (pure); used by Export and by the button
js/iso/pipe-list.js     read, check and write the list (pure)
js/iso/paths.js         which rows form a path and where each path starts (pure)
js/iso/layout.js        rows -> positions in grid squares (pure)
js/iso/sections.js      rows -> points, sections, totals (pure)
js/iso/sources.js       the loaded lists, floor names and ticks -> the rows of the sheet (pure)
js/iso/hand-over.js     PDF Measure -> Isometric gen over postMessage, both sides
js/iso/labels.js        label placement (pure)
js/iso/text-width.js    Helvetica widths; cutting a text to fit (pure)
js/iso/sheet.js         positions, table and titles -> one list of lines, shapes and texts (pure)
js/iso/draw-svg.js      that list -> screen and PNG
js/iso/draw-pdf.js      that list -> PDF
js/iso/main.js          wires the page
```

- `tools/build-site.sh` puts the DEV label on `index.html` and `isometric.html` of the dev version, and stops if stable's has one. A branch without
  `isometric.html` yet still builds.
- The PDF Measure save file does not change in round 9, so `SAVE_VERSION` stays.

## 9. How it is checked

- Unit tests, invented data: the list's counts and lengths equal `projectTotals` for generated files with branches, reversed branches, skewed pages, corrected elbows and
  corner tees; write then read gives the same rows; every refusal names its row; bends in the table add up to the same number with risers shown or hidden, and in both fitting views.
- Browser tests: button to sheet, CSV and paste to sheet, PDF opens and holds the table's texts.
- **Private examples.** Two finished sheets and the blank one are kept outside the repo, with the rows and expected table of each in the project document
  `claude/isometric-examples.md`. The page must give those tables. Nothing from them goes into the repo.
- The acceptance kit reads the exported CSV, so it must be updated for the new list in round 9 and sent to the user.
