# Architecture

How PDF Measure is built **now**. When something changes, change the passage here in the same pull request; don't add a "changed in" section.
What a single module does is in the comment at the top of its file. Isometric gen is in [ISOMETRIC.md](ISOMETRIC.md), why things are as they are in [PLAN.md](PLAN.md), what was done when in [HISTORY.md](HISTORY.md).

## Ground rules

- Plain ES modules with JSDoc types. No framework, no bundler, no CDN. Third-party code is in `vendor/` only.
- The site runs from any static folder, so **all paths are relative**.
- Target: current Chrome and Edge (and Firefox, untested) on a desktop with a mouse.
- Never assume a paper size, orientation, page origin, line colour, weight, layer name or printed scale.
- Never commit a PDF. Tests generate their own.
- Never use `innerHTML` with file names, PDF text or loaded data. Use `textContent`.
- Text for the user is plain, short English in sentence case. An error says what happened and what to do.
- Nothing derived is stored: lengths, elbows, automatic tees and names of quick measurements are worked out each time.

## Layout

```
index.html, js/main.js     PDF Measure: the shell, and the file that creates and wires everything
isometric.html, js/iso/    Isometric gen (ISOMETRIC.md)
js/core/                   pure logic: data model, store, geometry, scales, fittings, save file, Excel. No DOM
js/pdf/                    PDF.js: opening, drawing, reading lines, giving memory back
js/snap/                   snapping to drawing lines and to routes
js/view/                   viewport, stage, the SVG overlay and its layers
js/tools/                  one file per tool, the tool manager, and point-picker.js
js/auto/                   auto-trace
js/ui/                     panels, dialogs, top bar, tabs, toasts, save and load, recovery copy
css/                       app.css has the variables and the shared parts
tools/                     building the site, pull requests, comparing auto-trace
tests/unit, tests/e2e      node --test; Playwright in a real browser
tests/fixtures/            make.mjs generates every test PDF, manifest.mjs says what is in each
vendor/                    PDF.js (legacy build) with its worker and fonts; pdf-lib for Isometric gen's PDF
```

`js/core` never imports from `view`, `tools` or `ui`.

## Coordinates

**Page space** is the only stored coordinate system: PDF points (1/72 in), origin at the top left of the page as displayed, y down, after the page's own
rotation, crop box and UserUnit. It equals `page.getViewport({scale: 1})` in PDF.js.

`paper mm = points * 25.4 / 72` and `real metres = paper mm * N / 1000` for a scale of 1:N.

Screen space is CSS pixels from the top left of the stage. Only `view/viewport.js` converts between the two.

## Data model

`core/model.js` has the factories, and `validatePage` / `validateProject`, which return `{ ok, errors }` and never throw.

```js
Project  = { documents: Doc[] }
Doc      = { id, name, byteLength, fingerprint, pageCount, pages: { [pageIndex]: PageData } }   // fingerprint: SHA-256 of the file
PageData = { width, height, scales: Scale[], activeScaleId: string|null, routes: Route[], measures: Measure[] }
Scale    = { id, name, n, method: 'reference'|'ratio'|'factor', ref: { a, b, lengthMm }|null }   // 'factor' only in old files
Route    = { id, name, color, scaleId: string|null, points: { id, x, y }[],
             bends: { [pointId]: '90'|'45'|'none' },      // the user's corrections only
             markers: Marker[] }
Marker   = { id, kind: 'tee'|'valve'|'size', pointId, t, branch?, dn? }   // on the segment that starts at pointId, 0 <= t <= 1
Measure  = { id, scaleId: string|null, a: Pt, b: Pt }
```

- **Scale of a page:** the entry `activeScaleId` names. A route or measurement takes it when it is made. With no page scale it gets `null` and shows paper
  millimetres; setting the page scale gives it to every `null` on the page. A route with another entry as `scaleId` has its **own scale**. Entries that nothing uses are removed (`pruneScales`).
- **`tee`**: placed by hand. `branch` says where the third opening points, seen in the direction of travel: `left` or `right` on a straight pipe; on a corner `ahead` (it continues the
  way the pipe arrives) or `behind` (it continues the outgoing leg backwards). A value that doesn't fit the present shape is kept and ignored.
- **`size`**: the DN typed for a run (`core/run-size.js`), in the middle of the run. Never drawn, clicked or counted.
- **`valve`**: switched off (`VALVES_ENABLED` in `core/valves.js`). Valves in old files are kept and not shown.

## Store

`core/store.js`. Read `store.project`, `activePage()`, `activeDoc()`, `getDoc(id)`, `selection`; change measured data **only** through `commit`.

```js
store.commit(docId, label, fn)              // fn(doc) changes a draft; one undo step of that document
store.undo() / redo() / canUndo() / canRedo() / undoLabel() / redoLabel()    // the active document's own history, 200 steps
store.setActive(docId, pageIndex?)          // without a page: the one that document last showed
store.setSelection({ type: 'route'|'measure'|'marker'|'point', id, routeId? } | null)
store.addDocument / removeDocument / moveDocument / replaceDocumentData(docId, pages, { saved })
store.dirty / hasUnsavedChanges(docId) / markSaved(written?)
store.on(event, cb) -> unsubscribe
```

| Event | When |
|---|---|
| `documents` | `{ type: 'add'|'remove'|'move'|'data', docId }` |
| `active` | another file or page is in front |
| `page` | data of the active document changed; after undo and redo `pages` lists the pages that changed |
| `selection`, `dirty` | as they say |
| `change` | anything a save file would hold has changed |

- Previews while dragging stay in the tool and are committed once on release.
- `dirty` compares with the last save, so undoing back to it is clean again.

## Viewport and stage

- `view/viewport.js` (no DOM): `scale` in CSS pixels per point, `toScreen`, `toPage`, `zoomAt`, `panBy`, `fit`, `fitRect(rect, { left })`, `visibleRect`, `getView`/`setView`, event `change`.
- `view/stage.js` keeps two pictures under the overlay: the whole page (**base**, long side at most 2048 px) and a sharp **detail** of the view plus half a view on each side, at most 16 MP. While
  the user moves, both are only moved with CSS. 120 ms after movement stops a new detail is drawn off screen and swapped in.
- `showPage(page, size, { key })` returns at once and remembers the view per key. `hold()` keeps the old picture but takes no input until the next page; `whenIdle()` waits for drawing to settle.
- Wheel zooms at the cursor. Middle-drag and Space+drag pan in every tool.
- `pdf/renderer.js` draws a region. While the whole page is drawn it records where every operation draws, so later pictures skip what lies outside. A cancelled render resolves, it never throws.
- **Memory.** A dense A0 sheet holds about 1 GB of parsed drawing. `pdf/release.js` cleans up the last page of a file when the user moves to another file, before the next is parsed.
  `pdf/away.js` does it when the tab has been hidden for 2 minutes. The stage keeps the parsed drawing of the last three pages.

## Overlay

`overlay.addLayer(id, draw, { z })`, `removeLayer`, `invalidate(id?)`. SVG in screen space, so lines and handles keep their size at any zoom. `draw(g, viewport)` runs when the viewport, the page data, the
selection or the active page changes, on an emptied `<g>`. A layer that throws is logged and skipped.

Layers that tools use through `ctx`: `routesLayer` (`setHover`, `setPreview`, `setDimmed`), `fittingsLayer`, `measuresLayer`. `strokeRoute`, `drawLabel` and `placeLabelAlong` in `view/routes-layer.js` are for any
layer that draws a line or a label. Elbows are not marked on the drawing.

## Tools

`tools/manager.js` turns pointer events into tool events and routes keys.

```js
Tool = { id, cursor, snaps?, snapOptions?(ev), activate(ctx), deactivate(),
         pointerDown(e), pointerMove(e), pointerUp(e), pointerCancel(e), doubleClick(e), key(e) -> handled,
         ownsHistory?(), canUndo?(), canRedo?(), undo?(), redo?(), hasUnsavedWork?(docId) }
e    = { page: Pt, screen: Pt, snap: SnapHit|null, shift, ctrl, alt, button, original }
ctx  = { store, viewport, overlay, snap, toast, dialogs, status, tools, routesLayer, fittingsLayer, measuresLayer }
```

- Only a tool with `snaps: true` gets `e.snap`. Holding Alt gives `null`.
- While a tool `ownsHistory()`, undo and redo act on its unfinished work and never on the store.
- Keys never fire while the user types in a field or an open dialog.

| Tool (`id`) | Started by | Notes |
|---|---|---|
| `select` | V, default | routes, corners, tees, quick measurements: select, drag, delete |
| `trace` | T | the route in progress lives in the tool and is committed on finish; leaving the page or tool finishes it first |
| `auto` | its button | one click, then back to select |
| `measure` | M | quick measurement between two points |
| `fitting` | its button | tees only, in two clicks: where, then which way |
| `scale` | the Scale section, a route's scale | `begin('set' | 'check' | 'route', routeId?)` |
| `split`, `merge` | the route's block or right-click menu | work on the selected route |

- **`tools/point-picker.js`** is what `trace`, `measure` and `scale` share: following the pointer, asking the snap engine again when the view moves, the Shift lock (`core/constrain.js`), the square and diamond at the
  pointer, the label beside it, and telling a double-click from two clicks. The tool gives it a layer and the point to measure from, calls `start` and `stop`, and passes events to `follow`. **Fix pointer behaviour there, not in one tool.**
- Keys and mouse actions are listed once, in `ui/shortcuts.js`; the help and the registrations read them from there, and a test compares them.

## Snapping

```js
snap.query(pagePt, radiusPt, { enabled, routes }) -> SnapHit|null
SnapHit = { x, y, kind: 'end'|'cross'|'mid'|'line', line?, route? }    // 'mid': the midline between the two walls of one pipe
snap.status   // 'loading' | 'ready' | 'none' (no usable lines, such as a scan) | 'failed'
```

- `pdf/lines.js` reads a page's line segments: curves flattened, thin filled boxes as centrelines, dashes merged when clearly one dashed line, hidden layers left out. It reads from a short-lived second copy of the
  document (`pdf/lines-reader.js`), after the page's picture is up. A grid is built in a worker; the last four pages are kept.
- Everything is judged relative to the radius (10 px on screen), so zoom and paper size make no difference.
- **A snap must never mislead.** The middle of two lines is offered only when they look like the walls of one pipe and nothing else is between them; otherwise the nearest real line wins.
- **Routes** (`snap/routes.js`): tools that trace or drag also snap to other routes, also on scans. The nearer of route and drawing wins, the route with a bonus of 2 px; a drawing end that lies on the route wins over
  the plain place along it. The hint "joins Route 1" says so.

## Scales

- `core/scale.js` has the maths, `core/scale-ops.js` the changes to a page and the wording. Every change goes through `ui/scale-actions.js`: one undo step, and a message that says how many lengths follow.
- A reference under 10 mm on paper is refused, under 25 mm gets a warning. Scales below 1:1 or above 1:5000 need a deliberate click.
- `suggestScales` groups the scales of other pages and files. One click takes one; nothing is applied by itself. A sheet of another size needs a second click.
- Quick measurements always use the page scale. Tracing on uses the scale of the route.

## Elbows, tees and lengths

`routeFittings(page, route)` in `core/junctions.js` is **the one function behind every count**. The panel, breakdown, totals, export and save summary all use it.

- **Elbows** (`core/bends.js`): a turn under 15° is straight, 15 to 67.5° a 45, 67.5 to 150° a 90. A run of small turns the same way is one swept bend. A correction in `route.bends` wins.
- **Automatic tees**: where the END of a route lies within 1 pt of another route that passes through there, the passing route gets one tee and the branch nothing. At an elbow it is a tee (branch) and replaces the elbow; on a
  straight stretch a tee (straight). Several branches at one place are one tee.
- An end that runs along the other pipe (within 15°) is no junction. A branch end within 3 pt of a counted corner, along the main, belongs to that corner.
- Three or more ends at one place with nothing passing count one tee: the two most nearly in line are the pipe. Two ends that meet count nothing.
- A tee placed by hand follows the same rules and counts once with an automatic tee at the same place. Correcting a corner to "not an elbow" also stops the automatic tee there.
- **Direction** (`core/tee-branch.js`): an automatic tee takes it from the way the branch leaves. `teeFrame` gives the angles for drawing and for the export.
- **Breakdown** (`core/breakdown.js`): a route as runs and fittings in order, adding no rules of its own. Left and right are as seen on the drawing in the direction of travel.
- **Totals** (`core/totals.js`): per route, page and file, at full precision and rounded when shown. A route without a scale is named and left out of the length.

## Editing routes

- `core/route-edit.js` is pure: every function gives a new route. Markers move to the nearest spot on the new segments; corrections go when their corner is no longer an inner one.
- **Joined corners.** Dragging a corner also moves every route point within 1 pt of it, and a branch joined partway along a moved pipe keeps its share of that pipe. Ctrl or Cmd moves only the selected route. Nothing about a join is stored.
- **Split** keeps lengths and fittings exactly; an elbow at the cut is an end afterwards and no longer counted, and the message says so. **Merge** joins two routes end to end when they have the same scale; a gap gets a
  straight piece whose length is shown first. A branch can't be merged. `ui/route-ops.js` does both, with one undo step and one toast.
- **Near misses** (`ui/near-miss.js`): an end within 10 px of another route but more than 1 pt off gets a message with a Join button.
- Names and colours are chosen over the whole file (`fileRoutes` in `core/palette.js`).

## The screen

- **Top bar**: Open, Save, Load, Undo, Redo, the tools, Snap, the page control (files of more than one page), Isometric gen, Help. Below 1280 px words give way to icons in steps; the app is never narrower than 900 px.
- **Live line** (`#live`): one pill at the top right of the stage for the next step when it isn't obvious, progress, problems with snapping, and PDFs a save file waits for. There is no status bar.
- **Side panel**: Scale, Routes, Measurements (`ui/panel-sections.js`; Scale folds itself when set, Measurements starts closed). Pinned below: the selected route, then the totals of this page and this file with Export.
- **Routes list**: the page in front first, other pages as groups that fold. Rows are built only for open groups. After a click on a trash button the next route is under the pointer.
- **Breakdown** (`ui/breakdown-dialog.js`): docked at the bottom left of the stage and not modal. It holds only ids and is worked out again on every change. It writes nothing but the DN of a run.
- **DN fields** (`ui/size-fields.js`, also used by Isometric gen): completes to standard sizes (`core/dn-sizes.js`), rounds others to the nearest. Fields store on blur themselves.
- **Dialogs** (`ui/dialogs.js`): native `<dialog>` with promises. One opened by a click on the drawing waits until the button is released (`ui/press.js`).
- **Toasts** (`ui/toast.js`): the same text is refreshed, not repeated. Messages go when the page or file changes, unless shown with `keep: true`. `toastWithUndo` offers Undo only while the change is still the latest step.
- **Right-click on a route** (`ui/elbow-menu.js`): what a corner counts as, Split here, Merge.

## Opening files

- `ui/opener.js`: a batch opens in natural name order, asks for passwords, skips bad files and reports them in one message. A password stays in memory while the file is open, is never saved or logged, and never appears on `window.__app`.
- `ui/tabs.js` shows full names while there is room, then shortened ones that stay different from each other.
- Alt+Left and Alt+Right do nothing on purpose: the browser would leave the page.
- Closing goes through `closeDocuments` in `main.js`: one question for all files with unsaved work.

## Save file

`core/project.js` (pure) writes, reads and matches; `ui/save-load.js` is the controller; `ui/save-io.js` the browser's file pickers.

- One text file for all open PDFs: a summary for people, then a JSON block between two marks with a checksum. Only the block is read. A checksum that is off is a warning when the data is valid.
- **Version**: 2 when a DN is stored, else 1; both are read. A newer version is refused with advice. Raise `SAVE_VERSION` when the format changes, so stable never loses data of a newer file.
- Reading copies only known fields into fresh objects, checks everything, and has limits (`LIMITS`).
- PDFs are matched by fingerprint, then by name; a changed drawing is asked about.
- **Waiting measurements**: a browser can't open PDFs, so data of PDFs that are not open is held and written by every later save. It attaches when the PDF opens. Closing a PDF keeps its data the same way.
- Nothing is merged. Where a PDF already has other measurements the user chooses for each. If any part of a file isn't taken over, the next Save asks where to save.
- Chrome and Edge keep the file's handle and overwrite it; others download.

**Recovery copy** (`ui/recovery.js`, rules in `ui/recovery-rules.js`, both pages): unsaved work as save-file text in IndexedDB, written 2 s after a change. Each open page holds a Web Lock for its copy, so a copy whose lock is free was left
behind and is offered when a page opens. Kept 30 days, at most 10 for each page. The database name has the page's folder in it, so stable and dev stay apart.

## Export

`core/pipe-rows.js` makes the rows of the pipe list, `iso/pipe-list.js` and `iso/summary.js` the two sheets, `core/xlsx.js` the workbook. The format is in [ISOMETRIC.md](ISOMETRIC.md), section 1. The same rows go to Isometric gen
through the button (`ui/isometric-button.js`, `ui/isometric-picker.js`).

## Auto-trace

On `dev`, on trial. One click makes routes of a pipe and all its branches. It follows the lines of the drawing; where there are none within 60 pt of the click, as on a scan, it reads the picture of the page.

```
js/tools/auto-trace.js, js/ui/auto-bar.js   the click, the commit, Safe / Aggressive, progress and unclear spots
js/auto/index.js, worker.js                 the worker, which holds the lines of one page
js/auto/ink.js                              what was clicked, and all lines of that kind
js/auto/pipes.js, walls.js                  lines -> pieces of pipe; which two lines are the walls of one pipe
js/auto/bodies.js, gaps.js                  pipes drawn as filled shapes; how sure a joint between them is
js/auto/places.js                           boxes and circles: chambers, pumps, risers
js/auto/joints.js, judges.js                how pieces could meet, and how sure each joint is
js/auto/network.js, trace-lines.js          joined pieces -> routes, the longest first
js/auto/picture.js, trace-picture.js        the same from pixels
js/core/auto-routes.js                      lines -> routes of the page, without what routes cover already
tools/compare/                              scores it against routes traced by hand (WORKFLOW.md, "Reference drawings")
```

- **On demand.** Nothing is read or kept until the button is pressed; another page ends the worker.
- **Kind.** A colour is a service: all lines near it count, of any weight. Greys must match closely, in weight too. Dashed and solid are different pipes.
- **Filled pipes** are followed by their shapes, not the lines round them. What lies in a gap decides: the pipe's own colour is a fitting, another shape is something on top that it goes under, paper is an end unless a valve is drawn there.
- **One line or two walls** (`walls.js`). A pair of parallel lines gets a proof from what else is drawn: for it a centreline, closed ends, the mouth of a branch, a bend both make, hatching; against it a branch that crosses one line to end on the
  other. Widths that proved themselves elsewhere on the page count more. Without proof a pair is a pipe only when it is thin and at most 16 pt apart. With a page scale a pipe is 8 to 1000 mm wide.
- **Joints.** Crossing never joins. Pieces join where they touch, where one symbol touches both, or straight on over a symbol; not over a circle or box, which may be a pump. `judge` says yes, doubt or no: Safe takes yes and marks the doubts,
  Aggressive also takes the doubts for ends that are still free.
- **Chambers** end a pipe, also when others leave from there. A scan has no boxes, so it doesn't stop at chambers.
- Unclear spots are kept for the session only.

Its limits are numbers at the top of each module, set on real and invented drawings. Known gaps are in [STATE.md](STATE.md).

## Publishing

`.github/workflows/site.yml` runs `tools/build-site.sh` on every push to `main` or `dev`: `main` at `/`, `dev` at `/dev/`. The script adds the DEV label to the dev copy only and stops if the label is missing there or present in stable. It also adds
`modulepreload` links (`tools/preload.mjs`), so modules load side by side.

## Tests

- `npm run test:unit` for pure modules, `npm run test:e2e` for the browser (`PW_CHROMIUM` names a Chromium), `npm test` for both.
- `tests/e2e/helpers.mjs`: `launchApp`, `openFixtures`, `appState`. It deletes recovery copies on load, unless `recovery: true`.
- `window.__app` gives tests the `ctx` of the tools and `stage`, `saveLoad`, `routeOps`, `openFiles`, `whenIdle()` and a few more.
- `npm run bench` and `tests/bench/snap-bench.mjs` print timings. The acceptance test on real drawings is outside the repo (STATE.md).
