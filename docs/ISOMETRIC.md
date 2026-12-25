# Isometric gen: what it does and how it is built

Approved by the user on 2026-12-23, and changed the same day: the page is an editor, not a set of lists. Built so far: the pipe list (section 1),
Export, the drawing, table and sheet, and the model behind the page. Rounds and tasks are in [PLAN.md](PLAN.md). Change this file in the same
pull request when something is built differently.

**Purpose.** The team draws an isometric sheet by hand for each pump set: the pipe path on an isometric grid with lengths, and a table
of distance, bends and tees below it. Isometric gen makes that sheet from the routes traced in PDF Measure, from an Excel or CSV file, or from rows
typed by hand, and joins the floors of a building into one system.

It is a page of its own (`isometric.html`), opened in a new tab by an **Isometric gen** button at the top right of PDF Measure (left of
Help), so open drawings stay as they are. It never needs a PDF. All examples and numbers in this file are invented.

## 1. The pipe list

One flat list, one header row, one row per pipe between two fittings, in flow order. PDF Measure exports it, Isometric gen reads and
writes it as the first sheet of an Excel file, and a person can type it in Excel. It replaces the two-table export of round 4. CSV files,
old exports among them, are still read; the app no longer writes them.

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

**The workbook** (`js/core/xlsx.js`, `pipeListSheet`, `js/iso/summary.js`).

- Sheet **Pipe list**: the nine columns; the header bold on grey, frozen, with a filter. No., Length (value and format with two decimals),
  DN and a From that is a number are number cells; all else are text cells with the text format, so `1-2`, `0012` and `=x` stay what they are.
  The Floor and Route columns have the text format as a whole, blank cells too, so a `1-2` typed there later stays text.
  A name needs no apostrophe there, except one that starts with `'` and then `= + - @` after any more apostrophes: it gets one, so reading
  gives it back.
- Sheet **Summary**: values, not formulas. The first line says that it was made from the list when it was downloaded. Then blocks with a
  title, a header and a total row: the grouping columns, Distance (m), Bends, Tees, 90°, 45°, Tees straight, Tees branch, Note. A blank DN
  is "-". A group with blank lengths has the known part as its distance and "Some lengths are not known"; with nothing known the cell is
  empty. Sums are of full lengths, shown with two decimals. Groups stand in the order they first come.
  - From PDF Measure: **By page and DN**, then **By route** with its page. What a row counts is `endKinds`.
  - From Isometric gen: **Table on the sheet**, the sections of the table as it shows (names, path, hidden routes, Risers switch), with a
    line under the title when the table follows a path or something is hidden; then **By floor and DN** (its figures in the same columns) of the whole list, from `tableOf` with
    risers, so a set of pumps and the bend at a riser's foot count as they do on the sheet. There is no block by route, because that bend
    is in the riser's row.

**Reading a workbook.** Any that Excel, LibreOffice or openpyxl saves: the ZIP's central directory, stored or deflated parts, shared, rich
and inline strings, any namespace prefix. Formulas give their stored value; one without is refused by its cell. Only a decimal or exponent
number counts as a number. An old `.xls` or protected file, a damaged one, one too large when unpacked (64 MB, or 2 million cells) or one
with a cell of more than 32,767 characters is refused with a sentence. The sheet read is **Pipe list**,
else the first whose first filled row has a Direction and a Length column, else the first with anything on it; never **Summary**. Its cells
go through the same checks as text, with rows numbered as Excel shows them. What differs, for a workbook only:

- Another sheet (except Summary) that looks like a list is not read; this is noted and shown at once after loading.
- **Number formats** count in the list's own columns, for typed numbers and formula results alike. A date or time, a percentage, a
  scaling comma, or letters shown with the number (other than an `m` after it) stop the import with the row, the column and what to do:
  the figure stored is not the one the person sees. Zeros in front (`0000`) in Floor or Route are read as shown, and `DN` shown with a number in the DN column is fine.
- A title above the column names (they are within the 10 rows after the first filled one) is refused: delete the rows above them.
- Cells to the right of the header's columns (a remark) are ignored, and the rows are named in a note, where text refuses a row with
  too many cells. A row with a blank From and a From value just right of the list is refused: it looks pushed one cell over.
- A column with cells under a blank title is ignored with a note, and a missing DN column is noted like a missing From, End or Floor.

**Reading** (`js/iso/pipe-list.js`): columns are found by header name in any order, case ignored; unknown columns are ignored and named.
Without a header row the order above is assumed. Comma, semicolon and tab are accepted, with or without a byte order mark, so rows pasted
from Excel work; the delimiter is the one that fits the header. A file is decoded as UTF-8, as UTF-16 when it has that byte order mark,
else as windows-1252, which is how Excel saves a plain CSV (`decodeText`). An export from before this change is refused with "Export it
again from PDF Measure". The name guard against formulas of the CSV files (one apostrophe before a name that starts, after any apostrophes, with
`= + - @`) is undone when reading. A header without a From, End or Floor column is noted, with what follows from that.

- A header is recognised by its names ("No", "No.", "Length", "Length (m)"). A header without a Direction or a Length column is refused,
  naming it.
- Values are matched without case, spaces, degree signs, brackets, dots and hyphens (`90° elbow`, `Elbow 90°`, `North`, `Tee straight`).
- Empty rows are skipped. Row numbers in messages count as Excel does: with a header, it is row 1.
- The first row with a blank From counts as `Start`. Nothing is filled in from the row above.
- A length of 0 is fine, a negative one is not.

**Checks.** A row that can't be read (direction, length, DN, or a From that names no earlier tee) stops the import; every such row is
listed by row number and nothing is loaded. So do a row with more cells than the header (without a header, more than nine cells, even blank ones; in pasted rows only a filled one),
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
- Lengths have two decimals. The file is named "<PDF name> - pipe lengths.xlsx". The message after Export names at most two
  routes of each kind and the number of the rest.

## 2. The model, and getting routes in

`js/iso/model.js` holds what is on the sheet. A state is never changed: every action gives a new one that shares what stayed the same, so
undo is a list of states.

- **Floors**, from bottom to top, each with a name and, when typed, its finished floor level in metres (`ffl`).
- **Pieces**: routes and risers, each a chain of pipes. A piece that is not joined to anything before it is a *root*; any other begins at the
  end of a pipe (`from`). A riser's pipes are Up or Down, several when a tee is on it. **A route is on one floor. Different floors are only
  ever joined by a riser.** The level of a point is the floor of any route that ends or starts there; a point of a riser that no route
  touches has none. Routes joined directly to each other, or leaving the same point of a riser, are a *floor group*; everything joined
  together is a *component*.
- **Tanks and pump sets** (`ends.js`). A pipe whose End is `Tank` or `Pump` may have `tank` or `set`, and a piece `startTank` or `startSet` for its
  start: `tank` is `{ shape: Box|Round, length, width, height (2 to 12 squares), join: Top|Middle|Bottom }`, `set` is
  `{ pumps: 2 to 6, join: Left|Centre|Right }`. The usual ones (a box of 5 by 4 by 3 joined in the middle; one pump) are left out. They belong to
  their end and stay with it through reverse (Left and Right then change places, so the drawing stays), mirror (the same), a quarter turn
  (length and width of a box change places), split, cut, duplicate, removed pipes and undo; a join hands them to the pipe that takes the
  word over and unjoin hands them back. The pipe list has no place for them.
- **Settings**: title, footer, `project`, `date`, `drawnBy` (free text), `detailed`, `showFloor`, `showDn`, `showRisers`, `showFlow`. **`placed`**: null, or the hand-made layout
  (section 3). **`hidden`**: the floors and routes that don't show (`none` stands for the routes without a floor). **`path`**: null, or the
  two ends picked for the table (section 4). **`labels`**: the labels that were moved by hand (section 3).

### In: pipe-list rows (`addRows`)

- A path is cut where the row is or isn't a riser, the floor changes or the route name changes (a blank Route belongs to the route above), and
  where a branch starts. Routes without a name are "Route 1", "Route 2", ...
  A name that someone chose is kept, also twice.
- **Telling routes apart** (`route-names.js`). A default name ("Route n") is never renumbered because another source has it. When routes of
  different sources have the same one, each gets what tells the sources apart: "Route 1 (p2)" for pages of one file, "Route 1 (A)", "Route 1 (B)"
  for files, both when needed ("Route 1 (A, p2)"). A file's name never goes into a route's name, only its letter. A file has one letter on the
  whole sheet (A to Z, then AA), given in the order in which the files came; it keeps it while a name made here says it, and a new file takes the
  first one free. Two files never share one, and typed names don't count. A route already on the sheet gets its suffix when the clash arrives.
  The same source sent again: "Route 1 (2)". A route keeps its default name beside the suffixed one (`auto`, `copy`); renaming it drops both,
  and a typed name is never touched. A sheet saved with the older names (the file's name in the suffix) loads as it is, and gets letters when
  a later load renames that group.
- A Floor name is a floor, matched without case. A blank one and what PDF Measure writes (`Page 3`) are none: those routes wait for one. A
  blank one joined directly to a named one is that floor. A new floor goes right above or below the floor a riser joins it to (Up / Down);
  one with no riser to a known floor goes on top.
- A floor change without a riser row gets a riser of blank length, and this is told ("Row 7: Level 2 follows Basement 1 without a riser, so
  one without a length was added").
- An End word that says what a blank would say is stored as blank ("automatic"). Every end counts what it counted in the list, except
  beside an added riser.
- A `Riser` row that is neither Up nor Down is a level pipe without a floor.

### Out: `rowsOf`

For the drawing, the table and the Excel file. Components in order, those that start at a pump first; a piece, then what goes on from its far end
with a blank From (the first listed when several leave there, and its End is then a tee), then its branches in order along it. Riser rows
have Floor `Riser` and no Route. The rows always read back without errors: a pipe that doubles back with a blank End is written `None`.

### Actions

- **A new sheet** has one empty floor, "Floor 1" (opening the page, and Replace). While that floor is untouched (that name, no level, no routes) it
  gives way to a list that names floors of its own. An untouched new sheet is not unsaved.
- **Floors**: add ("Floor n", on top), rename (not to another floor's name, "Riser" or what PDF Measure writes, `Page 3`), move, set or
  clear the level, remove (its routes are then without a floor). **Floors sort themselves** when a level is typed, changed or cleared: those
  with levels stand in the order of their levels, equal ones as they were, and one without stays right above the floor it was above. A move
  that would go against typed levels is off. Risers then follow as after a move. Loading a saved sheet never reorders.
- **Riser lengths.** A riser pipe with no typed length is automatic where its height is known (`riserHeights`): from the levels of its two
  floors, else from typed riser lengths between floors that agree, added up over floors in between. Typed lengths of other pipes on the
  same riser between the same floors are taken off. What is found is never stored, so it follows later changes; clearing a typed length
  makes the pipe automatic again. A floor without a typed level shows the level that follows from the others.
- **A typed riser length that a join cuts in two** is shared by position, and both shares are marked as guesses (`guess`). They are shown
  grey and counted, but say nothing about other risers; their sum still does. As soon as the floors say the height of one part, it gets that
  and the other the rest. Typing one share leaves the rest to the other, and leaving again gives back the typed length.
- **Risers and floors**: each riser pipe goes between the nearest known levels before and after it on the riser, and points the way the
  order of the floors says; one with no known floors on both sides goes the way of its neighbour. This is set again after the floor order
  changes, and after a change in the component that was changed only. A riser that starts on another riser has the level of that point,
  or none. Where the order would make some pipes go up and some down, the riser keeps its direction and the checks say what is wrong: it
  is never made to double back.
- **Partway up a riser** (a point it goes on from, with no floor yet) only a floor strictly between the known levels before and after it
  may be joined; with one known, a floor on that side the riser goes to. Else the join is refused ("Level 2 is not between Basement 1 and
  Level 1. Join it to the end of the riser.") and the place does not light up while dragging. A route without a floor may join.
- **Floor of a route**: the whole floor group goes along. The routes of one source that have none can be put on a floor together.
- **Join** the start or end of a piece to the end of a pipe, a point along a pipe, or the free start of another component:
  - along a pipe, it is split there with a tee and its metres shared by position (one decimal, same sum); so near an end that one share
    would be nothing, it is joined at that end;
  - on the end of a pipe in the middle of a route, its End becomes a tee; on a free end the route just goes on (a `Fitting` there gives
    way, a `Pump` or `Tank` at the joined start moves to that point);
  - a pump or tank in the middle of a route refuses a join there ("There is a pump here. Join beside it."). Where only one of two things
    can be at a point, the one already there stays and a note says which was left out;
  - a dragged end on a free start: the other side goes on from it. Otherwise one side is turned round: where either can be, the one
    without a pump, so flow leaves the pump, else the dragged one; when neither can, "Both already have a flow. Unjoin one of them first.";
  - where a route at the point is on another floor, a riser of blank length is put in, also at a point of a riser. A route without a floor
    takes the other's. On a point of a riser that no route touches the join is direct.
- **Unjoin** puts back what was there before the join: the End word (blank, `None`, `Fitting`, an elbow), once nothing leaves the point,
  and the pump or tank at the start of the piece. A tee that was there on its own stays one. An End set by hand afterwards stays. A riser
  that the join made for this route goes with it when nothing else is on it; with other routes on it, it ends at the last of them and counts
  as made for that one. A riser that was loaded or added by hand is never removed by unjoining, unjoining it only frees it.
- **Remove** a route or riser: it is unjoined first, so no riser, tee or cut pipe is left behind. What left it becomes free, with the pump
  or tank it had before it was joined, unless a riser that stays still shows it. Removing a floor takes it from its own routes only.
- **Move an end** (`moveEnd`), joined or not: it comes off what it is joined to (`detach`), then joins the new target, or is left free and
  its part moves by that much, so that the gap shows. The far end of a riser that a join made stands for the start of the route it was made
  for, and a length typed on that riser stays when the new one is between the same floors.
- **The table's path** goes to the new tee when the tee it ends at moves with a branch. When an end of it is gone, the path is dropped and
  this is told.
- **Routes**: rename, one DN for all, start (none, pump, tank), end (none, pump, tank, fitting; a tee on a free end gives way, which is
  told; a fitting is remembered while a turn has made that end the start), reverse (a root with a free far end; what is at a point stays there), turn by a quarter and mirror (the floor group, Branch words
  too), duplicate (counts as the original), remove, split in two at a corner or along a pipe (both parts stay joined), add a riser on a
  free end.
- **Merge** (`model-merge.js`): routes on one floor that follow each other end to start, named in any order, become one. The first in the flow
  gives the name; lengths and DN stay with their pipes, what else leaves them stays, and a pump or tank at the outer ends stays. Each
  former joint counts what it counted before (a tee stays with its kind), so the totals of the table stay. Refused for routes on different
  floors, for a branch and for routes that aren't joined, each with a sentence.
- **Tank or set of an end** (`setItem`): changes the shape and size of the tank, or the pumps, at a free start or end.
- **Hide and show** a floor, a route or the routes without a floor. A riser is hidden when all the routes at one of its ends are.
- **Path**: two ends of pipes, in one joined part, or none.
- **Pipes**: direction, length, DN, End, Branch; insert before or after, split in half, cut the route in two, remove (what follows closes
  up; a pump or tank at the removed end moves back with it, or a note says why it can't, and the removal is refused where a tee would have
  to take a pump's place). A changed direction or neighbour makes an elbow word beside it automatic again. A riser takes only length, DN
  and drawn length. The page offers pulling, sliding, the fitting, length, DN and removing; setting a direction or Branch, inserting and halving
  a pipe stay in the model, with no control of their own.
- **Pulling** (`model-pull.js`). A *place* is an end or start of a pipe, or a point along it; one point has one name. `directionsAt` gives the
  directions in which no pipe leaves it: none where a pump or tank is passed, no Up or Down on a riser. `pull` adds a pipe of so many drawn
  squares, its length blank, its DN that of the pipe it leaves; a drawing not yet placed by hand is placed first, so nothing else moves.
  - From a **free end or free start** of a route, the same route goes on, and a pump, tank or fitting there is at the new end.
  - From a **corner, a tee, or along a pipe** a new route starts there, on the same floor, with its tee. Along a pipe the pipe is cut at a whole
    square and its metres shared by where, as a join does (a pipe of one square gets one longer).
  - From a **riser** a route starts. It has no floor unless routes at that point already have one. At the foot of a riser that starts the
    drawing, the new route leads into it and takes its pump or tank.
  - Up or Down from a route is a vertical pipe on that floor, not a riser.
- **Sliding** (`slide`). A corner or a pipe moves along the grid and only drawn lengths change, each staying at least 1 (a riser pipe 2). A move
  of a·d1 + b·d2, d1 and d2 the ways of the pipe before and the pipe after, makes the one before longer by a and the one after shorter by b,
  and what comes before and what follows move along. Where the two run the same way or against each other, the rest stays.
- **Moving a point freely** (`movePoint`, `model-point.js`). A corner, tee, joint or end moves by whole squares north and east, never up or down.
  Pipes stretch, there are no new bends: walking out from the point over everything joined to it, a N or S pipe takes up the north part of the
  move and passes the east part on to its other end, an E or W pipe the other way round; Up, Down, risers, 45 degree pipes and pipes drawn with no
  length pass all of it on. Where nothing is passed on the walk ends, so the rest stays exactly where it is. A pipe that would get a negative
  drawn length turns round (N becomes S), and a tee's Branch word that names it turns with it. Where it can't turn, it stays one
  square long and pushes its other end along: when it would have no length, lie on another pipe or on a tee's undrawn branch, or change an elbow or
  tee (beside a 45 degree pipe a 45 degree bend would become a 90). So a point can go anywhere; only a pipe over 600 squares is refused. Metres, DN, ends, fittings and joins stay.
- **Fittings** (`fittingAt`, `setFitting`). A corner: the elbow of its angle, or none (`None`). A tee whose branch isn't drawn: tee or none. A
  free end: nothing, pump, tank, fitting. A free start: nothing, pump, tank.
- **A new route** (`newRoute`): the next free "Route n", no floor, one pipe to the east of 5 squares and unknown length, below what is drawn.
- **Checks**: blank lengths, routes without a floor, parts not joined, a riser pipe between routes of one floor or against the order,
  a riser that goes past a floor to reach the one of a route partway up it (a floor given, or moved, after joining), routes of two floors
  that meet without a riser (only a loaded list can say that), an End that disagrees with the directions, and what
  loading told.

### Getting routes in

- **From PDF Measure.** The button opens the page and hands over the routes of all open files as pipe-list rows, the same rows the export
  writes, so there is one reader and one set of checks. `postMessage` between the two tabs, checking origin and source; the routes are not
  stored on the way. The tab's name includes the path, so stable and dev never share one. With more than one route PDF Measure first asks which to
  send, the selected one ticked. The counting is still done on the whole file: a tee stays when the route that made it isn't sent, a From
  that named such a route is `Start`, and an End whose plain word would now read differently is written out. If the sheet already has content, ask: replace, add, or
  cancel. The routes are sent once per click; a tab that is already open is not loaded again, and a blocked tab is reported.
- **Files**: one or several pipe lists, Excel or CSV, also mixed, by **Load list** or dropped on the page. **Paste**: rows copied from Excel.

### The sheet file

`js/iso/save-file.js` (pure). **Save** writes one text file, `<title>.isometric.txt` (`isometric.isometric.txt` without a title), shaped like
the PDF Measure save file: a few lines for people, which are not read back, then the data between two marks as JSON with
`format: 'isometric-gen'` and `version: 2` (version 1 is read too; 2 added `auto` and `copy` of a route, `project`, `date` and `drawnBy`, and `tank`, `set`, `startTank`
and `startSet`; a file of version 2 without the later ones loads with the usual values).

- It holds the whole state: floors with their typed levels, routes, risers and pipes, the settings with title and footer, the hand-made
  layout, what is hidden, the table's path, moved labels, notes and `nextId`. Not the selection, and no undo. Numbers keep every digit.
  What is worked out (automatic riser lengths, derived levels) is not in the state, so it is never written as typed.
- **Reading trusts nothing**: every field's type and range, the length of every list, the form of every id and key (so reserved words
  such as `__proto__` are refused), the known words for directions, Ends and starts, and the rules of `js/iso/invariants.js`: ids are
  unique and below `nextId`, every `from` names a pipe, nothing goes in a circle, floors exist, risers are only Up and Down, and whatever
  is hidden, on the path, placed or labelled exists. A file is loaded whole or refused whole with the reason, and the sheet on screen stays.
  A file of a newer version says to reload the page. A field this version doesn't know is refused too; the writer refuses to write one.
- **Limits**, the same where a value is typed, loaded from a list and read from a file: a length at most 10000 m, a floor level from -10000 to
  10000 m, a pipe drawn by hand at most 600 squares. Places in a hand-made layout are whole lattice points within 100000. The writer reads
  its text back before it is saved, so a file that could not be loaded is never written, and the reason is said. Floor names follow the
  rules of renaming, and a riser can be made for something else only (`madeFor`). A square under 2 pt is drawn without the grid.
- A value still being typed goes to the sheet on screen before another is loaded or routes arrive, and counts as unsaved when leaving.
  A save that ends after another sheet has come leaves that one without a file. One sheet file is dropped at a time.
- A PDF, a PDF Measure save file, a CSV and, in **Load**, a workbook are each told apart by their content and get a sentence saying what they are and where they
  go. PDF Measure's Load says the same about a sheet file.
- **Save** (Ctrl+S; Ctrl+Shift+S asks for a new file) asks where the first time in Chrome and Edge, then overwrites that file; elsewhere it
  is a download. **Load** takes a picked or a dropped file; with unsaved work on the sheet it first asks "Replace this sheet?". Loading
  clears undo. Replacing the sheet with routes from PDF Measure forgets the file, so Save asks where again. Ctrl+O does nothing.
- A sheet is **unsaved** while it differs from the last saved or loaded one, so undoing back to that counts as saved. Save then has a dot
  and the tab's title one too, and leaving the page asks first; otherwise it doesn't.
- **Recovery copy** (round 13, both pages; `js/ui/recovery.js`): unsaved work is kept in IndexedDB as the text of the save file, never with
  a drawing. It is written 2 s after the last change, at the latest every 10 s, and when the page is hidden, and deleted when the work is
  saved or undone back to the saved state. On opening a page the copies of pages that are no longer open (their Web Lock is free) are
  offered: Restore, Delete (twice), Not now. A restored sheet is unsaved and has no file; its old copy goes once the page has written its
  own. Routes that arrive from PDF Measure meanwhile wait for the answer. Kept 30 days, at most 10 for each page.

## 3. The drawing

- **Axes.** N goes up to the right, E down to the right, S down to the left, W up to the left (all 30° from horizontal), Up and Down vertical.
- **Not to scale.** A straight pipe is drawn `max(1, round(1.6 × √metres))` grid squares long. This follows the hand-drawn sheets within
  one square on nearly every pipe. A straight pipe is a stretch of rows with one direction and one DN, through tees; its squares are shared among
  its rows, at least one each.
- **45° pipes** lie off the grid lines, or SE and NW would look like risers. They are drawn halfway between the N-S axis and their true
  isometric angle: SE and NW at 60° from horizontal (SE down to the left, NW up to the right), NE and SW at 15° (NE up to the right, SW down to the left).
- **Risers** are drawn as long as needed for the floors not to overlap, at least 4 squares. Short vertical pipes on a floor use the normal rule.
- **Flow.** A small arrow on every straight pipe points the way of the flow (switch **Arrows**).
- **Hidden** floors and routes are left out of the drawing and the table. What leaves a hidden piece starts on its own.
- **Grid.** NE and SW pipes are drawn in steps of two (about 16°), so what follows them stays on the grid lines. A diagonal step counts as 1.75
  squares. A From that names a row which isn't drawn starts a new piece.
- **Keeping things apart.** Where a corner, tee or symbol would lie on a pipe it is no part of, two symbols on each other, or a pipe across a tank or
  set of pumps (or one of these on another), straight pipes are made a little longer or shorter. This is tried a fixed number of times, so a very large list is only partly tidied.
  Pieces that are not joined are each laid out as if alone, with their own tries, and the result is remembered by their rows, so an edit
  lays out only the part it changed. The tries of one part are also capped by the work they cost (about 80 ms), counted rather than timed,
  so the same list is always drawn the same way.
- **Tank.** A box, or a round one (a standing cylinder, its length the diameter), as long, wide and high as set (usually 5 squares E to W,
  4 N to S, 3 high). A `Down` pipe ends in the middle of the lid and an `Up` pipe under the bottom; other pipes meet a side in the middle, or
  towards the top or the bottom as set. Where that side can't be seen (north, west, bottom) the tank stands off just so far that the pipe's end
  is on its outline, so no end and no pipe up to it is ever hidden. A diagonal pipe counts as the nearest axis.
- **Set of pumps.** A manifold (a line of 3 pt) across the pipe in the plan, with 2 squares between pumps and each pump on a short pipe of
  2 squares: behind the point at a start, beyond it at an end (the suction side), pumps pointing the way of the flow. The route leaves the
  manifold at its left end, its middle or its right end, as seen looking along the flow. Across a 45° pipe it lies across the nearest axis, and
  for a vertical pipe it runs east to west. Only at a start and at the far end of a route; a pump in the middle of a path is a single one.
  Bounds, floors, keeping things apart and labels take the whole set.
- **Labels.** One length per straight pipe that is drawn, its total, one decimal (two where one would show a length above 0 as 0.0; a pipe of
  0 m says so). Placed automatically: try places along both sides of the pipe, then beyond its ends and further off, and take the one that crosses
  the fewest pipes, symbols and labels. A length more than 10 pt off its pipe has a thin line to it. Point names are placed first. A length is "3.0 m", on a white ground so that the grid doesn't run through it; "Not to scale" stands in a lower
  corner of the drawing, and labels keep off it.
- **Numbered points** are a small dot on the point and the number in a circle beside it, joined by a hair line; the table says "Point 1".
- **Moved labels.** A length or a point name can be dragged on the sheet. It keeps that offset, in grid squares, from the middle of its
  pipe or from its point, so it follows moves, turns and other square sizes. Moved labels are placed before the others, which keep clear of
  them, and stay inside the drawing area. One more than 3 squares from its thing has a thin line to it. The offset is kept by the pipe (a
  length by the first pipe of its straight pipe, a name by its pipe and which end) and goes when that pipe does. Not in the pipe list.
- **Crossings.** Where two pipes cross on the paper without meeting, the one behind has a gap of 3 pt each side. Behind is further from
  the viewer, who looks from the south-east and above (east, south and up are near); of two parts that are not joined, the later one is in
  front. The pipe behind has no gap within 2 pt of its own end; the one in front may have a corner or joint right there. There is none where
  the two share a point or run along each other. Hidden pipes make none, and an arrow moves along its pipe to stay off a crossing.
- **Symbols.** Pump: circle with a filled, slender triangle that points the way of the flow. Tank: a box or cylinder with shaded faces.
  Fitting: a small ellipse, the same size everywhere. A tee whose branch isn't
  in the list gets a short stub with a small open circle; a branch that is in the list and ticked is drawn in full instead. A tee gets a dot only,
  where its Branch is blank or lies on a pipe that is there: back along the pipe, or the way the path goes on. Where the path turns, and at its free
  end, a Branch straight on is a stub.
- **Points.** Numbered from the pump: at each change of floor or DN, so a riser has one number at its foot and the next at its head, and at
  a tee whose branch is drawn. Names can be changed. A pump or tank in the middle of a path keeps its name instead of a number. A tee whose branch is drawn gets a point but does not split the section of the pipe running through it.
- **By hand.** The first drag freezes the picture: every pipe keeps the length it is drawn with, in grid steps, and every component its place.
  From then on nothing is moved to keep things apart. Dragging sideways moves the whole component; up and down moves only the floor group,
  and the risers to it get longer or shorter (at least 2 squares each). A group without risers, and a riser, move the whole component. A
  change that isn't a drag leaves the rest of the drawing where it is; routes loaded afterwards are placed below and keep that place. The square size and place on the sheet stay while everything is inside
  the drawing area, else the drawing is fitted again. The length of one pipe can be set in the automatic drawing too. **Tidy** goes back to
  automatic, the labels with it.
- **Path ends** are called Pump, Tank or Fitting, otherwise Start and End, or "Start of Route 2" and "End of Route 2" when the list has route names;
  those last names are written on the drawing only when there is more than one path.
- **Pieces not joined** (`Start`) are drawn one below another.

## 4. The table

**Section table**, under the drawing on the sheet: Section ("Pump to Point 1"), Floor, DN, Distance (m), and the fittings.

- **A set of pumps** (2 or more) counts as one fitting in the section that touches it: a branch tee where the route joins the manifold in the
  middle, a 90° bend where it joins at an end. One pump counts nothing. On a path it counts only where the path starts or ends at the set.
  The pipe list has no place for a set; the Summary counts it as the table does.

- A new section starts where the floor or the DN changes, and where a branch starts.
- **A fitting counts in the section of the pipe it ends** (user: any rule, as long as it is always the same). So a bend at a change of size belongs to the
  section before it.
- **The bend at the foot of a riser counts in the riser's row** (round 11), so that row shows both of its bends: an elbow where a run goes from a
  pipe that is no riser into a riser. A tee stays with the route it is on. With **Risers** off there is no such row, and nothing changes.
- **Risers** have their own row and show their length. A switch, **Risers**, hides both. The bend at the end of a hidden riser then counts in the
  next section, so bends never disappear from the table, and a line under the table says "Riser lengths not included".
- **Fittings switch:** *Combined* (Bends and Tees) or *Detailed* (90°, 45°, tees straight, tees branch).
- **Floor** and **DN** columns can each be left out; their room goes half to Section, half to the others.
- A distance with a blank length in it shows the known part and `+ ?`. A section made only of rows with no length and no fittings is left out.
- A route without a floor shows "-".
- **A path** (two points picked on the sheet) lists only the pipes on the way from the first to the second, in that order, with the points
  numbered along it. A pipe passed against the flow counts the bends and tees of the way it is passed.
- Only what is in the list is counted. A small vertical drop counts when it has a row (`Down`), and the app never adds one by itself.
- No totals are shown on screen.

## 5. The sheet

A4 portrait, in points from the top left of 595 × 842: a frame 28 to 567 across and 28 to 814 down; the drawing on the isometric grid from the
top of the frame down to the table; the table; the title block. The grid is only behind the drawing. Grid square at most 19 along the axes.

- **Table**: a grey header band with bold words, thin rules between rows, words at the left and numbers at the right under headers at the right.
  "Distance (m)" heads the column, so the values are plain numbers. It stands on the title block and is as high as its rows need (19 pt each, down
  to 13 when there are many), so the drawing has the rest. The notes and the line that says how many sections are left out are under the rows.
- **Title block**, 46 pt at the bottom: the title over the footer, and a cell at the right for each of **Project**, **Date** and **Drawn by** that
  is filled. Without any of them title and footer have the whole width; with nothing filled there is no block and the drawing gets its room.
  Date has no automatic value. Words that don't fit are cut short.
- **Black and white**: pipes dark blue (`#0f3d75`, 1.7 pt), all else nearly black, small words and leaders grey, the grid light. No meaning
  rests on a hue.
- The square shrinks to fit the drawing, down to 8 pt; below that the page says the drawing is too large.
- Names that don't fit their column are cut short with "...". If the table alone is too long for the sheet, the rows that fit are drawn and the page
  says how many are left out. Text widths come from one Helvetica table, for the screen and the PDF alike; a character the PDF font can't show becomes
  "?" and is reported.
- All words of the title block are typed by the user. **The repo is public: no company name or logo in the code, tests or docs.**
- Output: PDF (vector, one click), PNG, and the pipe list with its Summary as an Excel file. For the PDF use `pdf-lib`, stored in `vendor/` and loaded only when a PDF is made.
- Screen and PDF are drawn from one list of lines, shapes and texts, so they cannot differ.

## 6. The page

Calm and mostly icons, each with a tooltip. Works from 1280 x 720.

- **Top bar**, with PDF Measure's buttons: Load list, Paste rows | Save (with a dot for unsaved work), Load | undo, redo; at the right the number
  of checks (a click lists them, a click on one selects its thing), Download (PDF, PNG, Excel) and help. Words hide on a narrow window.
- **Left**: the floors from the top one down with their routes, risers as lines between, and last **Unassigned routes**, always there, for routes
  without a floor. A floor's name and level (FFL) are typed in place; floors and routes each have an eye and a trash button, and a floor is
  moved up or down. A route is dragged onto a floor or onto Unassigned routes, a whole list by its heading. An automatic riser length is grey and
  slanted. Below, the sheet: title, footer, Project, Date and Drawn by in one row, Combined / Detailed, switches for Floor, DN, Risers and Arrows, and the table's path. The Floors heading has only +. A route shows where it is from in grey under
  its name, under its floor, when the sheet has routes of more than one source, with the file's letter first where it has one ("A: Plan.pdf,
  page 2", cut to fit, in full in the tooltip); it is left out where the sheet has one file and the name says the page. Under Unassigned routes
  the heading of the group says it.
- **The sheet**: every route has a soft block of colour under its pipe, risers a grey one; neither is in a download. A click selects the
  route or riser, the next one the one thing under it: a pipe, or a corner, tee or end of the selected piece (a filled dot). Two quick clicks
  on a selected pipe go to its length on the right. A block is dragged by grid steps; the selected corner or pipe, when dragged, slides. A round handle is on every free end, and on
  both ends of the selected piece and of the one under the pointer. It is a small ring, and round a pump or fitting a thin one that leaves
  the symbol to be seen; it is larger under the pointer, on the selected piece and on a place a dragged end can go. Dragged onto an end, a
  pipe or a riser, the place lights up and letting go joins. A joined end dragged to empty paper comes off; let go about where it was, it
  stays. A new riser whose length nothing says is selected with the length ready to type. Zoom in, zoom out, fit and tidy sit bottom right;
  the wheel zooms at the pointer and empty paper pans. A label shows the move pointer and a thin outline and is dragged by itself, in one
  step of undo; it wins over the pipe under it, and a handle wins over a label.
- **Moving a point freely** (`ui/free-move.js`). A double click on a corner, tee, joint or end of any route, selected or not, picks it up: it
  follows the pointer with no button held, on the grid and on its level, and the next click puts it down, as one step of undo. Escape, a right
  click, any other key, or a change of the sheet or selection (undo, routes arriving, another sheet) puts it back. Meanwhile a line at the top says
  so, the handles, arrows and fitting choice are away, the labels move along with their pipes, and the pointer is turned into squares from where the
  point was picked up, on the grid as it was then. The wheel still zooms. Where the model refuses a place, the drawing keeps the last one that was
  possible and the pointer shows "not allowed". A click where it was changes nothing. Afterwards the point stays selected. A point of the selected
  route has a tooltip that says so. This comes before the two clicks on a pipe that go to its length. Sliding by a drag stays as it is.
- **Pulling a pipe** (`ui/pull.js`). Round the selected point, or the spot clicked on the selected pipe, stand round arrows, 28 px at any zoom,
  one for each free direction of the six of the grid; while Shift is held, of the four 45° ones. They move further out where they would lie on
  a pipe or on each other, stay in the window, and are not there while picking or dragging, for a hidden route, or with several selected. An
  arrow dragged out draws a dashed pipe that grows by whole squares; a click on it adds 3. A small box at the new end takes the metres: Enter
  or leaving it keeps the pipe (empty: "?"), Escape takes it back. Pipe and length are one step of undo. The new end is then selected.
- **Fitting**: a selected corner, tee or end has a small choice beside it (90° or 45° / Not a bend; Tee / None; nothing, pump, tank, fitting).
- **A new route**: the + in the heading of Unassigned routes, also on an empty sheet; its length box is ready.
- **Picking** (the table's path, and splitting a route): a line at the top of the sheet says what to click, the pointer shows the point
  that would be taken, and Escape or the same button leaves. A split shows both lengths at the pointer. Where several pieces meet, the
  path takes the start of the one joined last, so it goes along when that one is moved. The two ends are marked A and B on screen only.
- **Several routes**: Shift, Ctrl or Cmd and a click on a route, on the sheet or in the list, adds it to the selection or takes it out (risers
  are left out). All are marked on both sides. The right bar then says which ("Route 1 and Route 2 selected"; past three, the rest are counted)
  and has **Merge** and **Delete** only; where the routes can't be merged, Merge is off and its tooltip says why. Delete removes all of them in
  one step of undo. A click without a key, or Escape, goes back to one or none.
- **Tank and pumps**: under Start or End in the right bar, when that end is one. A pump: Pumps (1 to 6, with − and +) and, from two on, where the
  route joins the manifold. A tank: Shape (Box, Round), Length (E to W), Width (N to S; off for a round one), Height, and Pipe joins at (Top,
  Middle, Bottom; off for a pipe going up or down). Only the drawing and, for a set of pumps, its one fitting change.
- **Right**: edits only what is selected. A route: its name, with reverse to the left of it and duplicate and the trash to the right; floor, one DN
  for all, turn, mirror, split, what is at its start and end (a joined end says to what, with a button to unjoin), and its pipes with length, DN
  and, at the right, minus and plus round the number of squares the pipe is drawn with (in units of its direction, as `setSquares` counts; minus is
  off at 1, a pipe of 0 m has none). They change that pipe's drawn length only, never its metres: a drawing not yet placed by hand is placed first
  (`setDrawn`), so no other pipe takes another length. The marked pipe has a trash button. A riser: its floors,
  length (typed, or automatic), DN, drawn length with the same control, its free ends, remove. The right bar of this page is 328 px wide. Lengths on the bars show at most two decimals; the stored value
  changes only when one is typed.
  The DN fields are those of PDF Measure's breakdown (`js/ui/size-fields.js`); Enter in a length goes to the next pipe's length, Tab to the DN.
  Length and DN boxes are one size. A click on a pipe's row, or a field of it taking the focus, selects the pipe: row and pipe stay marked until
  something else is selected; pointing at another row marks that one meanwhile. Under a route's name stands its source, with the file's letter.
- **Keys**: Ctrl+S (save), Delete (the selected pipe, and what follows closes up; the only pipe of a route takes the route; with a corner or end
  selected nothing; else the route or riser, or all selected routes), Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z, Escape, ? for help.
- Leaving the page asks first only when there is unsaved work (section 2, the sheet file).
- While a block is dragged the labels only move along with their pipes; they are placed again on release.

## 7. Next and later

### Later

- Two-pipe systems (supply and return, for example chilled or condenser water): one route drawn as two pipes side by side.

## 8. Code

Same ground rules as ARCHITECTURE.md: plain modules, no framework, relative paths, `textContent` only.

```
isometric.html          shell of the page
css/iso.css             its styles; colours, menus, dialogs and toasts come from app.css
js/core/xlsx.js         Excel workbooks: writing and reading (pure)
js/core/pipe-rows.js    routes of a file -> pipe-list rows (pure); used by Export and by the button
js/iso/pipe-list.js     read, check and write the list (pure)
js/iso/summary.js       the Summary sheet of a download (pure)
js/iso/paths.js         which rows form a path and where each path starts (pure)
js/iso/table-rows.js    the rows that show, or those of the way between two points (pure)
js/iso/heights.js       riser lengths from floor levels and other risers (pure)
js/iso/layout.js        rows -> positions in grid squares (pure)
js/iso/sections.js      rows -> points and sections (pure)
js/iso/model.js         what is on the sheet and every action on it (pure); the door to the model-*.js modules:
js/iso/model-base.js      the state, how pieces hang together, the rows out
js/iso/model-load.js      rows in
js/iso/ends.js            what a tank or a set of pumps at an end is like (pure)
js/iso/model-merge.js     routes that follow each other made one (pure)
js/iso/model-pull.js      pipes pulled, slid and removed, fittings and new routes (pure)
js/iso/model-point.js     a point moved freely on its level (pure)
js/iso/route-names.js     telling apart the default names of routes from several places (pure)
js/iso/model-join.js      join, unjoin, reverse
js/iso/model-move.js      taking joined ends apart and putting them elsewhere
js/iso/model-view.js      what is hidden, the table's path and moved labels
js/iso/model-edit.js      floors, settings, routes and pipes
js/iso/model-hand.js      laying out by hand, and the sheet of a state
js/iso/model-checks.js    what is worth a look
js/iso/invariants.js      what holds for every state, for the reader of sheet files and the tests
js/iso/save-file.js       the sheet file: writing and reading (pure)
js/iso/crossings.js       which pipe is broken where two cross (pure)
js/iso/hand-over.js     PDF Measure -> Isometric gen over postMessage, both sides
js/iso/labels.js        label placement (pure)
js/iso/text-width.js    Helvetica widths; cutting a text to fit (pure)
js/iso/sheet.js         positions, table and titles -> one list of lines, shapes and texts (pure)
js/iso/draw-svg.js      that list -> screen and PNG
js/iso/draw-pdf.js      that list -> PDF
js/iso/main.js          wires the page
js/iso/ui/store.js      the state on screen, the selection, undo and redo
js/iso/ui/stage.js      the sheet: zoom, pan, blocks, handles, the three drags and picking
js/iso/ui/pull.js       the arrows, the fitting choice and the length box of pulling
js/iso/ui/free-move.js  a point picked up by a double click
js/iso/ui/floors.js     the left bar
js/iso/ui/inspector.js  the right bar
js/iso/ui/topbar.js     save, load, undo, checks, help and downloads
js/iso/ui/save-load.js  saving the sheet in a file, loading it, and what is unsaved
js/iso/ui/import.js     files, drop, paste and the hand-over
js/iso/ui/actions.js    runs an action of the model and shows what it says
js/iso/ui/dom.js, arrows.js, colors.js, numbers.js, help-text.js   small builders, direction arrows, block colours, metres, the help's words
js/ui/isometric-button.js   the button in PDF Measure
js/ui/isometric-picker.js   the dialog that asks which routes to send
```

- `tools/build-site.sh` puts the DEV label on `index.html` and `isometric.html` of the dev version, and stops if stable's has one. A branch without
  `isometric.html` still builds.
- The PDF Measure save file does not change in round 9, so `SAVE_VERSION` stays.

## 9. How it is checked

- Unit tests, invented data: the list's counts and lengths equal `projectTotals` for generated files with branches, reversed branches, skewed pages, corrected elbows and
  corner tees; write then read gives the same rows; every refusal names its row; bends in the table add up to the same number with risers shown or hidden, and in both fitting views.
- The model: one test per rule, and long random runs of actions after which every `from` exists, nothing goes in a circle, a floor group has
  one floor, risers follow the order unless that would double them back, the rows read back without errors, and metres and fittings changed only where the action says.
- The sheet file: what is written reads back the same for every state of the random runs, which between them hold every field it knows;
  one test per reason for refusing a file.
- Browser tests (`tests/e2e/iso-*.test.mjs`): button to sheet, lists and paste, joining and moving by drag, every edit, downloads, save and
  load, dragged labels, crossings, pulling pipes.
- **Private examples.** Two finished sheets and the blank one are kept outside the repo, with the rows and expected table of each in the project document
  `claude/isometric-examples.md`. The page must give those tables. Nothing from them goes into the repo.
- The acceptance kit reads the exported file, so it must be updated for the Excel file and sent to the user.
