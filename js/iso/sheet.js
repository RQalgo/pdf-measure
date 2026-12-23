// The sheet as one list of lines, shapes and texts (docs/ISOMETRIC.md section 5), which the screen, the PNG and the PDF
// are all drawn from. Pure. Numbers are points on A4 portrait, from the top left.

import { broken, crossingsOf } from './crossings.js';
import { COS30, STEPS, bounds, layoutRows, tankCorners } from './layout.js';
import { placeLabels } from './labels.js';
import { rowOfPlace } from './table-rows.js';
import { tableOf } from './sections.js';
import { fitText, textWidth } from './text-width.js';

/**
 * @typedef {{ type: 'line', points: number[][], color: string, width: number }
 *   | { type: 'polygon', points: number[][], stroke: string|null, fill: string|null, width: number }
 *   | { type: 'ellipse', cx: number, cy: number, rx: number, ry: number, rotate: number, stroke: string|null, fill: string|null, width: number }
 *   | { type: 'text', x: number, y: number, text: string, size: number, bold: boolean, anchor: 'start'|'middle'|'end', color: string }} Item
 *   `y` of a text is its baseline; `rotate` is in degrees, clockwise as seen.
 */

export const PAGE = { width: 595, height: 842 };
const FRAME = { left: 28, right: 567, top: 28, bottom: 814 };
const GRID = { top: 109, bottom: 782 };
const TITLE = { baseline: 101, line: 105, size: 16 };
const FOOTER = { baseline: 797, size: 10 };
const DIVIDE = 598;
/** However long the table, this much stays for the drawing. */
const DIVIDE_HIGHEST = 260;
const SQUARE = 14.2;
const SQUARE_SMALLEST = 8;
/** Below this the lines of the grid run into each other, and a tiny square would make millions of them. */
const GRID_LEAST = 2;
const ROW = { most: 22, least: 13, head: 24, note: 13 };
const TEXT = 9;

const BLUE = '#1a73e8';
const ORANGE = '#e8650a';
const BLACK = '#000000';
const LEADER = '#6b6b6b';
/** A label moved further than this from what it belongs to, in grid squares, gets a thin line to it. */
const LEADER_FROM = 3;
/** A length that found no place within this many points of its pipe gets one too. */
const LEADER_OFF = 10;
const WHITE = '#ffffff';
const GREY = '#d8d8d8';

const line = (points, color = BLACK, width = 0.8) => ({ type: 'line', points, color, width });
const text = (x, y, value, { size = TEXT, bold = false, anchor = 'start', color = BLACK } = {}) => ({ type: 'text', x, y, text: value, size, bold, anchor, color });

// ------------------------------------------------------------------ table

const COLUMNS = {
  simple: [['Section', 36, 232], ['Floor', 236, 318], ['DN', 318, 362], ['Distance', 362, 444], ['Bends', 444, 501], ['Tees', 501, 559]],
  detailed: [['Section', 36, 210], ['Floor', 214, 282], ['DN', 282, 314], ['Distance', 314, 381], ['90\u00b0', 381, 420],
    ['45\u00b0', 420, 459], ['Tees|straight', 459, 510], ['Tees|branch', 510, 559]],
};

/**
 * One decimal and the unit; two where one would show a length above 0 as 0.0. "?" for what is not known, and for the
 * unknown part of what is partly known.
 */
export function metresText({ distance, incomplete }) {
  if (distance === null) return '?';
  const shown = distance.toFixed(distance > 0 && distance.toFixed(1) === '0.0' ? 2 : 1);
  return incomplete ? `${shown}m + ?` : `${shown}m`;
}

const cells = (s, detailed) => {
  const c = s.counts;
  const counts = detailed ? [c.count90, c.count45, c.teesStraight, c.teesBranch] : [c.count90 + c.count45, c.teesStraight + c.teesBranch];
  return { Section: s.name, Floor: s.floor || '-', DN: String(s.dn ?? '-'), Distance: metresText(s), counts: counts.map(String) };
};

/**
 * The columns with the Floor and DN columns as wanted. The room of one that is left out goes half to Section and half to
 * the others.
 */
function columnsFor(detailed, showFloor, showDn) {
  const all = COLUMNS[detailed ? 'detailed' : 'simple'];
  const wanted = { Floor: showFloor, DN: showDn };
  const widths = all.map(([title, left], k) => ({ title, width: (all[k + 1]?.[1] ?? 559) - left }));
  const kept = widths.filter((c) => wanted[c.title] ?? true);
  const freed = widths.reduce((sum, c) => sum + c.width, 0) - kept.reduce((sum, c) => sum + c.width, 0);
  let left = 36;
  return kept.map((c, k) => {
    const width = c.width + (k ? freed / 2 / (kept.length - 1) : freed / 2);
    const out = [c.title, left, left + width];
    left += width;
    return out;
  });
}

/** Where the dividing line goes, the pitch of the rows and how many of them fit. */
function tableRoom(count, notes) {
  const fixed = 6 + ROW.head + notes * ROW.note + 6;
  const pitch = Math.max(ROW.least, Math.min(ROW.most, (GRID.bottom - DIVIDE - fixed) / Math.max(1, count)));
  const divide = Math.min(DIVIDE, GRID.bottom - fixed - count * pitch);
  if (divide >= DIVIDE_HIGHEST - 1e-6) return { divide, pitch, shown: count };
  // Too many even at the smallest pitch: one line says how many are left out.
  return { divide: DIVIDE_HIGHEST, pitch, shown: Math.floor((GRID.bottom - DIVIDE_HIGHEST - fixed) / pitch) - 1 };
}

function drawTable(table, { detailed, showFloor, showDn }) {
  const notes = [table.riserNote && 'Riser lengths not included', table.incompleteNote && 'Some lengths are not known, so those distances are incomplete']
    .filter(Boolean);
  const { divide, pitch, shown } = tableRoom(table.sections.length, notes.length);
  const columns = columnsFor(detailed, showFloor, showDn);
  const words = (title) => title === 'Section' || title === 'Floor';
  const items = [];
  const head = divide + 6;
  columns.forEach(([title, left, right]) => {
    const lines = title.split('|');
    lines.forEach((part, i) => {
      const y = head + 10 + (lines.length === 1 ? 5 : i * 10);
      items.push(words(title) ? text(left, y, part, { bold: true }) : text((left + right) / 2, y, part, { bold: true, anchor: 'middle' }));
    });
  });
  let y = head + ROW.head;
  items.push(line([[36, y], [559, y]]));
  table.sections.slice(0, shown).forEach((section) => {
    const baseline = y + pitch / 2 + 3.2;
    const values = cells(section, detailed);
    let count = 0;
    for (const [title, left, right] of columns) {
      const fitted = fitText(values[title] ?? values.counts[count++], right - left - 4, TEXT);
      items.push(words(title) ? text(left, baseline, fitted) : text((left + right) / 2, baseline, fitted, { anchor: 'middle' }));
    }
    y += pitch;
    items.push(line([[36, y], [559, y]], '#9a9a9a', 0.4));
  });
  const left = table.sections.length - shown;
  if (left > 0) {
    y += pitch;
    items.push(text(36, y - 3, `${left} more sections are not shown`, { bold: true }));
  }
  for (const note of notes) {
    y += ROW.note;
    items.push(text(36, y, note));
  }
  return { items, divide, left };
}

// ------------------------------------------------------------------ drawing

/** The grid lines through the lattice whose [0, 0] is at (ox, oy), with squares of `s`. */
function gridLines(ox, oy, s) {
  const items = [];
  if (!(s >= GRID_LEAST)) return items;
  const { left, right } = FRAME;
  const { top, bottom } = GRID;
  const across = s * COS30;
  for (let x = ox + Math.ceil((left - ox) / across) * across; x <= right + 1e-6; x += across) items.push(line([[x, top], [x, bottom]], GREY, 0.4));
  for (const slope of [Math.tan(Math.PI / 6), -Math.tan(Math.PI / 6)]) {
    const rise = slope * (right - left);
    const atLeft = oy + slope * (left - ox); // where the line through [0, 0] meets the left edge
    const first = Math.ceil((top - Math.max(0, rise) - atLeft) / s);
    for (let k = first; atLeft + k * s + Math.min(0, rise) <= bottom; k++) {
      const y = atLeft + k * s;
      const inside = (edge) => (edge - y) / rise; // share of the width at which the line is at this height
      const [t0, t1] = [inside(top), inside(bottom)].sort((a, b) => a - b);
      const from = Math.max(0, t0);
      const to = Math.min(1, t1);
      if (to - from > 1e-6) items.push(line([from, to].map((t) => [left + t * (right - left), y + t * rise]), GREY, 0.4));
    }
  }
  return items;
}

/** The points of what shows: the ends of its pipes, and its tanks. */
const shownPoints = (layout, hidden) => [...layout.at.filter((_, i) => !hidden[i]).flatMap((p) => [p.start, p.end]),
  ...layout.symbols.flatMap((x) => (x.box ? tankCorners(x.box) : []))];

/** The square and origin that fit the laid out list in the area, centred. */
function fitDrawing(layout, area, hidden) {
  const points = shownPoints(layout, hidden);
  if (!points.length) return { s: SQUARE, ox: PAGE.width / 2, oy: 300 };
  const box = bounds(points, 0.75);
  // Room at the sides and above and below for labels, which don't shrink with the drawing.
  const room = { w: area.right - area.left - 70, h: area.bottom - area.top - 36 };
  const s = Math.min(SQUARE, room.w / (box.right - box.left), room.h / (box.bottom - box.top));
  return {
    s,
    ox: (area.left + area.right) / 2 - (s * (box.left + box.right)) / 2,
    oy: (area.top + area.bottom) / 2 - (s * (box.top + box.bottom)) / 2,
  };
}

/** True when the whole drawing lies in the area with the square and origin of a hand-placed one. */
function stays(layout, { square, origin: [ox, oy] }, area, hidden) {
  const box = bounds(shownPoints(layout, hidden));
  return ox + box.left * square >= area.left - 0.5 && ox + box.right * square <= area.right + 0.5
    && oy + box.top * square >= area.top - 0.5 && oy + box.bottom * square <= area.bottom + 0.5;
}

/** The direction of a step on the sheet, as a unit vector. */
function heading(direction) {
  const [x, y] = [STEPS[direction][0] * COS30, STEPS[direction][1] / 2];
  const length = Math.hypot(x, y);
  return [x / length, y / length];
}

const around = (points, pad = 0) => ({
  left: Math.min(...points.map((p) => p[0])) - pad, right: Math.max(...points.map((p) => p[0])) + pad,
  top: Math.min(...points.map((p) => p[1])) - pad, bottom: Math.max(...points.map((p) => p[1])) + pad,
});

/** The shapes of one symbol and the box it takes. */
function drawSymbol(symbol, to, s) {
  const [x, y] = to(symbol.at);
  const [dx, dy] = heading(symbol.direction);
  const ellipse = (cx, cy, rx, ry, rotate, fill) => ({ type: 'ellipse', cx, cy, rx, ry, rotate, stroke: BLUE, fill, width: 1.2 });
  const box = (r) => ({ left: x - r, right: x + r, top: y - r, bottom: y + r });
  if (symbol.type === 'pump') {
    const r = 0.65 * s;
    const corner = (a, b) => [x + r * (dx * a - dy * b), y + r * (dy * a + dx * b)];
    const triangle = { type: 'polygon', points: [corner(0.85, 0), corner(-0.45, 0.65), corner(-0.45, -0.65)], stroke: BLUE, fill: null, width: 1 };
    return { items: [ellipse(x, y, r, r, 0, WHITE), triangle], box: box(r) };
  }
  if (symbol.type === 'fitting') {
    const [rx, ry] = symbol.large ? [0.8 * s, 0.45 * s] : [0.45 * s, 0.28 * s];
    return { items: [ellipse(x, y, rx, ry, 0, WHITE)], box: box(rx) };
  }
  if (symbol.type === 'dot') return { items: [{ type: 'ellipse', cx: x, cy: y, rx: 2, ry: 2, rotate: 0, stroke: null, fill: BLUE, width: 0 }], box: box(2) };
  if (symbol.type === 'stub') {
    const end = [x + dx * s, y + dy * s];
    const cap = [end[0] + dx * 0.22 * s, end[1] + dy * 0.22 * s];
    return {
      items: [line([[x, y], end], BLUE, 1.2), ellipse(cap[0], cap[1], 0.22 * s, 0.34 * s, (Math.atan2(dy, dx) * 180) / Math.PI, WHITE)],
      box: around([[x, y], cap], 0.34 * s), segment: [[x, y], end],
    };
  }
  // A tank: the nine edges that show of its top, south and east faces.
  const c = (n, e, u) => to(symbol.box.corner(n, e, u));
  const faces = [
    [c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)],
    [c(-1, -1, -1), c(-1, 1, -1), c(-1, 1, 1), c(-1, -1, 1)],
    [c(-1, 1, -1), c(1, 1, -1), c(1, 1, 1), c(-1, 1, 1)],
  ];
  return {
    items: faces.map((points) => ({ type: 'polygon', points, stroke: ORANGE, fill: WHITE, width: 1.2 })),
    box: around(faces.flat()), edges: faces.flatMap((f) => f.map((p, i) => [p, f[(i + 1) % f.length]])),
  };
}

/** An arrow head on a pipe, in points; none where less than `room` of the pipe shows. */
const ARROW = { long: 5, wide: 4, room: 9 };

/** How far along from `a` towards `b` the pipe is still on the tank. */
function onTank(a, [ux, uy], length, edges) {
  let far = 0;
  for (const [p, q] of edges) {
    const [ex, ey] = [q[0] - p[0], q[1] - p[1]];
    const cross = ux * ey - uy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / cross;
    const u = ((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) / cross;
    if (t > 0 && t <= length && u >= -1e-9 && u <= 1 + 1e-9) far = Math.max(far, t);
  }
  return far;
}

/**
 * The arrow of flow of a straight pipe from `a` to `b`: in the middle of the longest part of it that no pump, fitting or
 * tank covers, and no crossing. `on` are those symbols with what they take along a line; `crossed` are the stretches of
 * the crossings.
 */
function arrowOn(a, b, on, crossed) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const covered = [...crossed];
  for (const symbol of on) {
    const [dx, dy] = [symbol.centre[0] - a[0], symbol.centre[1] - a[1]];
    const along = dx * u[0] + dy * u[1];
    if (symbol.edges) {
      if (Math.hypot(dx, dy) < 0.1) covered.push([0, onTank(a, u, length, symbol.edges)]);
      else if (Math.hypot(symbol.centre[0] - b[0], symbol.centre[1] - b[1]) < 0.1) {
        covered.push([length - onTank(b, [-u[0], -u[1]], length, symbol.edges), length]);
      }
    } else if (Math.abs(dx * u[1] - dy * u[0]) < 0.1) {
      const reach = 1 / Math.hypot(u[0] / symbol.rx, u[1] / symbol.ry);
      covered.push([along - reach, along + reach]);
    }
  }
  let best = [0, 0];
  let from = 0;
  for (const [start, end] of [...covered.sort((x, y) => x[0] - y[0]), [length, length]]) {
    const to = Math.min(start, length);
    if (to - from > best[1] - best[0]) best = [from, to];
    from = Math.max(from, end);
  }
  if (best[1] - best[0] < ARROW.room) return null;
  const at = (t, side) => [a[0] + u[0] * t - u[1] * side, a[1] + u[1] * t + u[0] * side];
  const middle = (best[0] + best[1]) / 2;
  const points = [at(middle + ARROW.long / 2, 0), at(middle - ARROW.long / 2, ARROW.wide / 2), at(middle - ARROW.long / 2, -ARROW.wide / 2)];
  return { item: { type: 'polygon', points, stroke: null, fill: BLUE, width: 0 }, box: around(points) };
}

/** The point a label belongs to: `t` of the way from the start of row `from` to the end of row `to`. */
const anchorPoint = (ends, [from, to, t]) => [0, 1].map((k) => ends[from].a[k] + (ends[to].b[k] - ends[from].a[k]) * t);

/** The labels of an earlier drawing of the same rows, each moved as far as what it belongs to has moved. */
function followed(before, ends) {
  return before.labels.map((label) => {
    const [was, now] = [anchorPoint(before.ends, label.anchor), anchorPoint(ends, label.anchor)];
    const [dx, dy] = [now[0] - was[0], now[1] - was[1]];
    const { left, right, top, bottom } = label.box;
    return { ...label, box: { left: left + dx, right: right + dx, top: top + dy, bottom: bottom + dy } };
  });
}

/** The box of a label with its middle at (x, y), pushed inside the area. */
export function labelBox([x, y], w, h, area) {
  const cx = Math.max(area.left + w / 2, Math.min(area.right - w / 2, x));
  const cy = Math.max(area.top + h / 2, Math.min(area.bottom - h / 2, y));
  return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
}

/**
 * The thin line from a moved label back to its point, or to its pipe (an anchor halfway along), when it has got far from
 * it; else nothing.
 */
function leader({ box, anchor: [from, to, t] }, ends, far) {
  const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  let foot = anchorPoint(ends, [from, to, t]);
  if (t === 0.5) {
    const [a, b] = [ends[from].a, ends[to].b];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const along = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    foot = [a[0] + dx * along, a[1] + dy * along];
  }
  const near = [Math.max(box.left, Math.min(box.right, foot[0])), Math.max(box.top, Math.min(box.bottom, foot[1]))];
  return Math.hypot(near[0] - foot[0], near[1] - foot[1]) > far ? [line([foot, near], LEADER, 0.5)] : [];
}

/**
 * Places the point names and lengths beside what they belong to. `keys` names each row, and `moved` has, by key, how far
 * in squares the labels that were moved by hand are from their anchor.
 */
function placedLabels(rows, layout, table, { pipes, to, boxes, segments, area, showRisers, hidden, ends, keys, moved, s }) {
  const at = (place) => {
    const row = rowOfPlace(place);
    return { anchor: [row, row, place >= 0 ? 1 : 0], key: `${keys[row] ?? row}:${place >= 0 ? 'end' : 'start'}` };
  };
  const branches = layout.structure.paths.length > 1 || hidden.some(Boolean);
  const names = [
    ...table.points.flatMap((p) => p.places.map((place) => ({ value: p.name, ...at(place) }))),
    // With more than one path the table's "End of Route 2" has to be found on the drawing; a pump or tank shows itself.
    ...(branches ? table.ends.filter((e) => / of /.test(e.name)).map((e) => ({ value: e.name, ...at(e.place) })) : []),
  ];
  // Every pipe that is drawn says its length, one of 0 m too.
  const measured = pipes.filter((p) => showRisers || !p.riser);
  const lengths = measured.map((p) => {
    const known = p.rows.filter((i) => rows[i].length !== null);
    const distance = known.length === p.rows.length || known.some((i) => rows[i].length > 0) ? known.reduce((sum, i) => sum + rows[i].length, 0) : null;
    return {
      value: metresText({ distance, incomplete: known.length < p.rows.length }), anchor: [p.rows[0], p.rows.at(-1), 0.5],
      key: `${keys[p.rows[0]] ?? p.rows[0]}`, a: to(p.start), b: to(p.end),
    };
  });
  const requests = [
    ...names.map((n) => ({ ...n, at: anchorPoint(ends, n.anchor), bold: true, w: textWidth(n.value, TEXT, true) + 1, h: TEXT })),
    ...lengths.map((l) => ({ ...l, bold: false, w: textWidth(l.value, TEXT) + 1, h: TEXT })),
  ];
  for (const r of requests) {
    if (!Object.hasOwn(moved, r.key)) continue;
    const [x, y] = anchorPoint(ends, r.anchor);
    r.fixed = labelBox([x + moved[r.key][0] * s, y + moved[r.key][1] * s], r.w, r.h, area);
  }
  const placed = placeLabels(requests, { segments, boxes, area });
  return placed.map((p, i) => ({
    ...p, text: requests[i].value, bold: requests[i].bold, anchor: requests[i].anchor, key: requests[i].key, moved: Boolean(requests[i].fixed),
  }));
}

/** The pipes, arrows, symbols and labels, fitted in the area. */
function drawing(rows, layout, table, area, { showRisers, showFlow, hidden, hand, follow, keys, moved }) {
  const { s, ox, oy } = hand && stays(layout, hand, area, hidden) ? { s: hand.square, ox: hand.origin[0], oy: hand.origin[1] }
    : fitDrawing(layout, area, hidden);
  const to = ([x, y]) => [ox + x * COS30 * s, oy + (y * s) / 2];
  const pipes = layout.pipes.filter((p) => p.rows.some((i) => layout.steps[i]));
  const symbols = layout.symbols.map((x) => drawSymbol(x, to, s));
  const segments = [
    ...pipes.map((p) => [to(p.start), to(p.end)]),
    ...symbols.flatMap((x) => (x.segment ? [x.segment] : x.edges ?? [])),
  ];

  const ends = layout.at.map((p) => ({ a: to(p.start), b: to(p.end) }));
  // What a pipe's arrow has to stay off.
  const on = layout.symbols.flatMap((x, i) => {
    if (x.type === 'tank') return [{ centre: to(x.at), edges: symbols[i].edges }];
    if (x.type !== 'pump' && x.type !== 'fitting') return [];
    const { rx, ry } = symbols[i].items[0];
    return [{ centre: to(x.at), rx, ry }];
  });
  const lines = pipes.map((p) => ({ rows: p.rows, a: to(p.start), b: to(p.end) }));
  const crossings = crossingsOf(lines, rows, layout.structure.parent, layout.steps);
  const arrows = showFlow ? lines.map((p, i) => arrowOn(p.a, p.b, on, [...crossings[i].gaps, ...crossings[i].over])).filter(Boolean) : [];

  const boxes = [...symbols, ...arrows].map((x) => x.box);
  const labels = follow ? followed(follow, ends)
    : placedLabels(rows, layout, table, { pipes, to, boxes, segments, area, showRisers, hidden, ends, keys, moved, s });

  // A tank lies under the pipes, so one that passes it stays visible; the other symbols lie on their pipes.
  const items = [
    ...symbols.filter((x) => x.edges).flatMap((x) => x.items),
    ...lines.flatMap((p, i) => broken(p.a, p.b, crossings[i].gaps).map((part) => line(part, BLUE, 1.2))),
    ...arrows.map((x) => x.item),
    ...symbols.filter((x) => !x.edges).flatMap((x) => x.items),
    ...labels.flatMap((l) => {
      if (l.moved) return leader(l, ends, LEADER_FROM * s);
      // A length is anchored halfway along its pipe.
      return l.anchor[2] === 0.5 ? leader(l, ends, LEADER_OFF) : [];
    }),
    ...labels.map(({ box, text: value, bold }) => text((box.left + box.right) / 2, box.bottom - 1.2, value, { bold, anchor: 'middle' })),
  ];
  return { items, s, ox, oy, ends, labels, segments };
}

/**
 * Build the sheet of a list.
 * @param {import('./pipe-list.js').PipeRow[]} rows
 * @param {{ title?: string, footer?: string, showRisers?: boolean, detailed?: boolean, showFloor?: boolean, showDn?: boolean,
 *   names?: Record<number, string>, squares?: (number|null)[], roots?: Map<number, number[]>|null,
 *   placed?: { square: number, origin: number[] }|null, follow?: { labels: object[], ends: object[] }|null,
 *   showFlow?: boolean, hidden?: boolean[], path?: object|null }} [options] as for `tableOf` and `layoutRows`; `showFlow`
 *   puts an arrow of flow on each straight pipe; `detailed` has four fitting columns; `placed` is the square and origin of a hand-placed
 *   drawing, kept while everything stays inside. `keys` names each row for the moved labels, `moved` (see
 *   `State.labels`). `follow` is an earlier sheet of the same rows: its labels are moved along
 *   instead of being placed again, which is far quicker (for dragging)
 * @returns {{ width: number, height: number, items: Item[], messages: string[], table: ReturnType<typeof tableOf>,
 *   square: number, origin: number[], ends: { a: number[], b: number[] }[], under: number, over: number,
 *   area: import('./labels.js').Box, segments: number[][][], labels: { key: string, text: string, box: import('./labels.js').Box,
 *   at: number[], clear: boolean, moved: boolean }[] }}
 *   `ends` are the two points of every row on the sheet; `items` from `under` to `over` are the drawing itself, the page and grid lie before it and the table and frame after it. `segments` are the pipes and tank edges as drawn, with `labels`
 *   for checking that nothing lies on anything
 */
export function buildSheet(rows, {
  title = '', footer = '', showRisers = true, detailed = false, showFloor = true, showDn = true, showFlow = true, names, squares, roots,
  placed = null, follow = null, hidden = [], path = null, keys = [], moved = {},
} = {}) {
  const table = tableOf(rows, { showRisers, showFloor, names, hidden, path });
  const bottom = drawTable(table, { detailed, showFloor, showDn });
  const area = { left: FRAME.left + 4, right: FRAME.right - 4, top: GRID.top + 2, bottom: bottom.divide - 3 };
  const messages = [];
  if (bottom.left) messages.push(`The table has too many sections for one sheet: ${bottom.left} are not shown.`);
  const drawn = rows.length
    ? drawing(rows, layoutRows(rows, { squares, roots, hidden }), table, area, { showRisers, showFlow, hidden, hand: placed, follow, keys, moved })
    : { items: [], s: SQUARE, ox: PAGE.width / 2, oy: 300, ends: [], labels: [], segments: [] };
  if (drawn.s < SQUARE_SMALLEST) messages.push('The drawing is too large for the sheet. Leave some routes out, or make two sheets.');

  const centre = PAGE.width / 2;
  const shown = fitText(title.trim(), FRAME.right - FRAME.left - 20, TITLE.size, true);
  const underline = textWidth(shown, TITLE.size, true) / 2;
  const items = [
    { type: 'polygon', points: [[0, 0], [PAGE.width, 0], [PAGE.width, PAGE.height], [0, PAGE.height]], stroke: null, fill: WHITE, width: 0 },
    ...gridLines(drawn.ox, drawn.oy, drawn.s),
  ];
  const under = items.length;
  const over = under + drawn.items.length;
  items.push(
    ...drawn.items,
    line([[FRAME.left, bottom.divide], [FRAME.right, bottom.divide]]),
    ...bottom.items,
    { type: 'polygon', points: [[FRAME.left, FRAME.top], [FRAME.right, FRAME.top], [FRAME.right, FRAME.bottom], [FRAME.left, FRAME.bottom]], stroke: BLACK, fill: null, width: 1 },
  );
  if (shown) {
    items.push(text(centre, TITLE.baseline, shown, { size: TITLE.size, bold: true, anchor: 'middle' }), line([[centre - underline, TITLE.line], [centre + underline, TITLE.line]]));
  }
  if (footer.trim()) items.push(text(centre, FOOTER.baseline, fitText(footer.trim(), FRAME.right - FRAME.left - 20, FOOTER.size), { size: FOOTER.size, anchor: 'middle' }));
  return {
    ...PAGE, items, under, over, messages, table, area, square: drawn.s, origin: [drawn.ox, drawn.oy], ends: drawn.ends,
    labels: drawn.labels.map((label) => ({ ...label, at: anchorPoint(drawn.ends, label.anchor) })), segments: drawn.segments,
  };
}
