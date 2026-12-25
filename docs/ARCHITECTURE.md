# Architecture and module contracts

Modules are built by different people in parallel. **These names and shapes are fixed.** If one has to
change, change this file in the same pull request and say so in the description.

## Ground rules

- Plain ES modules, JSDoc types, no framework, no bundler, no CDN, no runtime dependency except `vendor/pdfjs`.
- The app must run from any static folder (GitHub Pages serves it at `/pdf-measure/`), so **all paths are relative**.
- Target: current Chrome, Edge and Firefox on a desktop with a mouse.
- Never assume a paper size, orientation, page origin, line colour, weight, layer name or printed scale.
- Never commit a PDF. Tests generate their own.
- Never use `innerHTML` with file names, PDF text or loaded data. Use `textContent`.
- User-facing text is plain, short English, sentence case. Errors say what happened and what to do.

## Layout

```
index.html            shell markup only
css/app.css           all styles, CSS variables at the top
js/main.js            creates everything and wires it together
js/core/emitter.js    tiny event emitter used by the store, viewport and tool manager
js/core/model.js      factories and validation for the data model
js/core/sha256.js     SHA-256 hex, platform implementation with a pure fallback
js/core/store.js      state, commits, undo/redo, events
js/core/geometry.js   pure maths
js/core/scale.js      pure scale maths
js/core/bends.js      pure elbow detection
js/core/format.js     number and unit formatting
js/core/project.js    save file: serialise, parse, match
js/pdf/loader.js      open a PDF, fingerprint it
js/pdf/renderer.js    draw a page region to a canvas
js/pdf/lines.js       get line segments out of a page
js/snap/index.js      spatial index and snap queries
js/view/viewport.js   zoom/pan state, screen <-> page conversion
js/view/stage.js      canvases and pointer handling
js/view/overlay.js    SVG overlay with named layers
js/tools/manager.js   active tool, event routing
js/tools/*.js         trace, select, scale, measure, fitting
js/ui/*.js            tabs, topbar, toolbar, panels, dialogs, live line, toasts, file open
tests/unit/*.test.mjs       `node --test`, pure modules
tests/e2e/*.test.mjs        Playwright, real browser
tests/fixtures/make.mjs     generates every test PDF into tests/fixtures/out (git-ignored)
tests/fixtures/manifest.mjs what is in each test PDF: page sizes, known points, routes, true lengths
tests/e2e/helpers.mjs       shared end-to-end helpers: launchApp, openFixtures, appState, samplePage
tests/serve.mjs             static server for development and tests (`npm run serve`)
vendor/pdfjs/         legacy build, worker, cmaps, standard fonts, wasm, iccs, LICENSE, VERSION
```

## Coordinates

**Page space** is the only stored coordinate system: PDF points (1/72 in), origin at the top left of the
page as displayed, y down, after the page's own rotation, crop box and UserUnit. It equals
`page.getViewport({scale: 1})` in PDF.js. A page whose media box starts at negative numbers still
has its top-left corner at (0, 0).

`paper mm = points * 25.4 / 72` and `real metres = paper mm * N / 1000` for scale 1:N.

Screen space is CSS pixels relative to the stage's top-left corner. Only `view/` converts between them.

## Data model (`core/model.js`)

```js
Project  = { documents: Doc[] }
Doc      = { id, name, byteLength, fingerprint, pageCount, pages: { [pageIndex]: PageData } }
PageData = { width, height,              // points, page space
             scales: Scale[], activeScaleId: string|null,
             routes: Route[], measures: Measure[] }
Scale    = { id, name, n,                // n = N in 1:N, any positive number
             method: 'reference'|'ratio'|'factor',
             ref: { a:Pt, b:Pt, lengthMm }|null }
Route    = { id, name, color, scaleId: string|null,
             points: RoutePt[],          // at least 2 once finished
             bends: { [pointId]: '90'|'45'|'none' },   // user corrections only
             markers: Marker[] }
RoutePt  = { id, x, y }
Marker   = { id, kind: 'tee'|'valve', pointId, t, branch? } // on the segment that starts at pointId, 0 <= t <= 1; branch: see below
Measure  = { id, scaleId: string|null, a: Pt, b: Pt }
Pt       = { x, y }
```

- All of it is JSON-safe. Nothing derived is stored: lengths and elbow counts are always computed.
- A page has **one scale**: the entry `activeScaleId` names (the page scale). A route or measure takes it when created. With no
  scale yet it gets `null` and shows paper millimetres. When the page gets its page scale, every `null` on that page is set to it.
  A route whose `scaleId` is another entry has an **own scale**; each own scale is an entry of its own, and entries nothing uses
  (other than the page scale) are removed. See "Changed in Task 14".
- `fingerprint` is the SHA-256 hex of the file bytes.

## Store (`core/store.js`)

```js
const store = createStore()
store.project                           // read-only by convention
store.activeDocId, store.activePageIndex
store.activePage()                      // PageData or null
store.selection                         // { type:'route'|'measure'|'marker'|'point', id, routeId? } | null
store.commit(docId, label, fn)          // fn(doc) mutates a draft; makes one undo step for that document
store.undo() / store.redo()             // act on the active document's own history
store.canUndo() / store.canRedo()
store.setActive(docId, pageIndex)
store.setSelection(sel)
store.addDocument(doc) / store.removeDocument(docId)
store.replaceDocumentData(docId, pages) // used when loading a save file
store.dirty / store.markSaved()
store.on(event, cb) -> unsubscribe
```

Events: `documents`, `active`, `page` (data of the active page changed), `selection`, `dirty`.
All changes to measured data go through `commit`. Live previews while dragging stay inside the tool and
are committed once on release.

## Viewport (`view/viewport.js`)

```js
viewport.scale                  // CSS pixels per point
viewport.toScreen(pt) / viewport.toPage(pt)
viewport.zoomAt(screenPt, factor) / viewport.panBy(dx, dy) / viewport.fit() / viewport.fitRect(rect)
viewport.on('change', cb)
```

## Stage and rendering

- While zooming or panning, cached pictures are moved and stretched with CSS so movement never waits on PDF.js.
  When movement settles, a sharp picture of the visible area plus a margin replaces them.
- A superseded render is cancelled. Canvas sizes stay within browser limits at any zoom and pixel ratio.
- Wheel zooms at the cursor. Middle-drag or Space+drag pans in every tool.

## Overlay (`view/overlay.js`)

```js
overlay.addLayer(id, draw, { z })  // draw(gElement, viewport) is called on viewport or data change
overlay.invalidate(id?)
```

SVG, positioned in screen space, so line widths and handles stay the same size at any zoom.

## Tools (`tools/manager.js`)

```js
Tool = { id, cursor, activate(ctx), deactivate(), pointerDown(e), pointerMove(e), pointerUp(e), doubleClick(e), key(e) -> handled }
e    = { page: Pt, screen: Pt, snap: SnapHit|null, shift, ctrl, alt, button, original }
ctx  = { store, viewport, overlay, snap, toast, dialogs, status, tools }
tools.register(tool) / tools.use(id) / tools.active
```

Handlers are optional. Keyboard shortcuts never fire while the user types in a field.

## Snapping (`snap/index.js`)

```js
SnapHit = { x, y, kind: 'end'|'cross'|'mid'|'line', line?: { x1, y1, x2, y2 } }   // 'mid' = midline between two parallel lines;
                                                                              // `line` is the line or midline under a 'line' or 'mid' hit
snap.query(pagePt, radiusPt, { enabled }) -> SnapHit|null
snap.status  // 'loading' | 'ready' | 'none' | 'failed'  (none = no usable lines, for example a scan; failed = the lines could not be read)
```

Line extraction: `lines.extract(page) -> Promise<Float32Array>` holding `x1,y1,x2,y2` per segment in page space.
The same data is meant to feed automatic tracing later.

## Tests

`npm test` runs everything. `npm run test:unit` and `npm run test:e2e` run the parts. End-to-end tests use
the Chromium at `PW_CHROMIUM` if that variable is set. `window.__app` exposes `{ store, viewport, tools, snap, stage }`
for tests.

## Added in Task 1

Things the foundation provides beyond the contracts above. Later tasks may rely on them.

- `model.js`: `createId`, `createDoc({ name, byteLength, fingerprint, pageSizes })` (gives every page an empty
  `PageData`), `createPageData`, `createScale`, `createRoute`, `createRoutePt`, `createMarker`, `createMeasure`,
  `applyFirstScale(page, scaleId)` (call it on a commit draft after pushing the scale; it only acts when that is the
  page's only scale) and `validatePage(page, where)` / `validateProject(project)`, which return `{ ok, errors }` and
  never throw. A stored route needs at least two points.
- `store.js`: also `activeDoc()`, `getDoc(id)`, `undoLabel()`, `redoLabel()`. History is per document and holds
  `doc.pages` snapshots (200 steps). `dirty` is true while any document's pages differ from the last `markSaved()`,
  so undoing back to the saved state is clean again. `replaceDocumentData` clears that document's history and marks
  the project dirty; call `markSaved()` after loading a file. Closing a changed document leaves the project dirty.
- `viewport.js`: also `setStageSize(w, h)`, `setPage(w, h)`, `visibleRect()`, `minScale`, `maxScale`, `fitScale`,
  `isFitted`. Zoom limits are 0.25 times the fitted scale up to 64 times it, never below 16 and never above 128 CSS
  pixels per point. `zoomAt` and `panBy` return whether anything changed.
- `tools/manager.js`: `setContext(ctx)`, `has(id)`, `addShortcut('ctrl+z', fn)`, `keyDown(event)`; `on('change')` and
  `on('register')`. The tool buttons in the top bar are enabled when a tool with the matching id (`select`, `trace`,
  `measure`, `fitting`) is registered, so registering is all a tool has to do.
- `pdf/loader.js`: `openPdf(bytes, name)` returns `{ pdf, fingerprint, byteLength, pageCount, pageSizes }` or throws
  `PdfOpenError` with `code` `empty`, `not-pdf`, `password` or `damaged` and a message ready to show. `closePdf(pdf)`.
- `ui/`: `toast.info/success/error(text)`; `dialogs.prompt({ title, message, fields, okLabel })`,
  `dialogs.confirm(...)`, `dialogs.alert(...)`; `topbar.enableAction('save' | 'load', { run, title })`;
  `status.hint(text)`. Panel sections are `#panel-scale`, `#panel-routes` and `#panel-measurements`; a task fills
  its own container and nothing else.
- `window.__app` also has `overlay`, `dialogs`, `toast`, `status`, `topbar`, `openFiles(files)`, `pdfPage(index)` and
  `whenIdle()`.
- PDF.js is configured with `cMapUrl`, `standardFontDataUrl`, `wasmUrl` and `iccUrl`, all inside `vendor/pdfjs`.
  The scripting sandbox is not used, so its `quickjs` files are left out of the copy.

### Review fixes to Task 1

- `documents` events carry `{ type: 'add' | 'remove' | 'data', docId }`. `data` means `replaceDocumentData` changed a
  document; `page` fires only when that document is the active one, so listeners for other documents use `documents`.
- Overlay layers are redrawn on the store's `page`, `selection` and `active` events as well as on viewport changes. A
  layer that throws is logged and skipped; the others still draw.
- Pages are shown as soon as the active page changes: the stage is cleared first (it takes no pointer input while it
  has no page), then the new page is drawn. Stage interface relied on: `showPage(pdfPage | null, size)` returns a
  promise for the draw and may be called again at any time (the earlier render is cancelled); with `null` it clears
  the stage and ignores pointer input; `whenIdle()` resolves when drawing settles.
- Tools may define `pointerCancel(e)`; without it the manager sends `pointerUp` to end the gesture.
- Number fields: a comma is a thousands separator only in exact groups of three digits (`8,400`); other commas are
  refused with "Use a point for decimals, for example 12.5."
- `window.__app.openPdfCount()` for tests.

## Added in Task 6

- `core/route-edit.js`: pure edits that return a new route: `insertPoint(route, index, pt, id?)`, `removePoint`,
  `movePoint`, `appendPoint`, `prependPoint`, `pruneBends`, `markerPosition`. Inserting or removing a corner moves each
  affected marker to the nearest spot on the new segments (a marker whose segment goes with a removed end is dropped) and
  drops `bends` entries of points that are no longer inner corners.
- `core/constrain.js` (Shift lock to 45 degrees from the page axes or the previous segment, plus snap hits),
  `core/palette.js` (six route colours, default names), `core/route-text.js` (length as metres or paper mm with "no scale").
- `view/routes-layer.js`: draws the routes (band, casing, core, end dots, name and length label). `createRoutesLayer` returns
  `{ setHover(id), setPreview(routes|null) }` and is passed to tools as `ctx.routesLayer`. `strokeRoute` and `drawLabel` are
  exported for tools that draw routes in progress.
- Tools: `select` (default) and `trace` are registered in `main.js`. Trace is on the T key. `trace.continueRoute(routeId, 'start'|'end')`
  carries on from an end of a stored route; select calls it right after switching tools. A route in progress is held by the trace tool
  and committed on finish; leaving the page, the tool or the tab finishes it first when it has two points.
- `ui/toast.js`: `toast.info(text, { action: { label, run }, timeout })` adds one button to a toast.
- `ui/routes-panel.js` fills `#panel-routes`. Each row has an empty `.route-fittings[data-slot="fittings"]` block for fitting
  counts; the list is the `ul.route-list` at the start of the container, so later sections can be appended after it.

## Added in Task 2

- `view/stage.js`: two pictures under the overlay, a whole-page **base** (long side at most 2048 px, area at most 4 MP) and a
  sharp **detail** of the view plus a margin of half a view each side, on whole device pixels, never more than 16 MP or 8192 px
  a side (it shrinks the margin, then the density, to fit). While the user moves, both are moved with CSS only. 120 ms after
  movement stops a new detail is drawn off screen and swapped in when complete; moving inside the drawn margin does not redraw.
  `stage.showPage(page, size, { key })` returns at once and remembers the view per `key` (the app passes `docId:pageIndex`);
  `stage.hold()` stops drawing and input but keeps the old picture and hides the overlay until the next `showPage`, so
  switching page never flashes blank; `stage.forgetViews(prefix)`; `stage.zoomBy(factor, anchor?)`, `stage.fit()`;
  `stage.whenIdle()`; `stage.timings` (`firstPicture`, latest `base` and `detail` with ms, size and `culled`, `baseRenders`,
  `detailRenders`, `cancelled`, `history`); `stage.canvas` is the base canvas (`#page-canvas`), `stage.detailCanvas` the sharp one.
- Input: wheel zooms at the cursor (animated, `view/wheel.js`); middle-drag, Space+left-drag, and left-drag with no tool active pan;
  `+`, `=`, `-` zoom, `0` and `Home` fit (`F` stays the fitting tool). The left button belongs to the active tool.
- `pdf/renderer.js`: `renderPage(pdfPage, canvas, { scale, pixelRatio?, origin?, size?, background?, record?, cull? })`.
  `record` stores where every operation draws (PDF.js `recordOperations`) while a whole page is drawn; later renders with
  `cull` skip operations outside the canvas (`operationsFilter`). Cancelled renders resolve with `{ cancelled: true }`, never throw.
- `view/regions.js`: pure region, margin, canvas-cap and "does this picture still serve the view" logic.
- `viewport.js`: `getView()` and `setView(view)` save and restore zoom and position independent of stage size.
- Tests can read `window.__app.stage.timings` and wait with `window.__app.whenIdle()`. `npm run bench -- <fixtures or pdf paths>` prints timings.

## Added in Task 7

- Tools declare `snaps: true` to receive `e.snap`; other tools always get `null`. Holding Alt gives `null` for that event.
  The tool manager exports `SNAP_RADIUS_PX` (10).
- `SnapHit.line` (kinds `'line'` and `'mid'` only) is the segment, or the midline between a pair of lines, under the hit.
  Use it for the direction of a line instead of querying a second point.
- `snap`: `enabled` (get/set, in memory only, emits `'enabled'`), `status` (`'loading' | 'ready' | 'none' | 'failed'`, event `'status'`;
  a failed read is logged, shown as "Couldn’t read lines on this page. Snapping is off here." and tried again the next time the page is shown),
  `setPage(docId, pageIndex, pdfPage, { optionalContent, open })` (a null page clears and cancels; `open(signal)` gives a page of a
  short-lived second PDF.js document to read the lines from, `pdf/lines-reader.js`: it has its own worker, is built from `pdf.getData()`,
  and is destroyed right after the lines are out or at once when the read is cancelled), `release(docId)`, `segments()`
  (the page's `Float32Array`, dashes merged; empty until ready), `whenReady()`. Four pages are cached. `main.js` calls
  `setPage` after the first picture of a page is drawn.
- `query` kinds and weights are described at the top of `snap/query.js`. Everything is relative to the query radius, so the result
  does not depend on zoom, paper size or pipe size. 'end' is a corner or a free end; smooth joints inside flattened curves are
  not offered. 'cross' includes tees. A snap must never mislead: 'mid' is offered only for two near-parallel lines that look like the two walls of one pipe
  (0.12 to 4 radii apart, closer than 0.4 of their length, ends lined up or all four ends joined to other lines), with the
  cursor in the middle half between them and no other line in the strip; otherwise the nearest real line wins. A line exactly
  between such a pair (a drawn centreline) wins over the walls. Work per query is capped (4000 segments, nearest cells first). Two crossing midlines give a 'cross' (pipe corner).
- `lines.extract(page, { signal, optionalContent })` returns segments in page space. Curves are flattened (0.15 pt); filled thin
  boxes become centrelines; dashes drawn as separate segments are merged only when clearly one dashed line (4 or more regular pieces, gaps no longer than a dash,
  pieces not joined to other lines); layers hidden by default are skipped.
  Segments of paths PDF.js marked transparent, clips and off-page lines are dropped.
- Snap UI: `ui/snap-ui.js` draws the marker (square end, X cross, diamond mid, circle line), the Snap button (in the top bar,
  after the tool buttons) and the status text. The toggle key is **N**.
- `tests/bench/snap-bench.mjs file.pdf` prints timings and peak memory.

## Added in Task 5

- `core/scale-ops.js` (pure): changing a page draft (`addScale`, `useScale`, `changeScale`, `replaceScaleFromReference`, `removeScale`,
  `assignRouteScale`), counting use (`usage`, `usageText`), the wording of a reference preview and of a check (`previewReference`,
  `previewFactor`, `describeCheck`), and carry-over (`carryCandidates`, `carryDecision`, `sourceLabel`). A new scale becomes the active
  one; the first scale on a page also goes to everything drawn before it. Default names are "Scale 1", "Scale 2" (a name made from the
  ratio would go stale when N is edited). Changing N turns a measured scale into a typed ratio and drops its `ref`.
- Setting a scale from a dimension keeps `ref` and method `reference` even when the person picks the standard value (N is then the
  standard one); a carried scale is a copy with method `ratio` and `ref` null.
- `tools/scale.js` is the scale tool (no key and no button; `snaps: true`). `begin('set' | 'check')` restarts picking; the panel calls it after `tools.use('scale')`.
  The dialogs and commits are in `ui/scale-actions.js`, which every scale change goes through (one undo step each).
- Carry-over (`ui/carry-over.js`) is applied by itself only for a page of the same size, never seen before, when "Use this scale for new
  pages and files" is on. It is kept in the session, not in the save file. Notes such as "Carried over from ..." are kept the same way.
- `view/scale-ref-layer.js` draws the active scale's reference line. `css/scale.css` holds the scale styles.
- Routes panel: with more than one scale on the page each route row shows a `.route-scale` chip that opens a menu of the scales.
- Status bar: a page with no scale reads "not set, lengths are paper mm" in a warning colour.


## Added in Task 8

- `core/fittings.js` (pure): `placementAt(route, pt, { cornerRadiusPt })` gives the nearest marker position (a corner reads as `t = 0` on the segment that
  starts there; the last corner as `t = 1` on the segment before it), `addMarker`, `removeMarker`, `moveMarker`, and the elbow corrections `elbowState`,
  `setElbow(route, pointId, 'auto'|'90'|'45'|'none')` (Automatic removes every correction in the group; others store one on the group's lead point),
  `nextElbowChoice` (cycle order Automatic, 90, 45, Not an elbow, skipping a choice that counts the same as Automatic) and `elbowTags`.
  `core/route-text.js` gains `fittingParts(summary)` for the panel line, zeros left out.
- `view/fittings-layer.js`: draws tees, valves (hidden when the route is under 48 px on screen) and the elbow tags of the selected or hovered route.
  A tee with a known direction is drawn with the stem of its T pointing out of its third opening (`drawTeeSymbol` option `stem`, from `teeFrame`); without one, as before. Passed to tools as `ctx.fittingsLayer` with `setHoverMarker(id)` `setMarkerPreview({ markerId, pointId, t } | null)` and `setRoutesPreview(routes | null)` (tees as they will be during a corner drag). `routesLayer.setHover` also redraws it.
- `tools/fitting.js` (`fitting`, key F; 1 tee, 2 valve; the choice is remembered). Click a route to place, click a fitting to remove it, click an elbow tag to cycle it.
  The select tool selects fittings (`store.selection` type `marker`), drags them along their route and removes them with Delete.
  `ui/elbow-menu.js`: right-click on a corner of the selected or hovered route, in the select or fitting tool, chooses what the elbow counts as.
  `tools/route-commit.js`: `commitRoute(store, label, routeId, change)`, one undo step for one route.
- Review fixes: a second press at the same place within 500 ms is ignored in the fitting tool (double-click); removing a fitting shows a toast with Undo; fittings of a route under 48 px on screen are not drawn
  and take no clicks (`fittingsShown`); an elbow tag takes clicks on its own shape only and yields to a pipe or fitting right at the pointer; tags move aside for route labels (`elbowTagSpots(route, viewport, avoid)`).
## Added in Task 4

- `ui/names.js` (pure): `naturalCompare`, `displayName`, `shortenName(name, max)` (middle ellipsis), `tabLabels(fileNames, max)`
  (hides a start the names share, at a word boundary, so the part that differs stays readable) and `pageSizeLabel(width, height)`
  ("A3 landscape", or millimetres for unusual sheets). `ui/open-summary.js` (pure) words the messages after opening several files.
- `ui/opener.js`: `createOpener(...)` returns `{ openFiles(files), pending() }`. A batch opens in natural name order, shows
  "Opening n of N…" in `#status-opening`, asks for a password in a dialog (wrong password: asks again; Cancel skips the file),
  never stops at a bad file, keeps a typed password in memory only while that file is open (`main.js` hands it to the line reader,
  which opens its own copy; it is never saved, logged or on `window.__app`), and ends with one toast for failures and one for files that were already open. The active file
  becomes the first one that opened or that was already open.
- `loader.openPdf(bytes, name, { password })`; a `PdfOpenError` with code `password` has `wrongPassword`. `hasPdfHeader` is exported.
  Dialog fields can have `type: 'password'` (not trimmed).
- `store`: `setActive(docId)` without a page opens the page that document last showed. `moveDocument(docId, toIndex)` (event
  `documents` with `type: 'move'`). `hasUnsavedChanges(docId)`. The `page` event after `undo()` or `redo()` carries `pages`: the
  indexes of the pages that changed. `ui/pages.js` shows such a page when it is not the one on screen.
- `ui/tabs.js`, `ui/pages.js`, `ui/menu.js` (pop-up list used by the tab right-click menu, the list of all files and the list of pages).
- Shortcuts: `Alt+Left` or `[` previous file, `Alt+Right` or `]` next file, `PageUp`/`PageDown` previous/next page. None wraps.
- Closing goes through `closeDocuments(ids)` in `main.js`: one question for all files that have unsaved changes or a route in progress.
- Memory: `pdf/release.js`. When the user moves to another file, a dense last page (20,000 drawing operations or more, or not yet
  known) is cleaned up with `pdf.cleanup()` and that finishes before the next page is parsed, so two dense pages are never held or
  parsed at once. A light page is kept, so coming back is quick. A dense A0 sheet holds about 800 MB of parsed drawing. Within one
  file the stage still keeps the last three pages.
- Memory while away: `pdf/away.js`. When the tab has been hidden for 2 minutes (`__app.away.delay`), `stage.releaseDrawings()` calls
  `page.cleanup()` on every dense page the stage holds. It waits for another 2 minutes if files are being opened, lines read or a
  picture drawn. The pictures, routes, snapping and view stay; the next sharp picture parses the drawing again.
- Opening a batch switches to its first new file only if the user is still on the file and page they were on when it started and no
  route or point picking is in progress. Different files always get different tab labels (`tabLabels`). Alt+Left and Alt+Right are
  cancelled everywhere (browser back), except in text fields on a Mac.

## Added in Task 9

- `tools/measure.js` (`measure`, key M, `snaps: true`): click two points; the second click stores a `Measure` with the page's `activeScaleId`
  (null shows paper mm), selects it and stays ready. Shift locks the angle. The pointer label shows the length, and the scale when the page has more
  than one. A double-click is judged by the raw pointer position and time (as in trace), so it never makes a zero-length or a second measure. Esc takes
  back the first point, then leaves the tool. While a first point is placed the tool owns undo and redo (`ownsHistory`).
- `core/measure-text.js`: `measureName(page, id)` gives "M1", "M2" from the **position in `page.measures`**, so the names are not stored and deleting
  one renumbers the later ones; the list and the drawing use the same function. `measureWords(page, measure)` gives the length text and the scale name.
- `view/measures-layer.js` (`ctx.measuresLayer`: `setHover`, `setPreview`, `setDimmed`): dark slate dimension line with a white edge, a small tick across
  each end and a label "M1 · 12.34 m". Labels keep clear of route labels and of each other (`placeLabelAlong`, now exported from `routes-layer.js`), are
  hidden on a measurement under 40 px unless selected or hovered, and fade while a route or measurement is drawn or dragged.
- Select tool: a measurement is selected by clicking its line (it wins over a route band underneath), either end can be dragged (snap and Shift), Delete removes it.
  Each is one undo step ("Move measurement end", "Delete measurement").
- `core/results.js` (pure): `routeResult`, `listFileName`, `plainMetres` (see "Export" under Task 16).
- Panel: `index.html` wraps the three sections in `#panel-scroll` and adds `#panel-details`, pinned under it, so the selected route's results are always on screen.
  `ui/panel-sections.js` makes section headings collapse buttons (headings are sticky); `ui/measures-panel.js` fills `#panel-measurements`; `ui/route-details.js`
  fills `#panel-details`;
  Styles are in `css/results.css`.
## Added in Task 10

- **The file.** `core/project.js` (pure): `serialise(project, { savedAt?, waiting? })`, `parse(text)`, `match(savedDocs, openDocs)`, `defaultFileName(name)`,
  `hasContent(doc)`, `sameMeasurements(a, b)`, `SaveFileError` (codes `not-save-file`, `newer-version`, `damaged`, `too-large`), `LIMITS`.
  The text has a plain-English summary for people (read only), then one data block between
  `----- PDF MEASURE DATA START, checksum <16 hex> -----` and `----- PDF MEASURE DATA END -----`. The block is JSON:
  `{ format: "pdf-measure", version: 1, savedAt, documents: [{ name, byteLength, fingerprint, pageCount, pageSizes: [[w, h], ...], pages: { "<index>": { scales, activeScaleId, routes, measures } } }] }`.
  Pages with nothing on them are left out (their sizes are in `pageSizes`). Document ids are not written; `parse` gives fresh ones. Passwords, local paths and
  session notes (such as "carried over") are never written; names are cut to the file name. The checksum is the first 16 hex digits of the SHA-256 of the
  block with CRLF and trailing spaces removed, so line-end changes do not matter. A mismatch is a warning (`checksumOk: false`), not an error, when the data validates.
  `parse` copies only known fields into fresh objects (unknown fields are ignored), refuses non-finite numbers and the ids `__proto__`, `constructor`, `prototype`,
  and stops at the limits in `LIMITS` (80 million characters, 500 PDFs, 20,000 pages per PDF, 20,000 routes, scales or measures per page, 4 million points).
  A newer `version` is refused with advice; the format changes by raising `version`.
- **Matching** (`match`): by fingerprint first, so a renamed PDF still matches; then the same name (case ignored) with another fingerprint is a `changed` drawing;
  otherwise `missing`. Each entry has `pageCountDiffers` and `sizeDiffers` (pages whose sheet size is not the same by `comparePageSize`).
- **Controller** `ui/save-load.js` (`window.__app.saveLoad`): `save({ saveAs })`, `chooseSaveFile()`, `loadFile(file, handle?)`, `keepForLater(docId)`, `isDirty()`,
  `waiting()`, `idle()`. `ui/save-io.js` holds the browser parts (file pickers, permission, write, download) and looks features up when called, so tests can replace them.
  `ui/save-text.js` has the wording. `dialogs.prompt/confirm/alert` accept `content` (a node built from text) and `wide`.
- **Saving**: Chrome and Edge use `showSaveFilePicker` once and keep the handle, so saving again (and Ctrl+S) overwrites the same file; Ctrl+Shift+S always asks. A cancelled
  picker, a refused permission or a failed write leaves the data unsaved and the old file as it was. Other browsers download. After a write, `store.markSaved(written)` marks only
  what was written, so an edit made during the save stays unsaved. Load uses `showOpenFilePicker` where it exists (keeping the handle), else a file input.
  A `.txt` file dropped on the window, or picked together with PDFs in Open, is a save file; PDFs open first, then it loads.
- **Waiting measurements.** A browser cannot open the PDFs, so measurements of PDFs that are not open are held in memory ("waiting") and written by every later save; the header says
  so. They attach by themselves when the PDF is opened (by fingerprint; a same-name PDF with other content asks "Attach anyway" or "Skip"). The status bar shows "Waiting for n PDFs"; its dialog
  has Forget (two clicks), the only way to drop held measurements.
- **Closing a PDF** that has measurements keeps them as waiting data (`keepForLater` runs in `closeDocuments`), so a save after closing never erases them. The close question for unsaved
  changes says they are kept for the next save but lost if the page is left without saving.
- **Loading rules.** Nothing is merged. A PDF that already has different measurements, a changed drawing, or waiting measurements that differ from the file's, is asked about per PDF
  (select field; the safe choice is the default) in one dialog; Cancel changes nothing. Attached documents get their history cleared and are clean (`replaceDocumentData(id, pages, { saved: true })`);
  a changed drawing that is attached stays unsaved, because the file holds the old fingerprint. If the new PDF has fewer pages and measurements would be left without a page, the old entry stays waiting.
  A kept-current choice or older waiting data not in the file leaves the project unsaved. The Save button shows a dot and the page title a bullet while `isDirty()`; `beforeunload` uses it.
- `store.markSaved(written?)` and `store.replaceDocumentData(id, pages, { saved })` gained the optional arguments described above.
- Review fixes: at most one waiting entry per fingerprint (`hold`); a file listing one fingerprint twice is refused as damaged; held-versus-file differences are asked about too.
  The per-PDF choices have no preselected answer and Load stays off until each is answered (`dialogs.prompt({ requireAll })`, select `''` placeholder). When any part of a file is not
  taken over, the file handle and name are dropped, so the next Save asks where to save. Save and load share one queue. Open or held PDFs the loaded file does not list are
  listed in the report and keep the project unsaved. Ctrl+S, Ctrl+Shift+S, Ctrl+O and Ctrl+Shift+O are captured on `window`: in a field the field is blurred (committed) first, in a dialog nothing happens, and the
  browser's own action never runs. Saving while a route is being traced says it is left out. PDFs saved with nothing on them are not held.


## Added in Task 12

- **Data model unchanged.** A route is still one continuous line; merging and splitting only change which routes exist. Routes that meet in the middle (a branch) are never merged: the totals already add them.
- `core/route-edit.js` (pure, property-tested): `splitRoute(route, at, { page?, id? })` with `at` a corner id or `{ pointId, t }` gives `{ first, second, atCorner, lost }` or `null` at an end of the route.
  The first part keeps id, name, colour; the second gets a new id, `nextName(page)` and `nextColor(page)`; both keep `scaleId`. Lengths add up exactly, every fitting stays at its place on the drawing on exactly one part
  (one exactly at the cut goes to the first), corrections stay with their corners. The cut becomes an end of both parts, so an elbow there is no longer counted (and a correction on that corner goes with it); `lost` is how many 90s and 45s that cost.
  `reverseRoute(route)` re-expresses markers (`t` becomes `1 - t` on the segment that now starts at the other end). `mergeRoutes(a, b, { aEnd, bEnd, join })` joins `b` onto `a` end to end, reversing either as needed;
  ends within `JOIN_TOUCH_PT` (0.5 pt) become one corner, otherwise `join: 'straight'` adds a straight piece (reported as `added`, in points) and `join: 'touch'` throws, so a gap is never bridged by accident.
  The result keeps a's id, name, colour and scale; routes with different `scaleId` throw. `endPairs`, `chooseEnds(a, b, pointer, radiusPt)` (nearest pair, or the end the pointer is near), `meetInMiddle(a, b, tolPt)`
  and `planMerge(page, a, b, { pointer, radiusPt, tolPt })` (what the merge preview and click use; refusals carry a plain `reason` and a `short` label).
- `ui/route-ops.js` (`routeOps` on `window.__app`): `split(routeId, at)`, `merge(aId, bId, { aEnd, bEnd })`, `startSplit()`, `startMerge()`, `selectedRouteId()`. Each split or merge is one undo step ("Split route", "Merge routes"),
  selects the first part or the merged route, and shows a toast with Undo (it names an elbow lost at the cut, or the length a join adds).
- Tools `split` and `merge` (`tools/split.js`, `tools/merge.js`) have no tool-column button. They are started by the Split and Merge… buttons in the route details, by the keys X and J (only from the select or fitting tool), or from the route menu,
  work on one route (`begin(routeId)`) and return to select when done or on Esc. Split: scissors and a cut mark follow the pointer along the route; within 9 px of a corner the cut is at the corner; an end shows "End of route: nothing to split" and a click only gives a hint.
  Merge: hovering another route highlights it and previews the join at the chosen ends (dashed piece and "Join adds 1.20 m" when apart, "Join Route 2 to Route 1" when they touch); the click is the confirmation. Refusals (different scales, one with none, a branch) show a red label and the full reason in a toast.
  While it is on, a row of the Routes list does the same for its route (`tool.preview(id)` on hover and focus, `tool.take(id)` on click or Enter, at the nearest ends); a row of another page only says why not.
- `ui/elbow-menu.js` is now the route menu: right-click anywhere on a route (it becomes the selected one). On a corner the four elbow choices come first, then "Split here" or "Split at this corner" and "Merge…" (`.menu-action`).
- `core/totals.js`: `projectTotals(project)` (same shape as `pageTotals` plus `pages`; lengths are summed at full precision and rounded only when shown; a route without a scale is in `unscaledRoutes` and the counts but not in `metres`).
  `core/totals-text.js` holds the wording (`totalLine`, `totalCountsText`, `unscaledNote`, `routesText`).
- `ui/totals-panel.js` fills `#panel-totals`, pinned at the very bottom of the side panel (under the route details) whenever the page has a route: "Total, this page: 3 routes, 128.45 m", a dense row of 90°, 45°, tees and valves, a warning for routes without a scale, and, when other pages or files
  also have routes, "All open files: ..." in the same form. Quick measurements are never included (small text and tooltip say so). "Copy all routes on this page" moved here (button "Copy table"). The copied table ends with a `TOTAL, n routes` row.
  The route details were slimmed (scale and run count moved to the name row) and gained Split and Merge… buttons.
- Save file summary (`core/project.js`, summary only, never the data block): a `Total, this page` block under every page with routes and a `Total, all PDFs in this file` block at the end (waiting PDFs included).
- Scale dialog (`ui/scale-dialog.js`): `evaluate` may return `options` (radio buttons: `{ label, selected, items: [{ key, label, value }] }`); an action's `value`, or `enter`, may be a function that receives the chosen option's value, and the choice survives further typing.
  Setting a scale from a dimension now asks two things: the value (radio buttons "Standard 1:75" / "Exactly as measured 1:75.2", only when a standard value is suggested, starting on what was measured) and what to do (buttons "Add as another scale" and "Replace Scale 1 (updates 2 routes)" beside Cancel,
  no default and Enter does nothing; with no scale yet one "Set scale" button, which Enter takes). The "read as metres" and "use anyway" safeguards are unchanged.

## Added in Task 11

- `ui/shortcuts.js`: every key and mouse action the help dialog lists, and the keys the toolbar, fitting tool, snap button and `main.js` register. `ui/help.js` builds the dialog;
  `tools.shortcutCombos()` lets a test check that every registered shortcut is listed. The help is short (five steps, six mouse lines, the essential keys). `QUIET_KEYS` are registered keys that are not in the help (0/Home fit, PageUp/PageDown); the tests check that every registered key is in `KEYS` or `QUIET_KEYS` and that the removed ones (F, X, J, + = -, [ ], Alt+arrows, Ctrl+O, Ctrl+Shift+O) are not registered. Ctrl+O and Ctrl+Shift+O still have their browser default stopped in `ui/save-load.js` but run nothing; the tee tool, Split, Merge and zoom are buttons only.
- Tees on corners (`core/bends.js`): `teeCorners(route)` gives the ids of points a tee sits on (a marker at `t = 0` on the point, or `t = 1` on the segment before it; valves are ignored).
  `elbows()` counts no elbow for a group, automatically, if any of its points has a tee and no correction decides; `BendInfo.tee` says so. Nothing is stored, so removing or moving the tee brings the
  elbow back, and split, merge, reverse, totals, copied tables, the save summary and elbow tags (`elbowTags`, `elbowState.autoKind`) all follow from `elbows()`. A correction at the corner wins.
  `elbow-words.js` has the toast sentences `teePlacedNote` and `teeRemovedNote`.
- In the select tool,
  hovering a segment of the selected route draws "segment of total" beside the pointer (layer `handles`).
- Dialogs opened by a click on the drawing wait for the press to end (`ui/press.js` `afterRelease()`, used by `dialogs.js` and `scale-dialog.js`), so the rest of the click cannot take the focus. `dialogs.prompt`
  takes `focusField` (the scale pencil puts the cursor in the number) and `className`.
- `snap.pending()`: a page is about to be shown, status `loading` until its lines are read. `main.js` calls it instead of `setPage(null)` when switching pages.
- Layout: `.app` has a minimum width of 900 px; below it the window (`html`) scrolls sideways.

## Changed in Task 13

- The left tool column is gone; the drawing starts at the left edge of the window. The top bar reads, left to right: app name, Open, Save, Load | Undo, Redo | tool buttons (`#topbar-tools`: Select, Trace, Quick measure, Fitting, then the Snap toggle `#btn-snap`) | page control (`#page-control`) | Help at the far right.
- `ui/toolbar.js` fills `#topbar-tools`. Each button's `title` and `aria-label` carry the key, for example "Trace route (T)". The tool in use is a filled button (`aria-pressed="true"`); Snap is only tinted while on. There is no arrow-key roving: every button is a normal tab stop.
- The scale tool is still registered (the scale panel starts it with `actions.startPick`), but it has no button and no key. While picking a scale no tool button looks active. `TOOL_KEYS` and the help list no longer have S.
- `ui/pages.js` builds the page control in the top bar: "Page", previous, a number box, "of N", next and the page list. It is hidden for a file of one page. PageUp and PageDown are unchanged. The status bar keeps the sheet size ("A1 landscape") in `#status-page`, written by `ui/status.js`.
- Narrow windows: below 1130 px the app name is hidden, below 1030 px Open, Save and Load show only their icons (they keep titles and aria-labels). The top bar never wraps and clips nothing from 900 px up, including a file of three-digit page count.
- The fitting tool's switch stays on the stage. `--tool-w` and the `.toolcol` styles were removed; the stage already follows its own size through a `ResizeObserver` in `view/stage.js`.

## Changed in Task 15

- Junctions (`core/junctions.js`). `routeFittings(page, route)` is the one pure function behind every count. It returns `count90, count45, teesStraight, teesBranch`, the tees to draw and a `byPoint` map.
  Nothing it derives is stored and nothing is cached, so undo, split, merge, reverse and load all follow. If the END of a route lies within `JUNCTION_TOUCH_PT` (1 pt on paper, independent of zoom)
  of another route that passes through that place (a corner or along a segment, not that route's own end), the passing route gets one automatic tee and the branch gets nothing. At a counted
  elbow the tee is a "branch" and replaces the elbow; on a straight stretch, or a turn under 15 degrees, it is "straight". Several branches at one place make one tee. A correction at the corner
  (`route.bends`) wins; `'none'` also suppresses the automatic tee. A hand-placed tee (marker kind stays `'tee'`) follows the same shape rule and counts once with an automatic tee within 1 pt.
  `junctionTees`, `junctionKeys` and `teeKindAt` are the smaller helpers.
  After review the counting also has these rules. An end that runs along the other pipe (its end segment within 15 degrees of a way the pipe goes on from that place) is no junction. A route that ends
  on its own middle (not its last two segments' shared corner) has a tee there, and so does a branch at the start point of a closed loop (straight or branch by the turn at the start). Where a route
  passes a place twice the nearest pass decides, a corner on a tie. A branch end within 3 pt, along the main, of a counted corner is that corner (`JUNCTION_CORNER_PT`). A hand tee on a route's own end that
  is a junction is not counted (`endIsJunction`), and the fitting tool sends a click there to the passing route's tee (`junctionTeeAtEnd`).
  Three or more route ends at one place with no pipe passing count exactly one tee: the two ends most nearly in line are the pipe, the tee belongs to whichever of the two comes first in the list, and it is
  straight when that pair turns less than 15 degrees, else branch. Two ends meeting still count nothing. So cutting a main at a junction keeps its tee, and the split and merge messages (which come from the
  page totals before and after) say nothing about tees in that case.
- `core/bends.js`: `BendInfo.shape` is the corner's kind ignoring tees; `elbows(route, { teePoints })` takes the extra tee corners.
- `core/totals.js` `routeSummary` uses `routeFittings`; `pageTotals` and `projectTotals` sum it. Lengths still come from `routeSummary`, so routes with their own scale and junctions between scales both work.
  `results.js`, `route-text.js` and `totals-text.js` print two tee columns and "tee (straight)" / "tee (branch)". With 200 routes of 30 points `pageTotals` takes about 13 ms warm.
- `core/junction-words.js`: `junctionChange(before, after, routeId)` gives the one short toast when finishing or moving a route adds or removes a junction; `autoTeeNote` is the text shown when the
  fitting tool clicks an automatic tee. `core/elbow-words.js` has `elbowTotals(page, ids)`, `teeTotals`, `teeChange` and `withRoutes` for the split and merge messages.
- Drawing (`view/fittings-layer.js`): the 90/45 tags, hover, selection and click-to-cycle are removed, with their CSS and tests. A tee is a small badge on the pipe: outlined for straight, filled for
  branch, automatic ones smaller and lighter. Automatic tees cannot be dragged or deleted. A correction stays on right-click at a corner (`ui/elbow-menu.js`, which now says "Now: 90° elbow").
- Fitting tool (`tools/fitting.js`) places a tee in two clicks: the first pins a ghost on the route (same targeting as before, nothing committed), the second commits one undo step "Place tee" with the `branch` the pointer
  chose (straight: the side of the pipe it is on; corner: the nearer of the two third openings; within 6 px of the tee the last choice stays). The ghost is drawn in its final direction with a 30 px dashed stub.
  Esc drops the pin (a second Esc leaves the tool); a change of page, file or tool, or the route going away, drops it too. The double-click guard (same spot within 500 ms and 4 px) still applies to the second press.
- Fitting tool (`tools/fitting.js`): tees only. The Tee/Valve switch and keys 1 and 2 are gone; the tool id stays `'fitting'` and key F. If the selected route is within reach it gets the fitting,
  otherwise the nearest does; the ghost takes that route's colour and names it when several are in reach. The same preference applies to removing a fitting and to the right-click menu.
- Tee direction (`core/tee-branch.js`): a tee marker has an optional `branch`, relative to the route's direction of travel. On a straight stretch (tee straight) it is `'left'` or `'right'`, the side the third
  opening leaves (page y grows downwards, so a positive turn is right, as in `breakdown.js`). On a corner (tee branch) it is `'ahead'` (the third opening continues the incoming leg, so the route comes in on the
  run and leaves through the branch: "inlet at straight") or `'behind'` (it continues the outgoing leg backwards: "inlet at branch"). A value that does not fit the tee's present shape (after a drag, a moved
  point or an elbow correction) is kept in the data and treated as no direction (`branchFor`); nothing clears it. `TeeInfo.branch` carries the fitting value. `reverseRoute` swaps left/right and ahead/behind,
  so split and merge keep the physical direction. The save file writes `branch` when present and refuses a value other than the four words as damaged (`validatePage`); the format version is unchanged,
  a marker without the field has no direction. Automatic tees work it out in `automaticTees` from the direction each branch route leaves in (`leavesTo`): left/right of this route's travel, or on a corner the
  nearer of the incoming leg's direction ('ahead') and the reverse of the outgoing leg's ('behind'). Branches that disagree, and a three-way meeting, give none. A hand-placed tee that takes over an
  automatic junction keeps its own value. `teeFrame(route, tee, byPoint, branch)` gives `{ run, stem, third }` in degrees (the bar of the T along `run`, its stem along `stem`, the third opening along `third`);
  for a corner 'ahead' the run is the incoming line and the stem the outgoing leg, for 'behind' the run is the outgoing line and the stem points back down the incoming leg. `branchToward` picks the value from a
  pointer direction. `teeShapeAt(route, place)` is what a tee placed at `place` would be.
- Valves (`core/valves.js`): `VALVES_ENABLED = false`. The `'valve'` marker kind stays valid and is saved untouched, but `activeMarkers` hides it from drawing, counting and clicking. The load report
  says how many hidden valves a file holds (`hiddenValveNote`). Switching them back on is a change in this one module.
- Route snapping (`snap/routes.js`, option `routes` of `snap.query`, `snap.setRoutes(provider)` in `main.js`): tracing, continuing a route and dragging a corner snap to the ends and corners of other
  routes first, then anywhere along them. These win over drawing lines, work on scans, obey the Snap toggle and Alt, and never snap a route to itself except closing on its own start (a corner drag ignores every route it moves, `ignoreRoutes`). Tools
  add their options through `snapOptions()`; `view/snap-hint.js` draws "joins Route 1" next to the usual marker.
  `chooseSnap` decides between a route hit and a drawing hit: the nearer wins, the route with a bonus of 2 px of the 10 px radius (never more than half its own distance); a pointer on a drawing line
  (within half a pixel) keeps the drawing unless the route is as close; a drawing end or crossing that lies on the route that was hit wins over the plain place along it and is placed exactly on the route.
  With Shift (`core/constrain.js`) a locked direction that passes within about 4 px of a route corner or end ends exactly on it (`snap.routeCorners`), and the result's `joins` names the route, also while locked.
- Joined corners: dragging a corner or end also moves, to the same target, every point the page's routes have within `JUNCTION_TOUCH_PT` of it (neighbouring points of one corner keep their distance to each other), and both ends of a closed loop
  (`joinedPoints` and `movePoints` in `core/route-edit.js`), as one undo step. A route end joined partway along a piece that moves (`joinPartway` in `core/junctions.js`, the test that counts tees) keeps its share of that piece's length, also when a + handle is pulled out of it (`carryBranches`). Nothing is stored about the join. Ctrl or Cmd, followed when it is pressed or let go as well as on every move, leaves the other routes where they are.
- Near misses (`nearMiss` in `core/junctions.js`, `ui/near-miss.js`): when finishing, extending or moving an end leaves it more than 1 pt but within 10 px of another route's pipe (not beside that route's own end),
  a toast says "Route 5 stops just short of Route 1, so no tee is counted." with a Join button that moves the end onto the route as one undo step. Deleting a route (`deleteRoute` in `ui/route-ops.js`, used by the
  panel and the select tool) says how many tees the others lost, with Undo.

## Changed in Task 14

- **One scale per page, own scale per route.** The save format (version 1) is unchanged. `page.scales` still holds entries and `activeScaleId` names the page scale; a route with another entry as `scaleId` has its own scale. Method `factor` stays valid when
  reading old files but nothing creates it. A page with no `activeScaleId` has no page scale even when `scales` is not empty (own scales of routes work before the page has one).
- **Old files** with several scales on a page load as they are: the active scale is the page scale, routes that used another keep it as their own scale, and measurements that used another keep it (their label names it). Nothing changes length.
- `core/model.js` `applyFirstScale(page, scaleId)` now gives every route and measure with no scale the scale and makes it the page scale, unless the page already has a different page scale. Routes with an own scale keep it.
- `core/scale-ops.js` (pure): `pageScaleOf`, `hasOwnScale`, `ownScaleOf`, `ownScaledRoutes`, `usage`, `usageText`, `pruneScales(page)`, and the page-draft changes `setPageScale(page, { n, method, ref })` (first scale, or the existing entry changed in place; returns
  `{ first, changed, before, affected, scale }`), `setRouteScale(page, routeId, ...)` (own entry changed in place when only this route uses it, otherwise a new entry, so editing one never changes another), `usePageScale(page, routeId)`.
  `suggestScales(project, target)` gives `{ here, others }`: scales used as page scale on other pages, grouped by scale, most used first, with `pages`, `pagesText` ("pages 1-4, 7", from `pageRanges`), `sizeDiffers` (this sheet is not the size of any page in the group) and `source`.
  Removed: `addScale`, `useScale`, `changeScale`, `replaceScaleFromReference`, `removeScale`, `assignRouteScale`, `previewFactor`, `factorAsMillimetres`, the factor maths in `scale.js` (`nFromFactor`), carry-over candidates and decisions.
  `describeCheck` `others` are `{ name: route name, n }` of routes with an own scale; a failed check offers only "Change scale to 1:N (updates x routes)" and never adding a scale.
- `ui/scale-actions.js`: `setRatio(n)`, `useScale(n, from)`, `setRouteRatio(routeId, n)`, `useRoutePageScale(routeId)`, `startPick('set' | 'check' | 'route', routeId?)`, `finishPick`. Each is one undo step. A change says how many routes and measurements follow, with Undo (`toastWithUndo`).
  The scale tool's `begin(kind, routeId)` has a third purpose, `'route'`: the result goes to that route only. The measure dialog has only "Set scale" / "Change scale (updates ...)" and Cancel; with something to replace, Enter does nothing.
- `ui/scale-panel.js`: no scale yet shows one line, the suggestions, "Measure a dimension", a ratio field and the sheet size; a scale shows one row, `1:100`, with Edit, Measure again and Check. `ui/ratio-form.js` is the ratio field shared with the route popover (unlikely values need a click, never Enter).
  `ui/carry-over.js` has `suggestions()` and `apply(suggestion)`; it never applies anything by itself. A suggestion for a sheet of another size shows "different sheet size, check it" and needs a second click. Other files' scales are in a closed "From other files" dropdown.
- `ui/panel-sections.js` returns `setOpen`, `isOpen`, `setSummary(bodyId, text, { warn })` and `onToggle(bodyId, fn)` (only the person's clicks). The Scale heading shows `SCALE  1:100` or `SCALE  not set` (warning colour). The section opens by itself on a page without a scale and folds when the page has one; what the person opens or folds stays until the page changes.
- `view/scale-ref-layer.js`: draws the page scale's reference line only while the Scale section is open (`setShown`).
- `ui/route-scale.js`: the popover opened by the "Scale for this route" button in the route breakdown dialog (`ui/breakdown-dialog.js` `routeContent`: a ruler icon beside the title, its `title` saying what the route uses, accent when that is not the page scale; it passes scale actions for the route's own page and closes the dialog before "Measure a dimension" starts a pick) (state line, ratio field, "Measure a dimension", "Use page scale") and the chip with the own ratio (`ownScaleChip`, also in the route details). The routes list rows have no scale button; deleting a route prunes unused entries (so does the select tool's delete). `ui/scale-menu.js` is gone.
- Split keeps the own scale on both parts. Merge compares `scaleId`s; a refusal says which route uses the page scale and which has its own, and mentions the scale button. Tracing and continuing a route use the route's own scale (its live label says "at 1:N"). Quick measurements always use the page scale.
- The status bar shows the page scale only (`1:100`, or "not set, lengths are paper mm"). The save file summary says `Page scale 1:100 (...)` and, for a route, `own scale 1:75 (...)`; scale names are no longer written there.
- Removed: "Add another scale", the scale list with radio buttons, names, delete, "Enter a factor", "Use this scale for new pages and files", notes such as "carried over", and the hover on a scale row.

## Changed in Task 16

- **Routes of the whole file.** `ui/routes-panel.js` lists every route of the active file. With routes on one page it is the plain list it always was. With routes on more than one, each page is a group under a small heading ("Page 2", with its count; the page in front says "this page"), the page in front first, then the others in page order. Other groups fold with their heading; folds are kept in memory by `docId:pageIndex` and a file with more than 30 routes on other pages starts with them folded. Rows are built only for open groups, and nothing redraws on pointer moves (only on `page`, `active`, `documents` events). The section heading shows the count (`panelSections.setSummary('panel-routes', '12')`).
- A click on a route of another page does `store.setActive(docId, page)` then selects it. The list redraws with the new page first, so a double-click that lands on the redrawn list is recognised by `ev.detail` and a short `jump` record; it zooms after `whenShown()` (main.js passes `() => display`, the promise of the page being drawn). Rename, colour, own scale and delete take a `pageIndex` and commit on that page of the active file without changing page. `deleteRoute(deps, routeId, { pageIndex })` in `ui/route-ops.js` always toasts, with Undo, for a route on another page ("Deleted Route 5 on page 3."). Undo of a change on another page shows that page, as undo always did (`ui/pages.js`). `createRouteScale().button(page, route, rowActions)`: the row passes actions for its page (`scale-actions.js` `setRouteRatio(id, n, pageIndex)` and `useRoutePageScale(id, pageIndex)` gained the page); "Measure a dimension" goes to the page first.
- **Names and colours are chosen over the whole file.** `core/palette.js` `fileRoutes(doc)` gives `{ routes }` of all pages; `nextName` and `nextColor` take it. Tracing (`tools/trace.js`, also the ghost colour) and `splitRoute(..., { page: fileRoutes(doc) })` use it. Old files with two "Route 1" are left alone.
- **Copy is gone**, with segment rows (`routeCopyRows`, `routeCopyText`), their tests and the "Copy all routes" button. Hovering a piece of the selected route still shows its length.
- **Route details** (`ui/route-details.js`, `#panel-details`): one compact block, about 70 px: name and own-scale chip, the length in big type and only the fittings the route has (`fittingParts`, "no fittings" otherwise), with Split and Merge in a column at the right. A route last selected on another page is never shown (the memory is per page).
- **Totals** (`ui/totals-panel.js`, `#panel-totals`): laid out like the selected route block: a label line (`This page` / `This file`) with the breakdown button (and Export on the file block), the length in 22px type, then `2 routes · 1 × 90° · 1 tee (straight)`. When routes are on more than one page (`file.pages > 1`) the `This page` block comes first and `This file` below it; a page without routes shows "No routes on this page". The block is redrawn only when the totals change, so a click on Export is not lost to a redraw. Routes without a scale: one quiet line ("1 route without a scale isn't in the length"); with no scale at all the paper length and "Set a scale to see lengths in metres". "All open files" is gone; `projectTotals` stays for the file's totals (`{ documents: [doc] }`) and the save summary.
- **Export** downloads one Excel file of the file in front: the pipe list of [ISOMETRIC.md](ISOMETRIC.md) section 1 and a Summary sheet, and a toast that also names routes without a scale and ends left open.
  - `js/core/pipe-rows.js` (pure): `pipeRows(doc, { first = 1 })` gives `{ rows, messages }`; `messages` are whole sentences, `first` is the number of the first row (to join the lists of several files). Floors are `Page n`.
  - `js/iso/pipe-list.js` (pure): a row is `{ line?, no, floor, route, direction, length (m or null), dn, end, branch, from }` with the words of the file (`from` is `''`, a row number, `'Pump'`, `'Tank'` or `'Start'`). `pipeListSheet(rows)` gives it as a sheet of a workbook. `readPipeList(text)`, and `readWorkbookList(sheets)` for a workbook, give `{ rows, errors, marks, notes }`: `errors` and `notes` are sentences, `marks` are `{ line, text }`; with any error `rows` is empty. `decodeText(bytes)` for a file, `endKinds(rows)` for what each row's end counts (`'90'|'45'|'tee-straight'|'tee-branch'|null`), `plainTee`, `COLUMNS`, `DIRECTIONS`, `ENDS`.
  - `js/core/xlsx.js` (pure): `writeXlsx(sheets)` and `readXlsx(bytes)`; `js/iso/summary.js` (pure) builds the Summary sheet; `listFileName` gives "<PDF name> - pipe lengths.xlsx"; `downloadBlob` (`ui/save-io.js`) saves it. PDF Measure loads the writer with `import()` when Export is pressed.
  - For this, `routeBreakdown` also returns `teeOf` (item to `TeeInfo`), a hand-placed tee in `routeFittings` has `replaces` (the automatic tees it takes over), and `junctions.js` exports `touchesPipe(pipe, route, end)`.
- The help lists the routes list actions and the Export step.

## Changed in Task 17

- `docs/GUIDE.md` rewritten for the current app; the help (`ui/shortcuts.js`) gained only the check step, "page scale" on Quick measure and "snaps to routes and lines" on Trace click.
- Removed as unused: `cumulativeLengths`, `segmentIntersection`, `turnAngle` (geometry) and `isSaveFileName` (project), with their tests. Constants and helpers used only inside their own module are no longer exported.
- Fitting tool: a tee symbol within 14 px of the pointer is what a click means (`TEE_ZONE_PX`). An automatic tee counts on any route, so a branch is never the target near its own end at a junction; a hand-placed tee of another route does not take the click from the selected route where they overlap. The ghost ring and the hint ("... Zoom in to place another tee here.") show it before the click.
- Toasts (`ui/toast.js`): the same plain text is refreshed, not repeated. `toast.sweep()` runs on the store's `active` event and removes every message except those shown with `keep: true` (errors, file reports, Save and Export, and Undo messages that name their page, `toastWithUndo`).
- Review changes: with a route selected and the pointer on it, only its own tees (and an automatic tee it makes as a branch) take the click; without that, any route's tee within the zone does. The "Zoom in" hint shows only when the pointer is 3 px or more from the tee. `toastWithUndo` takes `keep` from its caller (the list delete on another page); a refreshed message is a new node. Example lengths in the app text, help and guide are 5600 / 5.6 m.

## Task 18 (part 1)

- `core/breakdown.js`: a route as a sequence of runs and fittings. `routeBreakdown(page, route)` returns `{ name, total (m or null), paperMm, lengthPt, scaleN, items, counts }`; items are `{ type: 'run', m, mm, pt }`, `{ type: 'fitting', kind: '90'|'45'|'tee-straight'|'tee-branch', side?, branch?, auto }` and `{ type: 'note', text }` ("starts on Route 1" / "ends on Route 1", counting nothing). It adds no rules of its own: elbows, noise runs, corrections and tees come from `routeFittings` (so valves are skipped and counts equal `totals.js`), and the scale is `route.scaleId` on the page as in `totals.js`. A run is the polyline length between two consecutive fittings, so runs always add up to the route length; corners that count as no elbow do not split a run.
- Left and right are as seen on the drawing in the direction of travel (page y grows downwards, so east then south is right). Only elbows and tee (branch) have a side. A tee with a direction also has `branch`, written "tee (straight), branch left" and "tee (branch) right, inlet at straight" / "inlet at branch"; without one, as before.
- Words and table: `itemText` writes one item; `runRows(b)` gives `{ start, rows }`, one row per run with the fitting that ends it (a fitting with no run before it has its own row, `end` is "End" or "ends on Route 1"). A route without a scale gives runs in paper millimetres.
- Totals: `pageBreakdown(page)` and `fileBreakdown(doc)` (routes grouped by page, page numbers from 1) carry `totals` equal to `pageTotals` and `projectTotals`.

## Task 18 (part 2)

- `ui/breakdown-dialog.js`: one read-only dialog, `openRoute(docId, pageIndex, routeId, opener)`, `openPage(docId, pageIndex, opener)`, `openFile(docId, opener)`. It is a native `<dialog>` of its own opened with `show()` (not modal), docked at the bottom left of `#stage` (at most 420 px and 45% of its width, never taller than the drawing area; title, summary, strip and Close stay while the middle scrolls), so the drawing stays usable; while open it moves the toast stack to its right (narrower if need be) or above it, and a click on a row centres the view on the free part of the stage to its right; `dialogs.js` cannot be updated or closed from outside. It keeps only what it is about (ids) and recomputes from the store on `page`, `active` and `documents` events, so what it shows follows undo, delete and edits. It closes when the route, page or file is gone, on any file opened or closed, when another file is shown, and, for a page view, when another page is shown. It writes nothing to the store. Esc and Close give the focus back to `opener` (or to the button with the same label if the list was redrawn). A single route shows the title and ruler button, one line of totals, the strip (`ui/route-strip.js`: SVG placed in percentages, labels chosen for the width) and a table of at most 15 rows before it scrolls, with `fittingIcon` (`ui/icons.js`, inlet always at the left). A page or file lists one disclosure per route (name, length, counts) over the same table without marking, at a fixed height; open ones stay open through a redraw.
- Keys: the tool manager already ignores keys whose target is inside an open `dialog`, so nothing typed in the dialog reaches the tools; with the focus on the drawing, Ctrl+Z, Delete and the rest work and the dialog follows.
- Buttons: the `steps` icon (`ui/icons.js`) on each route row after the pencil (`Breakdown of <name>`), on the selected route's head (`rd-steps`) and at the start of the counts row of "This file" and "This page" (`tt-steps`; the end of that row is under Export). Row buttons are 22 px with tight gaps so a name keeps 14 or more characters at 1280x720. `main.js` passes the dialog to the routes panel, route details and totals panel. No new key.
- Mark and centre: no renderer change. While open, an overlay layer `breakdown` (z 24) draws the hovered or focused row of a single route (its run as a polyline, the fitting at its end as a ring) from `itemSpans` and `routeSlice` in `core/breakdown.js`, only when that route's page is on show. A click on a row pans the view to it with `viewport.panBy` (zoom unchanged; no selection, no undo step).
- Core additions: `ownScaleN` on a route breakdown ("own scale 1:50" in the page and file lists); `autoJunctions(page, route)` in `junctions.js`, used for the "starts on" notes so a tee placed by hand at a junction keeps them. The side of a tee (branch) off any corner is given only at the start of a closed loop (last segment into the first); at a three-way meeting the route has no turn of its own, so no side.

## Changed in round 5 (screen)

Where this differs from the sections above, this holds.

- There is no status bar. Sheet size, zoom and the status-bar scale readout are gone; `pageSizeLabel` with them. A page with no scale says so in the Scale section.
- The live line `#live` is one pill at the top right of `#stage` (`pointer-events: none` except the `#status-waiting` link; at most 55% of the stage, so it stays right of the docked breakdown; hidden by CSS while empty). It holds `#status-hint`, `#status-busy`, `#status-opening` (role=status), `#status-waiting` and `#status-snap`. `createStatus({ element, store })` gives `hint(text)` and `text`; the hint is hidden with no file open. A hint is only the next step when it is not obvious, or a problem: the select tool shows none, and keys and modifiers are listed in Help. `#status-snap` speaks only while lines are read, when there are none and when reading failed.
- The Measurements section starts collapsed (`createPanelSections(panel, { collapsed })`), shows the page's count beside its name, and nothing opens it but the person.
- File tabs: `ui/tabs.js` writes the longest labels the row has room for (full names, else `tabLabels(names, n, { keepStart: true })` with n from 90 down to 26, else `tabLabels(names, 26)` and the strip scrolls), again on every change of the files or dots and on a `ResizeObserver` of the row. The list button is a chevron icon, "All open files".
- The page control has no page list.

## Added in round 7: DN field

`core/run-size.js`: `runSize(route, span)` and `setRunSize(route, span, dn|null)` read and set the size the user typed for a run (`span` is `runSpan` of a row of `runRows`). It is stored as a marker `{ id, kind: 'size', pointId, t, dn }` in the middle of the run (dn a whole number 10 to 2400), which is not an active marker (`core/valves.js`): never drawn, clicked or counted. `ui/breakdown-dialog.js` has one text field per run and does not redraw while a field stores its value; the pipe list has a DN column. A save file with sizes is version 2; one without is still written as version 1. Nothing is read from the drawing.

Since round 8: `core/dn-sizes.js` has the standard sizes, `nearestDn` (rounding), `completeDn` (what typed digits become) and `fillBlanks`. `ui/size-fields.js` makes the fields of one table and their keys, arrows and fill button, and stores through one callback, so the dialog alone knows the store. A field that gets the focus by keyboard or by a click on its row zooms to its run (`viewport.fitRect(rect, { left })` leaves out the part the dialog covers); a click in the field itself does not move the drawing. While a DN field has the focus, `#stage` has the class `is-reading-sizes`, which hides the length tags of the routes. Fields store on blur themselves rather than on `change`, which browsers can skip for a value completed by script.

## The published site

`tools/build-site.sh` builds both versions. For a version that has `tools/preload.mjs`, it then adds `<link rel="modulepreload">` to the two pages for every module they import statically (not workers, not `import()`), so modules are fetched side by side. The source pages have no such links.

## Isometric gen (rounds 9 and 10)

A second page, `isometric.html`, with its modules in `js/iso/`. Its file format, drawing rules and modules are in [ISOMETRIC.md](ISOMETRIC.md). The page's modules are in `js/iso/ui/`; it reuses the toasts, dialogs, menus, icons and help dialog of `js/ui/`. Its sheet file (`js/iso/save-file.js`) has the shape of PDF Measure's, and its pickers are those of `js/ui/save-io.js`, which takes the file description as a parameter. `js/ui/isometric-button.js` is the button in PDF Measure's top bar, and `js/ui/isometric-picker.js` the dialog that asks which routes it sends.

## Recovery copy (round 13)

- `js/ui/recovery.js` for both pages, its pure rules in `js/ui/recovery-rules.js` (database name, schedule, which copies go). IndexedDB `pdf-measure recovery <folder of the page>`, one record per open page: `{ id, kind: 'measure'|'sheet', at, text, label, routes }`. A page holds a Web Lock named after its record for as long as it lives; only records whose lock is free are offered or deleted, and they are claimed while they are asked about. Without Web Locks or IndexedDB the page says once that it can't keep a copy. A write is also started at `beforeunload` (at `pagehide` it is too late), waits while a mouse button is down, and is tried again every 10 s after a failure; a connection the browser closed is opened again. Looking for copies is given up after 3 s. A restore that leaves some of the work out keeps the old copy.
- PDF Measure: `saveLoad.recoveryCopy()` is `serialise(project, { waiting, summary: false })`, the data block alone (the words for people cost about 20 times as much to work out); `saveLoad.restore` goes through `loadParsed`. The store emits `change` after anything a save file would hold has changed, and `createSaveLoad` calls `onChange` for held measurements and what counts as saved.
- Isometric gen: the copy is `writeSheet(state)`, restored with `files.restore(state)`.
- `tests/e2e/helpers.mjs` deletes the copies as each page loads, unless `recovery: true`, so that tests that reload don't meet the dialog.

## Auto-trace (round 14)

One click makes routes of a pipe and all its branches. It follows the lines of the drawing; where there are none within 60 pt of the click, as on a scan, it reads the picture of the page.

```
js/pdf/lines.js          extractStyled(page): the segments with colour, line weight, dash pattern and shape number (`StyledLines`)
js/auto/index.js         createAutoTrace({ openLines, drawTile }): prepare(page), trace(page, at, opts), release(); owns the worker
js/auto/worker.js        holds the lines of one page; chooses between lines and picture
js/auto/ink.js           what was clicked (`looksAt`), all lines of that kind on the page, pieces on one straight line put together (pure, like all below)
js/auto/pipes.js         lines -> pieces of pipe: dashes, two walls with or without centreline or filling, single lines
js/auto/walls.js         which two lines are the walls of one pipe, from what else is drawn there
js/auto/bodies.js        pipes drawn as filled shapes: the shapes, what covers a point, outline colours, drawn centrelines
js/auto/gaps.js          how sure a joint between such pipes is, from what lies in the gap
js/auto/grid.js          finds pieces near a point
js/auto/places.js        boxes and circles: chambers, pumps, risers
js/auto/joints.js        leaves out symbols, lists how pieces could meet (straight, elbow, tee, crossing), joins them, finds the chambers
js/auto/judges.js        how sure a joint is: by touch on lines, by reach on a picture; valves of another colour
js/auto/network.js       joined pieces -> points and edges -> the clicked part -> routes, the longest first
js/auto/trace-lines.js   from click to routes on lines
js/auto/picture.js       pixels -> lines of one colour (mask, thinning, fitted segments with thickness)
js/auto/trace-picture.js tiles around the click, then only those the route leads into; the rest as on lines
js/core/auto-routes.js   lines -> routes of the page; leaves out those that routes cover already
js/tools/auto-trace.js   the tool `auto`: the click, the commit (one undo step), the messages
js/ui/auto-bar.js        Safe / Aggressive, progress with Cancel, and the unclear spots
tests/fixtures/pipework.mjs   invented pipework as styled lines and as pixels, for the unit tests
tests/fixtures/networks.mjs   invented networks with known centrelines, as one line or with walls in many looks
tools/compare/           compares auto-trace with routes made by hand, outside the repository (WORKFLOW.md, "Reference drawings")
```

- **Read on demand.** Nothing is read or kept until the auto-trace button is pressed. The lines come from a second copy of the page, like those for snapping, but unmerged and with their looks; about 28 bytes a segment, in the worker.
  Another page, closing it, or cancelling ends the worker.
- **Kind.** A colour (more than 24 of 255 between its channels) is a service: all lines within 40 of it count, of any weight. Greys and black must be within 14 and have nearly the same weight. White is nothing.
  Where several kinds lie at the click, the pipe the click is in wins; hatching loses to a pipe with walls; among greys the heavier line wins.
- **Dashed and solid** are different kinds of pipe: a joint between them is a doubt in colour and refused in grey. A gap under 0.12 of a dash is a break in a solid line.
- **Pipes with a body.** Exports of 3D models fill a pipe with a pale colour and draw darker lines round it. When the click is in or at such a shape, it works on the shapes instead of the lines
  (`traceBodies`): a bundle whose pipes lie closer than they are wide can't be paired from its lines. The kind is the colour of the body and of its outline; two services may share a body colour. An outline that is dashed or
  missing is the same pipe, out of sight. The shapes are cut where something lies over them, so what lies in a gap decides: shapes in the pipe's colour are a fitting, others a pipe or wall on top that it goes on under, paper is
  an end, unless a valve is drawn there with lines. Lines along the middle of the pipes are taken as drawn centrelines: a short piece without one is part of a fitting, and centrelines that meet join their pipes.
  Where one long shape runs through the meeting point, that pipe passes over: a bend is refused there and a branch is a doubt, unless a round valve sits on the spot.
- **One line or two walls** (`walls.js`). A pair of parallel lines of one weight, up to 45 pt apart, gets a proof from what else is drawn. For: a centreline (lighter, dashed, or a third line where the outer two are proved or very close),
  a line closing both ends or from wall to wall, the mouth of a branch (both walls turn off, or one is open while the other goes on), a bend that both make, hatching, ends that line up. Against: a branch that crosses one line to end on
  the other, single branches that end on it, an end where one line goes on alone for no reason. Pairs of a width that proved itself elsewhere on the page count more. Without any proof a pair is a pipe only if it is at most 16 pt apart and
  thin (0.55 pt or a tenth of the width). Lines under 2.6 pt apart are never taken for two pipes. A click clearly between two lines says that they are walls, and with a page scale a pipe is 8 to 1000 mm wide.
  Pieces that share a wall become one pipe. Closed ends, joints, hatching and a casing are not pipes of their own.
- **What was clicked** is looked for within reach of the click, then among pairs of walls that the click lies in: the middle of a wide pipe may hold nothing, or a thin line of the building.
- **Joints.** Crossing never joins. Pieces are joined where they touch, where one figure in their own ink touches both, or straight on over a symbol in any ink that fills the gap and lies on both sides of the axis; not when a circle or box
  covers the gap, which may be a pump. A gap in a pipe where another runs over it is passed. At a tee the main goes on and the branch joins it. `judge` says yes, doubt or no; Safe takes yes, Aggressive then also the doubts, for ends that
  are still free, so it only adds.
- **Chambers.** A box or circle is an end where pipes end in or at it and point at its middle, where the end of a pipe is drawn across one that runs through, or where three or more boxes stand in each other. A pipe that only passes a
  column goes on. A scan has no boxes, so it doesn't stop at chambers there.
  Among pipes with a body only an end with nothing straight ahead counts, and figures in the pipe's own colour are valves.
- **Picture.** A bend or branch across paper is a doubt there, except between dashes and hollow pipes. At 4 pixels a point the pipes of a tight bundle run together, so it can't tell them apart.
- **Elbows** are placed where the centrelines meet, so a swept bend is one corner; corners that leave the line by less than 0.45 pt are dropped.
- Unclear spots are kept in the session only and never saved.
