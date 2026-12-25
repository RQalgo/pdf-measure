# PDF Measure: user guide

Trace pipe routes on a PDF plan and read their lengths, elbows and tees. It runs in your browser. Press **?** in the app for the list of mouse actions and keys.

## Opening files and pages

Click **Open PDFs** in the top bar or drop files on the window. Each file gets a tab; click a tab to change file. Long names are shortened only when the tab row is full, and the arrow button at its right lists all open files (Alt+Left and Alt+Right, or [ and ], step through them). A file with more than one page shows a page box in the top bar: type a number, use the arrows, or press PageUp and PageDown. Wheel zooms (or use the zoom buttons), middle-button drag pans, `0` fits the page.

## The scale

Everything depends on it. A page has **one scale**, set in the **Scale** section of the side panel. Two ways:

- **Measure a dimension** (best): click both ends of a dimension printed on the drawing, then type its real length, such as `5600` (mm) or `5.6 m`.
- **Type a ratio**, such as 1:100. This is only right if the PDF is still the size it was drawn at. Plots are often shrunk to fit the paper.

**Check it.** Once a scale is set the Scale section folds to one line: click its heading to open it. Then choose **Check** and measure a second printed dimension. The app says if the two disagree. Check a vertical one too: a copy can be stretched one way.

**Other pages and files.** On a page with no scale, the panel offers the scales used elsewhere in this file, grouped, and the scales of other files under "From other files". One click uses it. If that sheet is a different size, the button asks again ("Confirm"), so look at it first. Each page still needs its click.

**Changing it.** In the open Scale section, choose **Edit** to type another ratio, or **Measure again**. Every route and quick measure on the page that uses it is recalculated, and a message says how many. Undo is in the message.

**Parts at different scales.** A sheet may hold a plan at 1:100 and a detail at 1:20. Give a route in the detail its own scale with **Scale for this route**, the ruler icon at the top right of the route's breakdown (the list button on its row, or beside the selected route): type a ratio, or measure a dimension in that detail. "Use page scale" takes it back.

## Tracing

Press **T**, click along the pipe, and right-click to finish (or double-click, or press Enter). The length shows as you go. Backspace removes the last corner, Esc cancels. To change a route, press **V** and click it. Drag a corner, drag a **+** between corners to add one, Alt+click a corner to remove it, Delete removes the route. Routes joined at a corner or end move together when you drag it, and a branch joined partway along a pipe follows when that pipe moves; hold **Ctrl** (or **Cmd**) while dragging to move only the selected route, for example to take a branch off (on a Mac, Ctrl+click opens the corner menu, so use Cmd or press Ctrl after the drag has started). Ctrl+Z and Ctrl+Y undo and redo.

**Snapping.** The pointer snaps first to the ends, corners and any point along routes you have already drawn, then to the drawing's own lines. Tracing a branch from the middle of another route therefore lands exactly on it. The magnet button, or **N**, switches snapping off and on. Holding **Alt** while you click ignores it for that click. **Shift** locks the direction to 45-degree steps; this also works on scans.

Printed pipe lengths may run between chamber centres or only to the chamber edge. Click the same points the drawing measures, or your total will differ.

## Auto-trace (being tried out)

One click on a pipe traces the whole run it belongs to, with every branch. Press the button right of **Trace** and click the pipe. It is on for that one click.

A pipe may be drawn as one line, or as two lines that show its width. Auto-trace works out which from the drawing: closed ends, a centreline, the way branches open into the pipe. A pipe of two lines gets one route, along its middle, wherever you click it: on either line, in between, or on the centreline. Set the page's scale first if you can: it then also knows how wide a pipe can be.

The longest run through the pipe you clicked becomes one route and each branch a route of its own that ends on it, so the tees count by themselves. **Undo** takes all of them back at once. A pipe that has a route already is not traced again. The first click on a page takes longest (up to about 15 seconds on a very dense sheet).

- **Colour** decides first: only lines in the clicked colour are followed, and only dashed ones when you click a dashed pipe. In black and grey drawings the line weight has to fit too.
- **Filled pipes**, as 3D programs draw them, are followed by their filling, also in a bundle of pipes side by side and where another pipe or a wall lies over them. The colour of the lines round the pipe counts too, so two services with the same filling stay apart.
- **Crossing pipes** are never joined because they cross. A pipe that is broken where another passes over it goes on behind it.
- **Valves** and other symbols in the line of a pipe are passed, whatever their colour. A circle or box may be a pump or tank, so the pipe ends there.
- It **ends** at a free end, such as a fixture or riser, and at an inspection chamber or manhole, even when other pipes leave from there. Click those separately.
- **Safe or Aggressive**, in the bar at the top left of the drawing: Safe stops where it isn't sure and puts a ring there; the arrows in the bar take you from ring to ring and **Clear** removes them. Aggressive takes its best guess instead.
- **Scans** have no lines to follow. There it reads the picture of the page, which is less exact and can't tell pipes apart that lie close together.

Check the result against the drawing before you use the lengths. You can change the routes like any others.

## Elbows and tees

**Elbows** are counted from the bends in the route. A turn under 15 degrees counts as straight. Nothing is marked on the drawing. To correct one, right-click the corner and choose 90, 45 or not an elbow.

**Tees** come in two kinds: *tee (straight)*, where the pipe runs straight through, and *tee (branch)*, where it turns. They are counted for you where a route starts or ends on another route: the route that is passed through gets the tee, and the branch gets nothing. At a corner, the tee replaces the elbow. Three route ends meeting at one point count one tee. Two ends meeting end to end count none; merge them if you want a joint.

If a route stops a little short of another, a message says "stops just short of Route 1, so no tee is counted" with a **Join** button, which moves the end onto it.

To place a tee yourself, choose the **tee tool** in the top bar, click the pipe where the tee goes, then click on the side the third opening points: on a straight pipe the side of the pipe (the dashed stub and the tee follow the pointer before you click), on a corner one of the two ways it can go (continuing the way the pipe arrives, or back along the way it leaves). **Esc** cancels the first click. The breakdown says which: "tee (straight), branch left", or "tee (branch) right, inlet at straight" / "inlet at branch". Tees counted automatically work out their direction from the route that ends on them. Where routes overlap, the **selected route** gets it. Click a tee to remove it. A click close to a tee means that tee, so zoom in to place another one beside it. If a route is selected and you click on it, only its own tees count, so a tee on a neighbouring route never takes the click. Automatic tees cannot be removed by hand: move the branch away.

## Split and merge

Select a route and press **Split**, then click where to cut. To join, select one route, press **Merge...** and click the other, on the drawing or on its name in the Routes list (pointing at a name shows the join first). They need the same scale. If the ends do not touch, the pointer label shows the length of the straight piece the join would add. Both can be undone.

## Quick measure

Press **M** and click two points to read a distance. Quick measures are listed under Measurements (collapsed until you open it; its heading shows how many) and are never in the totals. They always use the **page scale**, so measuring inside a detail at another scale reads wrong. Trace a route there instead.

## Routes, totals and Excel

The **Routes** list holds every route of the file, grouped by page; the page you are on comes first. Click a route to select it (it opens its page if needed), double-click to zoom to it. Rename (the pencil, or F2), colour, breakdown and delete are on each row. To delete several routes, keep clicking the trash button: the next route moves under it. One **Undo** in the message brings them all back.

The bottom of the panel shows the selected route, and the totals: **This page** and, below it, **This file** when routes are on more than one page (otherwise only **This file**). Each shows the length in big type, then the number of routes, elbows and tees; **Export** is on the file block. Routes without a scale are named and left out of the length.

The **list button** (three lines with dots) shows a route's breakdown. It is on each row, beside the selected route, and beside the counts of **This page** and **This file**. For one route it shows the total and the fittings on one line (`19.64 m total / 7 × 90° / 12 tees (str) / 2 tees (br)`), a small strip of the route drawn straight and to scale with its elbows and tees, and a table of the runs, each with the fitting at its end. The fitting pictures always have the inlet at the left, whatever way the pipe lies on the drawing. Left and right are as seen on the drawing, in the direction of travel. Hover a row to mark that run and fitting, and click it to zoom to it. For a page or a file it lists every route with its length and counts; click a route's name to open its table. The ruler icon at the top right changes the route's scale; it is blue when the route has its own scale or none. The dialog sits at the bottom left of the drawing and does not block it. It closes with Esc or Close, when you open, close or switch files, and when its route is deleted.

**Pipe size.** Each run has an optional **DN** field. Click a run to zoom to it with its field ready, type the size printed there, and press Enter: the drawing goes to the next run. The first digits are completed (6 becomes 65), and an odd number is rounded to the nearest standard size (15, 20, 25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 225, 250, 300, 350, 375, 400, 450, 500, 600 and up to 1200). `=` repeats the size of the run above, and the up and down arrow keys move between runs. An empty field beside a filled one has small arrows that take the size from above or below, and **Fill empty DN** gives every empty run the size above it. Empty a field to clear it. When a run is cut in two by a new corner or branch, the size stays on one half and the other is empty.

**Export** downloads an Excel file named after the PDF ("… - pipe lengths.xlsx"). Its sheet **Pipe list** is one list with a row for each pipe between two fittings, in flow order: **Floor** (the page), **Route**, **Direction** (N, E, S, W and between; N is the top of the sheet), **Length (m)**, **DN** (the size you typed, if any), **End** (the tee or elbow at the end of the pipe), **Branch** (where the tee's third opening points) and **From** (the number of the row whose tee this pipe leaves, or Start). A route that ends on another is listed from that end, so branches lead away. A row of length 0.00 is a fitting with no pipe before it. A route without a scale has blank lengths, and the message after Export names it, as it names a route with an end that the list can't join. A second sheet, **Summary**, totals the distance and fittings by page and DN and by route. It is made when you download: if you change the list, load it in Isometric gen and download again.

## Isometric gen

The **Isometric gen** button, left of Help, opens a second page in its own tab and sends it the routes of the open files. With more than one route it first asks which to send: the selected route is ticked, and a box for each page or file ticks all of it. It makes one isometric sheet of the whole system with a table by floor and size. It can also be filled from Excel or CSV files (**Load list** at the top, or drop them on the page) or from rows pasted from Excel (**Paste rows**), in the same columns as **Export** writes. From a workbook the sheet named **Pipe list** is read (else the first that looks like a list, never **Summary**), and whatever stands to the right of the list is ignored. When the sheet has routes already you choose to replace them or add to them. A new sheet starts with one empty floor, which gives way when a list names floors of its own.

Routes from several pages or files that all are a "Route 1" keep their number, with the page or a letter for the file after it: "Route 1 (p2)", "Route 1 (A)", "Route 1 (A, p2)", and "Route 1 (2)" when the same list is added twice. A file keeps one letter on the whole sheet, and the grey line under a route says which file it is. A name you typed is never changed.

- **Floors** (left). Drag each route onto its floor. Type over a floor's name to rename it. Each floor and route has an eye (hide it from the drawing and the table) and a trash button. Routes without a floor wait in **Unassigned routes** at the bottom. When the sheet has routes of more than one page or file, each shows where it is from.
- **Levels.** Type a floor's level in the **FFL** field, in metres. The floors with levels then stand in the order of their levels (one without stays on the floor below it). Riser lengths fill in by themselves, shown grey; type over one to set your own. A riser length you typed is also used for other risers between the same floors.
- **Joining.** Drag the round end of a route onto another end, or onto a pipe, and let go. Between two floors a riser is added. To take ends apart, drag a joined end away (click the route to get its handle), or press the unjoin button on the right.
- **Moving.** Drag the coloured block under a route. Moving it up or down moves its floor, and the risers stretch. The broom button goes back to the automatic drawing.
- **Moving one point.** Double click a corner, tee or end of any route. It now follows the pointer on the grid, on its own level: the pipes joined to it are drawn longer or shorter, without new bends, and nothing else moves. Click to put it down, or press **Escape** or right click to put it back. Lengths in metres don't change.
- **Editing** (right). Click a route: reverse it (left of its name), duplicate it (right of its name), turn, mirror, split (then click where), set what is at its start and end, and type the length and DN of each pipe. The **−** and **+** at the right of a pipe's row draw it shorter or longer, one grid square at a time; its metres stay. The DN fields work as in PDF Measure's breakdown (completion, rounding, **=** for the size above, arrow keys, **Fill empty DN**). Clicking a pipe's row or getting into one of its fields keeps that pipe marked on the sheet. The trash button beside the name removes the route; the one on a marked pipe's row removes that pipe.
- **Pulling pipes** (on the sheet). Click a route, then click one of its pipes, corners, tees or ends. Drag one of the round arrows out to add a pipe, type its length and press **Enter**; hold **Shift** for 45° pipes. From a free end the route goes on; from anywhere else a branch starts there. Drag the selected corner or pipe to slide it (the metres stay). A corner, tee or end has a small choice beside it: its bend, its tee, or a pump, tank or fitting. **Delete** removes the selected pipe. The **+** beside **Unassigned routes** draws a new route.
- **Pumps and tanks** (right). Where an end of a route is a pump, set **Pumps** from 1 to 6 and, from two on, whether the route joins their manifold at the left, the centre or the right, looking along the flow. The set counts as one fitting in the table: a branch tee at the centre, a 90° bend at an end. Where an end is a tank, choose a box or a round one, its length, width and height, and whether the pipe joins at the top, middle or bottom. Sizes are in grid squares and change only the drawing. The Excel file keeps neither.
- **Several routes.** Shift+click or Ctrl+click (Cmd on a Mac) routes on the sheet or on the left to select several. **Delete** removes them all. **Merge** makes one route of routes on one floor that follow each other end to start; where it can't, pointing at the button says why.
- **Sheet** (bottom left): title, footer, project, date and who drew it (these three show in cells of the title block when filled), one or four columns of fittings, and the Floor, DN, Risers and Arrows switches. Arrows puts an arrow of flow on each pipe.
- **Table path.** The button under the switches asks for a start and an end point on the sheet. The table then lists only the pipes between them, numbered in that order. The x goes back to the whole sheet.
- **Labels.** Drag a length or a point name to where you want it. The broom button puts them back too. Where two pipes cross without meeting, the one behind is drawn with a small gap.
- **Save** (Ctrl+S) keeps the sheet in a text file. Chrome and Edge ask where the first time and then overwrite that file. **Load**, or dropping the file on the page, brings it back. A dot on Save means unsaved work.
- **Download** gives PDF, PNG or Excel. The Excel file has the pipe list and a **Summary**: the table as it is on the sheet, then totals of the whole list by floor and DN. Undo is Ctrl+Z.

## Saving and loading

**Recovery copy.** While there is unsaved work, both pages keep a copy of it in this browser, on this computer: the measurements or the sheet, never a PDF or a password. It is written a moment after each change and deleted once you save (or undo back to what was saved). If the page is closed before that, by you or by a crash, the next time you open it **Unsaved work found** offers each copy with **Restore**, **Delete** (click twice) and **Not now**. Restored work is unsaved and has no file, so Save asks where; in PDF Measure, open the same PDFs and the routes attach. A route you were still tracing is not in the copy. Copies are kept for 30 days, at most 10 for each page. A private window or a full disk may not allow a copy; the page then says so. The copy does not replace Save.

**Save** (Ctrl+S) writes one text file for all open PDFs: scales, routes, fittings and quick measures, but no drawing. Chrome and Edge ask where the first time and then overwrite that file. **Load** reads it back, before or after you open the same PDFs. PDFs are matched by content, so a renamed file still matches, and the app warns if one looks different. A dot on Save means unsaved work.

## Good to know

- PDF Measure's lengths are plan lengths only. Risers and drops are not added; in Isometric gen they come from the floor levels, or you type them.
- A route is one line on one sheet and cannot carry on to another.
- Scanned drawings have no lines to snap to. Trace by hand, with Shift.
- Very dense drawings can take some seconds to read for snapping and use 2 to 3 GB of memory. Open only a few at a time.
- Tested in Chromium, the engine inside Chrome and Edge. Edge itself and Firefox have not been tested.
- Valves are switched off for now. Valves in old save files are kept, but not shown or counted.
- Nothing is uploaded. Files stay on your computer.
