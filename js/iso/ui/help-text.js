// What the help of Isometric gen lists. The dialog itself is PDF Measure's.

export const ISOMETRIC_HELP = {
  title: 'How to use Isometric gen',
  steps: [
    ['Get routes', 'Press Isometric gen in PDF Measure, load CSV files, or paste rows.'],
    ['Floors', 'Name them, and drag each route onto its floor.'],
    ['Join', 'Drag the round end of a route onto another end or pipe. Between two floors a riser is added.'],
    ['Edit', 'Click a route on the sheet, click again for a pipe, and change it on the right.'],
    ['Download', 'PDF, PNG or CSV. Nothing is saved, so download before you leave.'],
  ],
  mouse: [
    ['Drag a route', 'Moves it. Up and down, its floor moves and the risers stretch.'],
    ['Drag a round end', 'Joins it where you let go.'],
    ['Drag empty paper', 'Pans.'],
    ['Wheel', 'Zooms at the pointer.'],
  ],
  keys: [
    { keys: 'Delete', what: 'Remove the selected pipe, route or riser' },
    { keys: 'Ctrl+Z', what: 'Undo' },
    { keys: 'Ctrl+Y', what: 'Redo' },
    { keys: 'Esc', what: 'Stop a drag, or clear the selection' },
    { keys: '? or F1', what: 'This help' },
  ],
};
