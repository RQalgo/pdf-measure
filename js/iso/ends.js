// What a tank or a pump at an end of a route is like (docs/ISOMETRIC.md section 2): the shape and size of a tank, and a
// set of pumps on one manifold. It belongs to the end: a pipe has `tank` or `set` for its End, a piece `startTank` or
// `startSet` for its start, and each is left out when it is as usual (a box of 5 by 4 by 3, one pump). Pure.

/** Sizes are in grid squares: `length` east to west, `width` north to south. A round tank has `length` across. */
export const TANK = { shape: 'Box', length: 5, width: 4, height: 3, join: 'Middle' };
export const SHAPES = ['Box', 'Round'];
export const TANK_JOINS = ['Top', 'Middle', 'Bottom'];
export const [SIZE_LEAST, SIZE_MOST] = [2, 12];
/** Where the route joins the manifold, as seen looking along the flow. */
export const SET_JOINS = ['Left', 'Centre', 'Right'];
export const PUMPS_MOST = 6;

/** A tank as it is to be kept: null for the usual one. */
export function tankOf(tank) {
  const whole = { ...TANK, ...tank };
  return Object.keys(TANK).every((key) => whole[key] === TANK[key]) ? null : whole;
}

/** A set of pumps as it is to be kept: null for a single pump. */
export const setOf = (set) => (set?.pumps > 1 ? { pumps: set.pumps, join: set.join ?? 'Centre' } : null);

/** The pipe without a tank or set that its End no longer has. */
export function fitEnd(pipe) {
  const { tank, set, ...own } = pipe;
  return { ...own, ...(tank && own.end === 'Tank' && { tank }), ...(set && own.end === 'Pump' && { set }) };
}

/** The piece without a tank or set at a start that it no longer has, joined or not. */
export function fitStart(piece) {
  const { startTank, startSet, ...own } = piece;
  const has = (word) => own.start === word || own.startBefore === word;
  return { ...own, ...(startTank && has('Tank') && { startTank }), ...(startSet && has('Pump') && { startSet }) };
}

/** What a pipe's end has, and a piece's start, in one shape: `{ tank? , set? }`. */
export const atEnd = (pipe) => ({ ...(pipe?.tank && { tank: pipe.tank }), ...(pipe?.set && { set: pipe.set }) });
export const atStart = (piece) => ({ ...(piece.startTank && { tank: piece.startTank }), ...(piece.startSet && { set: piece.startSet }) });
/** The same as fields of a pipe, and of a piece's start. */
export const forEnd = ({ tank, set }) => ({ ...(tank && { tank }), ...(set && { set }) });
export const forStart = ({ tank, set }) => ({ ...(tank && { startTank: tank }), ...(set && { startSet: set }) });

export const withoutEndItem = ({ tank, set, ...pipe }) => pipe;
export const withoutStartItem = ({ startTank, startSet, ...piece }) => piece;

const OTHER_SIDE = { Left: 'Right', Centre: 'Centre', Right: 'Left' };
/** A set seen the other way round, as after the flow was reversed or the route mirrored. */
export const otherSide = ({ tank, set }) => ({ ...(tank && { tank }), ...(set && { set: { ...set, join: OTHER_SIDE[set.join] } }) });
/** A tank after a quarter turn of what it is on: its length is then across. A round one is the same all round. */
export const quarterTurned = ({ tank, set }) => ({
  ...(tank && { tank: tank.shape === 'Round' ? tank : { ...tank, length: tank.width, width: tank.length } }), ...(set && { set }),
});
