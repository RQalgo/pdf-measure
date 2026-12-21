// Every mouse action and keyboard shortcut the help dialog lists, in one place. The tool keys and the snap key are read
// from here by the code that registers them, so a key cannot be changed without the help changing too. A test checks that
// every shortcut registered with the tool manager is listed.

/** The key that chooses each tool. */
export const TOOL_KEYS = { select: 'v', trace: 't', measure: 'm', fitting: 'f' };
/** Split and merge act on the selected route. */
export const ROUTE_KEYS = { split: 'x', merge: 'j' };
export const SNAP_KEY = 'n';
export const HELP_KEYS = ['?', 'f1'];

/** The steps of the usual way of working. */
export const STEPS = [
  ['Open', 'Open one or more PDFs, or drop them on the window.'],
  ['Set the scale', 'Measure a dimension printed on the drawing, or type a ratio such as 1:100, then check it with a second dimension. One scale per page; a route can have its own (ruler button).'],
  ['Trace', 'Click along each pipe, then double-click to finish the route.'],
  ['Add fittings', 'Elbows are counted for you, and so are tees where a route starts on another. Place any other tee yourself.'],
  ['Export', 'The Routes list shows every route of the file, page by page. Export copies a table of them all to paste into Excel.'],
  ['Save', 'Save keeps your work for all open PDFs in one text file.'],
];

const upper = (k) => k.toUpperCase();

/**
 * Mouse actions: [what to do, what happens].
 * @type {[string, string][]}
 */
export const MOUSE = [
  ['Wheel', 'Zoom at the pointer'],
  ['Middle drag, or Space and drag', 'Pan'],
  ['Trace: click', 'Add a corner (snaps to routes and lines)'],
  ['Trace: double-click, or right-click', 'Finish the route'],
  ['Select: click a route', 'Select it'],
  ['Routes list: click a route', 'Select it (it goes to its page if it is on another)'],
  ['Routes list: double-click a route', 'Zoom to it (rename with the pencil, or F2)'],
  ['Routes list: the list button', 'Write the route out as runs and fittings'],
  ['Select: drag a corner', 'Move it'],
  ['Select: drag a + between corners', 'Add a corner'],
  ['Select: double-click an end', 'Carry on tracing'],
  ['Fitting: click a route', 'Place a tee on it (the selected route first)'],
  ['Fitting: click a tee', 'Remove it'],
  ['Right-click a corner', 'Change what it counts as'],
  ['Hold Shift while clicking', 'Lock to 45° steps'],
  ['Hold Alt while clicking', 'Ignore snapping'],
  ['Alt+click a corner (Select)', 'Remove the corner'],
];

/**
 * Keyboard shortcuts: `keys` is what the help shows; `combos` are the shortcut names registered with the tool manager
 * (empty where a tool handles the key itself).
 * @type {{ keys: string, what: string, combos: string[] }[]}
 */
export const KEYS = [
  { keys: upper(TOOL_KEYS.select), what: 'Select and edit', combos: [TOOL_KEYS.select] },
  { keys: upper(TOOL_KEYS.trace), what: 'Trace a route', combos: [TOOL_KEYS.trace] },
  { keys: upper(TOOL_KEYS.measure), what: 'Quick measure (page scale)', combos: [TOOL_KEYS.measure] },
  { keys: upper(TOOL_KEYS.fitting), what: 'Place tees', combos: [TOOL_KEYS.fitting] },
  { keys: upper(ROUTE_KEYS.split), what: 'Split the selected route', combos: [ROUTE_KEYS.split] },
  { keys: upper(ROUTE_KEYS.merge), what: 'Merge another route into it', combos: [ROUTE_KEYS.merge] },
  { keys: upper(SNAP_KEY), what: 'Snapping on or off', combos: [SNAP_KEY] },
  { keys: '+  −', what: 'Zoom in, out', combos: ['+', '=', '-'] },
  { keys: '0, Home', what: 'Fit the page', combos: ['0', 'home'] },
  { keys: '[  ]', what: 'Previous, next file', combos: ['[', ']', 'alt+arrowleft', 'alt+arrowright'] },
  { keys: 'PgUp  PgDn', what: 'Previous, next page', combos: ['pageup', 'pagedown'] },
  { keys: 'Enter', what: 'Finish the route (Trace)', combos: [] },
  { keys: 'Backspace', what: 'Remove the last corner (Trace)', combos: [] },
  { keys: 'Delete', what: 'Delete the selection', combos: [] },
  { keys: 'F2', what: 'Rename the route in the list that has focus', combos: [] },
  { keys: 'Esc', what: 'Cancel, or leave the tool', combos: [] },
  { keys: 'Ctrl+Z, Ctrl+Y', what: 'Undo, redo', combos: ['ctrl+z', 'ctrl+y', 'ctrl+shift+z'] },
  { keys: 'Ctrl+O', what: 'Open PDFs', combos: ['ctrl+o'] },
  { keys: 'Ctrl+S', what: 'Save (Shift: save as)', combos: [] },
  { keys: 'Ctrl+Shift+O', what: 'Load a save file', combos: [] },
  { keys: '?, F1', what: 'This help', combos: [...HELP_KEYS] },
];

/** Where the user guide lives. */
export const GUIDE_URL = 'https://github.com/RQalgo/pdf-measure/blob/main/docs/GUIDE.md';
