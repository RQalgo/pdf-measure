// Every mouse action and keyboard shortcut the help dialog lists, in one place. The tool keys and the snap key are read
// from here by the code that registers them, so a key cannot be changed without the help changing too. A test checks that
// every shortcut registered with the tool manager is listed here, either in the help (KEYS) or among the quiet keys.

/** The key that chooses each tool. The tee tool has no key: it is the toolbar button. */
export const TOOL_KEYS = { select: 'v', trace: 't', measure: 'm' };
export const SNAP_KEY = 'n';
export const HELP_KEYS = ['?', 'f1'];

/** The steps of the usual way of working. */
export const STEPS = [
  ['Open', 'Open PDFs, or drop them on the window.'],
  ['Set the scale', 'Measure a printed dimension, or type 1:100.'],
  ['Trace', 'Click along a pipe, right-click to finish. Or try one of the three Auto-trace buttons: one click on a pipe traces its whole run with the branches.'],
  ['Tees', 'Counted at corners and junctions. Place others with the tee tool: two clicks, where, then which way.'],
  ['Save / Export', 'One save file for all PDFs; unsaved work is offered again if the page is closed first. Export downloads a table for Excel; Isometric gen draws the routes as a sheet.'],
];

/**
 * Mouse actions: [what to do, what happens].
 * @type {[string, string][]}
 */
export const MOUSE = [
  ['Wheel', 'Zoom'],
  ['Middle-drag, or Space and drag', 'Pan'],
  ['Right-click or double-click', 'Finish the route'],
  ['Double-click a route end', 'Carry on tracing'],
  ['Drag a +', 'Add a corner'],
  ['Alt+click a corner', 'Remove it'],
  ['Right-click a corner', 'Change what it counts as'],
  ['Ctrl (Cmd) and drag', 'Move only the selected route'],
  ['Shift', 'Lock to 45°'],
  ['Alt', 'Ignore snapping'],
];

/**
 * Keyboard shortcuts: `keys` is what the help shows; `combos` are the shortcut names registered with the tool manager
 * (empty where a tool handles the key itself).
 * @type {{ keys: string, what: string, combos: string[] }[]}
 */
export const KEYS = [
  { keys: TOOL_KEYS.select.toUpperCase(), what: 'Select', combos: [TOOL_KEYS.select] },
  { keys: TOOL_KEYS.trace.toUpperCase(), what: 'Trace', combos: [TOOL_KEYS.trace] },
  { keys: TOOL_KEYS.measure.toUpperCase(), what: 'Measure', combos: [TOOL_KEYS.measure] },
  { keys: SNAP_KEY.toUpperCase(), what: 'Snapping on/off', combos: [SNAP_KEY] },
  { keys: 'Enter', what: 'Finish the route', combos: [] },
  { keys: 'Backspace', what: 'Remove the last corner', combos: [] },
  { keys: 'Delete', what: 'Delete the selection', combos: [] },
  { keys: 'Esc', what: 'Cancel or leave the tool', combos: [] },
  { keys: 'Ctrl+Z, Ctrl+Y', what: 'Undo, redo', combos: ['ctrl+z', 'ctrl+y', 'ctrl+shift+z'] },
  { keys: 'Ctrl+S', what: 'Save', combos: [] },
  { keys: 'Alt+\u2190 \u2192, [ ]', what: 'Previous, next file', combos: [] },
  { keys: '?, F1', what: 'This help', combos: [...HELP_KEYS] },
];

/** Registered keys that work but are not in the help: fit the page, previous and next page. */
export const QUIET_KEYS = ['0', 'home', 'pageup', 'pagedown'];

/** Where the user guide lives. */
export const GUIDE_URL = 'https://github.com/RQalgo/pdf-measure/blob/main/docs/GUIDE.md';
