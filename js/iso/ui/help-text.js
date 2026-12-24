// What the help of Isometric gen lists. The dialog itself is PDF Measure's.

export const ISOMETRIC_HELP = {
  title: 'How to use Isometric gen',
  steps: [
    ['Get routes', 'Press Isometric gen in PDF Measure, or Load list (Excel or CSV) or Paste rows at the top. New routes wait in Unassigned routes.'],
    ['Floors', 'Name them, drag each route onto its floor, and type the levels (FFL): floors sort by them and risers get lengths.'],
    ['Join', 'Drag the round end of a route onto another end or pipe. Between two floors a riser is added.'],
    ['Edit', 'Click a route on the sheet and change it on the right. A pipe\u2019s row there, or a second click, marks it; its \u2212 and + draw it shorter or longer.'],
    ['Pull pipes', 'Click again on a pipe, corner or end and drag a round arrow out, then type the length. Shift shows 45\u00b0. + by Unassigned routes starts a new one.'],
    ['Pumps, tanks', 'Where an end is a pump or tank, the right bar sets the number of pumps, or the tank\u2019s shape, size and where the pipe joins.'],
    ['Merge', 'Shift or Ctrl and a click adds a route to the selection. Routes that follow each other can then be merged into one.'],
    ['Table', 'The path button at the bottom left lists only the pipes between two points you click.'],
    ['Save', 'Save keeps the sheet in a file and Load brings it back. Unsaved work is also kept in this browser for a while, and offered if the page is closed before you save.'],
    ['Download', 'PDF, PNG or Excel (the pipe list, with a summary).'],
  ],
  mouse: [
    ['Shift or Ctrl and click', 'Adds a route to the selection, or takes it out.'],
    ['Drag a route', 'Moves it. Up and down, its floor moves and the risers stretch.'],
    ['Drag a selected corner or pipe', 'Slides it along the grid; the metres stay.'],
    ['Double click a corner, tee or end', 'Picks it up: it follows the pointer, pipes stretch, and a click puts it down.'],
    ['Double click a selected pipe', 'Goes to its length.'],
    ['Drag a round end', 'Joins it where you let go. A joined end comes off on empty paper.'],
    ['Drag empty paper', 'Pans.'],
    ['Wheel', 'Zooms at the pointer.'],
  ],
  keys: [
    { keys: 'Ctrl+S', what: 'Save the sheet in a file' },
    { keys: 'Delete', what: 'Remove the selected pipe, or the route or riser, or all selected routes' },
    { keys: 'Shift', what: 'Held, the arrows turn to 45\u00b0' },
    { keys: 'Ctrl+Z', what: 'Undo' },
    { keys: 'Ctrl+Y', what: 'Redo' },
    { keys: 'Esc', what: 'Stop a drag or picking, put back a point, or clear the selection' },
    { keys: '? or F1', what: 'This help' },
  ],
};
