# PDF Measure: user guide

PDF Measure lets you trace pipe routes on a floor plan PDF and read their lengths, elbow counts, tees and valves. It runs in your browser. Press **?** or **F1** in the app for a list of mouse actions and keys.

## Opening files

Click **Open PDFs** (or press Ctrl+O), or drop files on the window. You can open several at once; each gets a tab. Use the tabs, or `[` and `]`, to move between files, and PageUp and PageDown for pages. Wheel to zoom at the pointer, middle-button drag or Space and drag to pan, `0` or Home to fit the page.

## Getting the scale right

Nothing is correct until the scale is. The Scale panel gives three ways:

- **Measure a dimension** (the most reliable): click Measure a dimension in the Scale section, click both ends of a dimension printed on the drawing, then type its real length, such as `8400` (mm) or `8.4 m`.
- **Enter a ratio**, such as 1:100.
- **Enter a factor**: millimetres on paper equal how many metres.

Always check it. After setting a scale, press **Check scale** and measure a second printed dimension; the app tells you if it disagrees. A typed ratio is only right if the PDF is the size it was drawn at. Plots are often resized ("fit to page"), so an A1 drawing printed to A3 is not 1:100 any more. A sheet may also mix scales (a plan at 1:100 and a detail at 1:20), and a scan can be slightly stretched. A measured dimension in the same area you are tracing avoids all three. You can add another scale to a page; routes keep the scale they were drawn with.

To reuse a scale on other pages or files, use the offers in the Scale panel, or tick "Use this scale for new pages and files". It only applies automatically to sheets of the same size, and it asks you to check it.

## Tracing

Press T, click along the pipe, and double-click (or press Enter, or right-click) to finish. The length shows as you go. Backspace removes the last corner and Esc cancels. Elbows are counted from the bends; in the Select or Fitting tool, right-click a corner to correct one.

The length printed on a drawing may run between chamber centres, or only to the chamber edge. Click the same points the drawing measures, or your total will differ from it. In the Select tool, hover a segment of the selected route to see its length beside the pointer (for example "12.50 m of 48.00 m"); **Copy** also lists every segment. Each is rounded on its own, and pieces under a fraction of a millimetre on paper are left out, so the segments can differ from the length by a few hundredths of a metre.

To change a route, press V and click it. Drag a corner to move it, drag a **+** between corners to add one, Delete removes the selection, and double-clicking an end carries on tracing. Ctrl+Z and Ctrl+Y undo and redo.

**Snapping:** when the PDF is a drawing made by CAD, the cursor snaps to pipe lines nearby. N turns snapping on or off, and holding Alt switches it off while held. **Shift** locks the direction to 45-degree steps, which works everywhere, including scans.

## Fittings

Press F, then 1 for a tee or 2 for a valve, and click the route. Click a fitting to remove it. Elbows are not placed by hand. They are counted for you. Only counts are kept, not extra pipe length.

Where a route turns at a tee, there is a tee and no elbow. A corner with a tee on it counts no elbow automatically, and the app says so when you place the tee. Remove or move the tee and the elbow is counted again. A valve changes nothing. If you have set a correction at that corner yourself, it wins.

## Split and merge

To cut a route in two, select it, press X (or **Split**) and click where to cut. To join two routes, select one, press J (or **Merge...**) and click the other. They must use the same scale. If their ends do not touch, the label by the pointer shows how much length a straight joining piece adds. Click to accept it, or press Esc. Both can be undone.

## Quick measure

Press M, click two points, and read the distance. Quick measurements are kept apart from route totals.

## Totals and Excel

The panel at the bottom right shows the total for this page, and for all open files when there are routes elsewhere. It includes lengths, 90 and 45 degree elbows, tees and valves. Routes with no scale are left out of the length, and the panel says so. **Copy** (one route) and **Copy table** (all routes on the page, with a total row) put tab-separated text on the clipboard that pastes straight into Excel.

## Saving and loading

**Save** (Ctrl+S) writes one text file for all open PDFs. It holds your scales, routes, fittings and quick measures, and **no drawing**. To carry on later, open the same PDFs again, then choose **Load** (or drop the text file on the window). PDFs are matched by content, so a renamed file still matches. If you load a save file before opening its PDFs, the measurements wait, shown as "Waiting for n PDFs" at the bottom of the window, and attach when you open each PDF. The app warns if a PDF looks different from the one you saved. Unsaved work is flagged with a dot on Save, and the browser asks before you leave.

## Good to know

- Lengths are plan lengths only. There is no allowance for risers or drops.
- One route is one continuous line on one sheet. A route cannot carry on to another sheet.
- Scanned drawings have nothing to snap to. Trace them by hand, with Shift.
- Very dense drawings can take some seconds to open and to find lines for snapping, and one can use 2 to 3 GB of memory. Open only a few of those at a time.
- The window needs to be at least 900 pixels wide; below that it scrolls sideways.
- Tested in Chromium, the engine inside Chrome and Edge. Firefox has not been tested.
- Nothing is uploaded. Files stay on your computer.
