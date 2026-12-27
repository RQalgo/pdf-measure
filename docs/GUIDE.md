# PDF Measure: user guide

Trace pipe routes on a PDF plan and read their lengths, elbows and tees. It runs in your browser, and nothing is uploaded. Press **?** in the app for the mouse actions and keys.

## Opening files and pages

Click **Open PDFs** or drop files on the window. Each file gets a tab; the arrow button at the right of the tabs lists all open files. A file with more than one page shows a page box in the top bar: type a number, use the arrows, or press PageUp and PageDown. The wheel zooms, dragging with the middle button (or Space and drag) pans, `0` fits the page.

## The scale

Everything depends on it. A page has **one scale**, set in the **Scale** section of the side panel:

- **Measure a dimension** (best): click both ends of a dimension printed on the drawing, then type its real length, such as `5600` (mm) or `5.6 m`.
- **Type a ratio**, such as 1:100. Only right if the PDF is still the size it was drawn at. Plots are often shrunk to fit the paper.

**Check it.** Open the Scale section (it folds to one line once a scale is set), choose **Check** and measure a second printed dimension. The app says if the two disagree. Check a vertical one too: a copy can be stretched one way.

**Other pages and files.** On a page with no scale, the panel offers the scales used elsewhere, one click each. If that sheet is a different size, the button asks you to confirm.

**Changing it.** Choose **Edit** or **Measure again**. Every route and quick measure that uses the scale is recalculated, and a message says how many, with Undo.

**Parts at different scales.** A sheet may hold a plan at 1:100 and a detail at 1:20. Give a route in the detail its own scale: open its breakdown (the list button on its row) and press the ruler icon. Type a ratio or measure a dimension in that detail. "Use page scale" takes it back.

## Tracing

Press **T**, click along the pipe, and right-click to finish (or double-click, or press Enter). Backspace removes the last corner, Esc cancels.

To change a route, press **V** and click it:

- Drag a corner to move it, drag a **+** between corners to add one, Alt+click a corner to remove it. Delete removes the route.
- Double-click an end to carry on tracing from there.
- Routes joined at a corner or end move together, and a branch joined partway along a pipe follows it. Hold **Ctrl** (or **Cmd**) while dragging to move only the selected route, for example to take a branch off. On a Mac, Ctrl+click opens the corner menu, so use Cmd or press Ctrl after the drag has started.

Ctrl+Z and Ctrl+Y undo and redo.

**Snapping.** The pointer snaps to routes you have already drawn and to the drawing's own lines, so a branch traced from the middle of another route lands exactly on it. The magnet button, or **N**, switches it off and on. Hold **Alt** to ignore it for one click. **Shift** locks the direction to 45-degree steps, also on scans.

Printed pipe lengths may run between chamber centres or only to the chamber edge. Click the same points the drawing measures, or your total will differ.

## Auto-trace (being tried out)

One click on a pipe traces the whole run it belongs to, with every branch. Press the button right of **Trace** and click the pipe. It is on for that one click. Set the page's scale first if you can: it then knows how wide a pipe can be.

The longest run through the pipe becomes one route and each branch a route that ends on it, so the tees count by themselves. **Undo** takes all of them back at once. A pipe that has a route already is not traced again. The first click on a page takes longest, up to about 15 seconds on a very dense sheet.

- **One line or two.** A pipe drawn as two lines gets one route along its middle, wherever you click it.
- **Colour** decides first: only lines in the clicked colour are followed, and only dashed ones when you click a dashed pipe. In black and grey drawings the line weight has to fit too.
- **Filled pipes**, as 3D programs draw them, are followed by their filling, also in a bundle and where another pipe or a wall lies over them.
- **Crossing pipes** are never joined because they cross. A pipe that is broken where another passes over it goes on behind it.
- **Valves** and other symbols in the line of a pipe are passed. A circle or box may be a pump or tank, so the pipe ends there.
- It **ends** at a free end, such as a fixture or riser, and at an inspection chamber or manhole, even when other pipes leave from there. Click those separately.
- **Safe or Aggressive**, in the bar at the top left of the drawing: Safe stops where it isn't sure and puts a ring there; the arrows in the bar take you from ring to ring and **Clear** removes them. Aggressive takes its best guess.
- **Scans** have no lines to follow. There it reads the picture, which is less exact and can't tell pipes apart that lie close together.

Check the result against the drawing before you use the lengths. You can change the routes like any others.

## Elbows and tees

**Elbows** are counted from the bends in the route. A turn under 15 degrees counts as straight. Nothing is marked on the drawing. To correct one, right-click the corner and choose 90, 45 or not an elbow.

**Tees** come in two kinds: *tee (straight)*, where the pipe runs straight through, and *tee (branch)*, where it turns. They are counted for you where a route starts or ends on another route: the route that is passed through gets the tee, the branch gets nothing. At a corner, the tee replaces the elbow. Three route ends meeting at one point count one tee. Two ends meeting count none; merge them if you want a joint.

If a route stops a little short of another, a message says so with a **Join** button, which moves the end onto it.

**To place a tee yourself**, choose the **tee tool** in the top bar, click the pipe where the tee goes, then click on the side the third opening points: on a straight pipe one of its sides, on a corner one of the two ways it can go (on the way the pipe arrives, or back along the way it leaves). **Esc** cancels the first click. The breakdown then says "tee (straight), branch left", or "tee (branch) right, inlet at straight" / "inlet at branch".

- Where routes overlap, the **selected route** gets the tee.
- Click a tee to remove it. A click close to a tee means that tee, so zoom in to place another one beside it.
- Automatic tees can't be removed by hand: move the branch away.

## Split and merge

Select a route and press **Split**, then click where to cut. To join, select one route, press **Merge...** and click the other, on the drawing or on its name in the Routes list. They need the same scale. If the ends don't touch, a label shows the length of the straight piece the join would add. Both can be undone.

## Quick measure

Press **M** and click two points to read a distance. Quick measures are listed under Measurements and are never in the totals. They always use the **page scale**, so measuring inside a detail at another scale reads wrong. Trace a route there instead.

## Routes, totals and Excel

The **Routes** list holds every route of the file, grouped by page, the page you are on first. Click a route to select it, double-click to zoom to it. Rename (the pencil, or F2), colour, breakdown and delete are on each row. To delete several routes, keep clicking the trash button: the next route moves under it. One **Undo** in the message brings them all back.

The bottom of the panel shows the selected route, and the totals of **This page** and **This file** with their elbows and tees. Routes without a scale are named and left out of the length.

**Breakdown.** The list button (three lines with dots), on each row and beside the totals, shows a route as a small strip drawn to scale and a table of its straight runs, each with the fitting at its end. Left and right are as seen on the drawing, in the direction of travel. The fitting pictures always have the inlet at the left. Point at a row to mark that run on the drawing, click it to zoom there. For a page or a file it lists every route; click a name to open its table. The ruler icon is blue when the route has its own scale or none. Esc or Close closes it.

**Pipe size.** Each run has an optional **DN** field. Click a run to zoom to it, type the size printed there, and press Enter to go to the next run. The first digits are completed (6 becomes 65), and an odd number is rounded to the nearest standard size. `=` repeats the size of the run above, and the up and down arrow keys move between runs. An empty field beside a filled one has small arrows that take the size from above or below, and **Fill empty DN** gives every empty run the size above it. When a run is cut in two by a new corner or branch, the size stays on one half and the other is empty.

**Export** downloads an Excel file named after the PDF. Its sheet **Pipe list** has a row for each pipe between two fittings, in flow order:

| Column | What it holds |
|---|---|
| Floor, Route | the page, and the route's name |
| Direction | N, E, S, W and between; N is the top of the sheet |
| Length (m), DN | blank length: the route has no scale |
| End, Branch | the tee or elbow at the end of the pipe, and where the tee's third opening points |
| From | the number of the row whose tee this pipe leaves, or Start |

A route that ends on another is listed from that end, so branches lead away. A row of length 0.00 is a fitting with no pipe before it. The message after Export names routes without a scale and ends that the list can't join. The second sheet, **Summary**, totals the distance and fittings by page and DN and by route. It is made when you download: if you change the list, load it in Isometric gen and download again.

## Isometric gen

The **Isometric gen** button, left of Help, opens a second page in its own tab and sends it the routes of the open files (with more than one route it first asks which). It makes one isometric sheet of the whole system with a table by floor and size.

It can also be filled from Excel or CSV files (**Load list**, or drop them on the page) or from rows pasted from Excel (**Paste rows**), in the same columns as **Export** writes. From a workbook the sheet named **Pipe list** is read, and whatever stands to the right of the list is ignored. When the sheet has routes already you choose to replace them or add to them.

Routes from several pages or files that are all a "Route 1" keep their number, with the page or a letter for the file after it: "Route 1 (p2)", "Route 1 (A)". The grey line under a route says which file it is. A name you typed is never changed.

**Floors (left)**

- Drag each route onto its floor. Type over a floor's name to rename it. Each floor and route has an eye (hide it from the drawing and the table) and a trash button. Routes without a floor wait in **Unassigned routes**.
- **Levels.** Type a floor's level in the **FFL** field, in metres. Floors then stand in the order of their levels, and riser lengths fill in by themselves, shown grey. Type over one to set your own; it is also used for other risers between the same floors.

**On the sheet**

- **Joining.** Drag the round end of a route onto another end, or onto a pipe, and let go. Between two floors a riser is added. To take ends apart, drag a joined end away, or press the unjoin button on the right.
- **Moving.** Drag the coloured block under a route. Up or down moves its floor, and the risers stretch. The broom button goes back to the automatic drawing.
- **Moving one point.** Double-click a corner, tee or end. It follows the pointer on its own level, and the pipes joined to it are drawn longer or shorter. Click to put it down; Escape or right-click puts it back. Lengths in metres don't change.
- **Pulling pipes.** Click a route, then one of its pipes, corners, tees or ends. Drag one of the round arrows out to add a pipe, type its length and press **Enter**; hold **Shift** for 45° pipes. From a free end the route goes on, from anywhere else a branch starts. Drag the selected corner or pipe to slide it. **Delete** removes the selected pipe. The **+** beside **Unassigned routes** draws a new route.
- **Fittings.** A selected corner, tee or end has a small choice beside it: its bend, its tee, or a pump, tank or fitting.
- **Labels.** Drag a length or a point name to where you want it.
- **Several routes.** Shift+click or Ctrl+click (Cmd on a Mac) to select several. **Delete** removes them all. **Merge** makes one route of routes on one floor that follow each other end to start; where it can't, pointing at the button says why.

**Editing (right)**

- Click a route: reverse, duplicate, turn, mirror, split, set what is at its start and end, and type the length and DN of each pipe. The DN fields work as in PDF Measure. **−** and **+** draw a pipe shorter or longer; its metres stay.
- **Pumps and tanks.** Where an end is a pump, set 1 to 6 **Pumps** and where the route joins their manifold, looking along the flow. The set counts as one fitting: a branch tee at the centre, a 90° bend at an end. Where an end is a tank, choose its shape, size and where the pipe joins. Sizes change only the drawing. The Excel file keeps neither.

**The sheet (bottom left)**

- Title, footer, project, date and who drew it; one or four columns of fittings; and the Floor, DN, Risers and Arrows switches.
- **Table path.** Pick a start and an end point on the sheet, and the table lists only the pipes between them. The x goes back to the whole sheet.

**Save** (Ctrl+S) keeps the sheet in a text file; **Load**, or dropping the file on the page, brings it back. **Download** gives PDF, PNG or Excel. The Excel file has the pipe list and a **Summary**: the table as on the sheet, then totals of the whole list by floor and DN.

## Saving and loading

**Save** (Ctrl+S) writes one text file for all open PDFs: scales, routes, fittings and quick measures, but no drawing. Chrome and Edge ask where the first time and then overwrite that file; Ctrl+Shift+S asks again. **Load** reads it back, before or after you open the same PDFs. PDFs are matched by content, so a renamed file still matches, and the app warns if one looks different. A dot on Save means unsaved work.

**Recovery copy.** While there is unsaved work, both pages keep a copy of it in this browser, on this computer: the measurements or the sheet, never a PDF or a password. If the page is closed before you save, by you or by a crash, the next time you open it **Unsaved work found** offers it with **Restore**, **Delete** (click twice) and **Not now**. Restored work has no file yet, so Save asks where; in PDF Measure, open the same PDFs and the routes attach. A route you were still tracing is not in the copy. Copies are kept for 30 days, at most 10 for each page. A private window or a full disk may not allow one; the page then says so. The copy does not replace Save.

## Good to know

- PDF Measure's lengths are plan lengths only. Risers and drops are not added; in Isometric gen they come from the floor levels, or you type them.
- A route is one line on one sheet and can't carry on to another.
- Scanned drawings have no lines to snap to. Trace by hand, with Shift.
- Very dense drawings can take some seconds to read for snapping and use 2 to 3 GB of memory. Open only a few at a time.
- Tested in Chromium, the engine inside Chrome and Edge. Edge itself and Firefox have not been tested.
- Valves are switched off for now. Valves in old save files are kept, but not shown or counted.
