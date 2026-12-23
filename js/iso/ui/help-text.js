// What the help of Isometric gen lists. The dialog itself is PDF Measure's.

export const ISOMETRIC_HELP = {
  title: 'How to use Isometric gen',
  steps: [
    ['Get routes', 'Press Isometric gen in PDF Measure, load CSV files, or paste rows.'],
    ['Floors', 'Name them, drag each route onto its floor, and type the floor levels (FFL) for the riser lengths.'],
    ['Join', 'Drag the round end of a route onto another end or pipe. Between two floors a riser is added.'],
    ['Edit', 'Click a route on the sheet and change it on the right. Click again to type a pipe\u2019s length.'],
    ['Table', 'The path button at the bottom left lists only the pipes between two points you click.'],
    ['Download', 'PDF, PNG or CSV. Nothing is saved, so download before you leave.'],
  ],
  mouse: [
    ['Drag a route', 'Moves it. Up and down, its floor moves and the risers stretch.'],
    ['Drag a round end', 'Joins it where you let go. A joined end comes off on empty paper.'],
    ['Drag empty paper', 'Pans.'],
    ['Wheel', 'Zooms at the pointer.'],
  ],
  keys: [
    { keys: 'Delete', what: 'Remove the selected route or riser' },
    { keys: 'Ctrl+Z', what: 'Undo' },
    { keys: 'Ctrl+Y', what: 'Redo' },
    { keys: 'Esc', what: 'Stop a drag or picking, or clear the selection' },
    { keys: '? or F1', what: 'This help' },
  ],
};
