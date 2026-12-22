// What every generated test PDF contains, in page space (PDF points, origin top left of the page as
// displayed, y down, after /Rotate, crop box and UserUnit). Tests import this to know the truth.
//
// Drawings are authored in real-world millimetres and converted to the page with the printed scale N,
// so `lengthM` and `realMm` are the true values a correct measuring tool must reproduce, independent of
// the formulas in the app. This file only describes; `make.mjs` draws it. No file access in here.

import { PT_PER_MM, deflection, multiply, r2, rotation, scaling, translate } from './geometry.mjs';

export const SHEETS = {
  A4: [595.28, 841.89],
  A3: [841.89, 1190.55],
  A1: [1683.78, 2383.94],
  A0: [2383.94, 3370.39],
};
const landscape = ([w, h]) => [h, w];
export const PASSWORD = 'secret';

// ------------------------------------------------------------------ page boxes

/** @returns {{ mediaBox: number[], cropBox: number[]|null, rotate: number, userUnit: number }} */
export function box(size, { origin = [0, 0], cropBox = null, rotate = 0, userUnit = 1 } = {}) {
  return {
    mediaBox: [origin[0], origin[1], r2(origin[0] + size[0]), r2(origin[1] + size[1])],
    cropBox,
    rotate,
    userUnit,
  };
}

/** The part of the media box that is shown: [x0, y0, x1, y1] in default user space. */
export const visibleBox = (b) => b.cropBox ?? b.mediaBox;

/** Size of the page in page space, as PDF.js reports it with getViewport({ scale: 1 }). */
export function pageSize(b) {
  const [x0, y0, x1, y1] = visibleBox(b);
  const w = (x1 - x0) * b.userUnit;
  const h = (y1 - y0) * b.userUnit;
  return b.rotate % 180 === 0 ? { width: w, height: h } : { width: h, height: w };
}

/** Matrix taking page space to default user space, for the `cm` at the start of a content stream. */
export function pageToUser(b) {
  const [x0, y0, x1, y1] = visibleBox(b);
  const k = 1 / b.userUnit;
  switch (b.rotate) {
    case 0: return [k, 0, 0, -k, x0, y1];
    case 90: return [0, k, k, 0, x0, y0];
    case 180: return [-k, 0, 0, k, x1, y0];
    case 270: return [0, -k, -k, 0, x1, y1];
    default: throw new Error(`Unsupported rotation ${b.rotate}`);
  }
}

// ------------------------------------------------------------------ plan regions

const bays = (count, step) => Array.from({ length: count + 1 }, (_, i) => i * step);

/** Interior and outer walls as [x1, y1, x2, y2] in mm: the outline plus every second grid line with a door gap per bay. */
function autoWalls(xs, ys) {
  const x0 = xs[0], x1 = xs.at(-1), y0 = ys[0], y1 = ys.at(-1);
  const walls = [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
  for (let i = 2; i < xs.length - 1; i += 2) {
    for (let j = 0; j < ys.length - 1; j++) {
      const mid = (ys[j] + ys[j + 1]) / 2;
      walls.push([xs[i], ys[j], xs[i], mid - 600], [xs[i], mid + 600, xs[i], ys[j + 1]]);
    }
  }
  for (let j = 2; j < ys.length - 1; j += 2) {
    for (let i = 0; i < xs.length - 1; i++) {
      const mid = (xs[i] + xs[i + 1]) / 2;
      walls.push([xs[i], ys[j], mid - 600, ys[j]], [mid + 600, ys[j], xs[i + 1], ys[j]]);
    }
  }
  return walls;
}

/**
 * A drawn area with one printed scale. `pt(xMm, yMm)` converts real-world millimetres (y down, origin at
 * the first grid crossing) to page space. `xf` can bend the whole region, for example a skewed scan.
 */
function region({ id, n, origin, xs, ys, xf = null, name = id, walls = null }) {
  const pt = (mx, my) => {
    const p = { x: origin.x + (mx / n) * PT_PER_MM, y: origin.y + (my / n) * PT_PER_MM };
    const q = xf ? xf(p) : p;
    return { x: r2(q.x), y: r2(q.y) };
  };
  return { id, name, n, origin, xs, ys, pt, walls: walls ?? autoWalls(xs, ys), xf };
}

/** Pipe route in real-world mm. `style` says how it is drawn; lengths and elbows are the truth. */
function route(rg, name, ptsMm, { style = 'double', centreline = true, color = [0, 0.45, 0.2] } = {}) {
  const pointsMm = ptsMm.map(([x, y]) => ({ x, y }));
  let lengthMm = 0;
  const elbows = { d90: 0, d45: 0, other: 0 };
  pointsMm.forEach((p, i) => {
    if (i > 0) lengthMm += Math.hypot(p.x - pointsMm[i - 1].x, p.y - pointsMm[i - 1].y);
    if (i > 0 && i < pointsMm.length - 1) {
      const d = deflection(pointsMm[i - 1], p, pointsMm[i + 1]);
      if (Math.abs(d - 90) < 1) elbows.d90 += 1;
      else if (Math.abs(d - 45) < 1) elbows.d45 += 1;
      else if (d > 1) elbows.other += 1;
    }
  });
  return {
    name, regionId: rg.id, n: rg.n, style, centreline, color, pointsMm,
    points: ptsMm.map(([x, y]) => rg.pt(x, y)),
    lengthM: Math.round(lengthMm) / 1000,
    elbows,
  };
}

/** A dimension between two real-world points, drawn as a dimension line. `realMm` is the true distance. */
function dimension(rg, id, a, b, offsetMm = -2400) {
  const horizontal = a[1] === b[1];
  const o = horizontal ? [0, offsetMm] : [offsetMm, 0];
  return {
    id, regionId: rg.id, n: rg.n,
    a: rg.pt(a[0], a[1]), b: rg.pt(b[0], b[1]),
    dimA: rg.pt(a[0] + o[0], a[1] + o[1]), dimB: rg.pt(b[0] + o[0], b[1] + o[1]),
    realMm: Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])),
  };
}

const known = (rg, id, x, y) => ({ id, regionId: rg.id, ...rg.pt(x, y) });

function titleBlock(x, y, width, height, lines) {
  return { x, y, width, height, lines };
}

function page({ box: b, regions, routes = [], dimensions = [], knownPoints = [], title, extra = {} }) {
  return { box: b, ...pageSize(b), regions, routes, dimensions, knownPoints, title, ...extra };
}

// ------------------------------------------------------------------ fixtures

function a1Landscape() {
  const b = box(landscape(SHEETS.A1));
  const rg = region({ id: 'plan', n: 100, origin: { x: 170, y: 330 }, xs: bays(8, 8400), ys: bays(4, 8400) });
  return page({
    box: b, regions: [rg],
    routes: [
      route(rg, 'A', [[4200, 4200], [4200, 12600], [21000, 12600], [21000, 21000], [33600, 21000]]),
      route(rg, 'B', [[42000, 4200], [42000, 12600], [46200, 16800], [46200, 25200], [62000, 25200]]),
    ],
    dimensions: [
      dimension(rg, 'bay', [0, 0], [8400, 0]),
      dimension(rg, 'three-bays', [0, 0], [25200, 0], -4800),
      dimension(rg, 'side', [67200, 0], [67200, 8400], 2400),
    ],
    knownPoints: [
      known(rg, 'K1', 0, 0), known(rg, 'K2', 67200, 0), known(rg, 'K3', 0, 33600),
      known(rg, 'K4', 67200, 33600), known(rg, 'K5', 4200, 4200),
    ],
    title: titleBlock(2130, 170, 220, 1340, ['TEST PLAN A1', 'Plumbing layout', 'Scale 1:100', 'Made-up drawing']),
  });
}

function a3Portrait() {
  const b = box(SHEETS.A3);
  const rg = region({ id: 'plan', n: 50, origin: { x: 90, y: 200 }, xs: bays(4, 3000), ys: bays(5, 3000) });
  const black = [0, 0, 0];
  return page({
    box: b, regions: [rg],
    routes: [
      route(rg, 'A', [[1500, 1500], [1500, 7500], [10500, 7500], [10500, 13500]], { style: 'single', centreline: false, color: black }),
      route(rg, 'B', [[4500, 13500], [4500, 10500], [7500, 10500]], { style: 'single', centreline: false, color: black }),
    ],
    dimensions: [
      dimension(rg, 'bay', [0, 0], [3000, 0], -1500),
      dimension(rg, 'three-bays', [0, 0], [9000, 0], -2700),
    ],
    knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 12000, 0), known(rg, 'K3', 0, 15000), known(rg, 'K4', 12000, 15000)],
    title: titleBlock(90, 1070, 660, 110, ['TEST PLAN A3 PORTRAIT', 'Black lines only', 'Scale 1:50']),
    extra: { monochrome: true },
  });
}

function a0Dense() {
  const b = box(landscape(SHEETS.A0));
  const r200 = region({ id: 'plan', name: 'Plan 1:200', n: 200, origin: { x: 140, y: 170 }, xs: bays(16, 8400), ys: bays(14, 8400) });
  const r75 = region({ id: 'detail', name: 'Section 1:75', n: 75, origin: { x: 2520, y: 230 }, xs: bays(6, 3000), ys: bays(5, 3000) });
  const zones = [
    { x: 300, y: 300, width: 520, height: 420 }, { x: 1000, y: 330, width: 460, height: 300 },
    { x: 400, y: 950, width: 640, height: 380 }, { x: 1300, y: 900, width: 600, height: 560 },
    { x: 250, y: 1450, width: 700, height: 300 }, { x: 1100, y: 1560, width: 800, height: 200 },
  ];
  return page({
    box: b, regions: [r200, r75],
    routes: [
      route(r200, 'A', [[8400, 8400], [8400, 33600], [75600, 33600], [75600, 84000]]),
      route(r200, 'B', [[100800, 16800], [100800, 58800], [117600, 58800]]),
      route(r75, 'S', [[1500, 1500], [1500, 9000], [13500, 9000]]),
    ],
    dimensions: [
      dimension(r200, 'bay', [0, 0], [8400, 0]),
      dimension(r200, 'two-bays-left', [0, 0], [0, 16800], -2400),
      dimension(r75, 'bay', [0, 0], [3000, 0], -1200),
      dimension(r75, 'two-bays', [0, 0], [6000, 0], -2400),
    ],
    knownPoints: [
      known(r200, 'K1', 0, 0), known(r200, 'K2', 134400, 0), known(r200, 'K3', 0, 117600), known(r200, 'K4', 134400, 117600),
      known(r75, 'D1', 0, 0), known(r75, 'D2', 18000, 0), known(r75, 'D3', 0, 15000),
    ],
    title: titleBlock(2440, 1400, 860, 800, ['TEST PLAN A0 DENSE', 'Plan 1:200, section 1:75', 'About 300,000 short line paths']),
    extra: {
      frames: [{ id: 'detail', x: 2440, y: 120, width: 860, height: 900, label: 'SECTION A-A  1:75' }],
      hatch: { zones, lineCount: 300000, spacing: 1.5, length: 3 },
    },
  });
}

function a4Rotated() {
  const b = box(SHEETS.A4, { rotate: 90 });
  const rg = region({ id: 'plan', n: 100, origin: { x: 60, y: 90 }, xs: bays(5, 4200), ys: bays(3, 4200) });
  return page({
    box: b, regions: [rg],
    routes: [route(rg, 'A', [[2100, 2100], [2100, 10500], [14700, 10500]])],
    dimensions: [dimension(rg, 'bay', [0, 0], [4200, 0], -1500), dimension(rg, 'four-bays', [0, 0], [16800, 0], -2700)],
    knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 21000, 0), known(rg, 'K3', 0, 12600), known(rg, 'K4', 21000, 12600)],
    title: titleBlock(700, 90, 120, 360, ['A4 /Rotate 90', 'Scale 1:100']),
  });
}

function negativeOrigin() {
  const b = box([1500, 1200], { origin: [-500, -400], cropBox: [-250, -150, 592, 445] });
  const rg = region({ id: 'plan', n: 100, origin: { x: 60, y: 90 }, xs: bays(5, 4200), ys: bays(3, 4200) });
  return page({
    box: b, regions: [rg],
    routes: [route(rg, 'A', [[2100, 2100], [2100, 10500], [14700, 10500]])],
    dimensions: [dimension(rg, 'bay', [0, 0], [4200, 0], -1500), dimension(rg, 'four-bays', [0, 0], [16800, 0], -2700)],
    knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 21000, 0), known(rg, 'K3', 0, 12600), known(rg, 'K4', 21000, 12600)],
    title: titleBlock(700, 90, 120, 360, ['Negative origin', 'Media box starts below zero', 'Scale 1:100']),
    extra: { decoyOutsideCrop: true },
  });
}

function mixedSizes() {
  const p0 = (() => {
    const rg = region({ id: 'plan', n: 100, origin: { x: 60, y: 120 }, xs: bays(3, 4200), ys: bays(5, 4200) });
    return page({
      box: box(SHEETS.A4), regions: [rg],
      routes: [route(rg, 'A', [[2100, 2100], [2100, 14700], [10500, 14700]])],
      dimensions: [dimension(rg, 'bay', [0, 0], [4200, 0], -1500)],
      knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 12600, 21000)],
      title: titleBlock(60, 740, 475, 70, ['Page 1: A4 portrait', 'Scale 1:100']),
    });
  })();
  const p1 = (() => {
    const rg = region({ id: 'plan', n: 100, origin: { x: 170, y: 200 }, xs: bays(6, 8400), ys: bays(3, 8400) });
    return page({
      box: box(landscape(SHEETS.A1)), regions: [rg],
      routes: [route(rg, 'A', [[4200, 4200], [4200, 12600], [29400, 12600], [29400, 21000]])],
      dimensions: [dimension(rg, 'bay', [0, 0], [8400, 0])],
      knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 50400, 25200)],
      title: titleBlock(1900, 170, 220, 400, ['Page 2: A1 landscape', 'Scale 1:100']),
    });
  })();
  const p2 = (() => {
    const rg = region({ id: 'plan', n: 50, origin: { x: 80, y: 100 }, xs: bays(5, 3000), ys: bays(4, 3000) });
    return page({
      box: box(SHEETS.A3, { rotate: 90 }), regions: [rg],
      routes: [route(rg, 'A', [[1500, 1500], [1500, 7500], [13500, 7500]])],
      dimensions: [dimension(rg, 'bay', [0, 0], [3000, 0], -1500)],
      knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 15000, 12000)],
      title: titleBlock(80, 796, 800, 36, ['Page 3: A3 /Rotate 90, scale 1:50']),
    });
  })();
  return [p0, p1, p2];
}

function dashed() {
  const b = box(landscape(SHEETS.A3));
  const rg = region({ id: 'plan', n: 100, origin: { x: 90, y: 150 }, xs: bays(4, 8400), ys: bays(2, 8400) });
  return page({
    box: b, regions: [rg],
    routes: [
      route(rg, 'pattern', [[4200, 4200], [4200, 12600], [16800, 12600]], { style: 'dashed-pattern', centreline: false, color: [0, 0.3, 0.7] }),
      route(rg, 'segments', [[8400, 2100], [29400, 2100], [29400, 8400]], { style: 'dashed-segments', centreline: false, color: [0.7, 0.2, 0] }),
      route(rg, 'double-pattern', [[21000, 4200], [21000, 10500], [31500, 10500]], { style: 'double-dashed-pattern', centreline: false, color: [0, 0.45, 0.2] }),
    ],
    dimensions: [dimension(rg, 'bay', [0, 0], [8400, 0]), dimension(rg, 'three-bays', [0, 0], [25200, 0], -4800)],
    knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 33600, 0), known(rg, 'K3', 0, 16800), known(rg, 'K4', 33600, 16800)],
    title: titleBlock(90, 700, 450, 110, ['DASHED PIPES', 'PDF dash pattern and separate dash segments', 'Scale 1:100']),
  });
}

function doubleNoCentre() {
  const b = box(landscape(SHEETS.A3));
  const rg = region({ id: 'plan', n: 100, origin: { x: 90, y: 150 }, xs: bays(4, 8400), ys: bays(2, 8400) });
  return page({
    box: b, regions: [rg],
    routes: [
      route(rg, 'A', [[4200, 2100], [4200, 10500], [16800, 10500], [16800, 14700]], { style: 'double', centreline: false }),
      route(rg, 'B', [[21000, 2100], [21000, 8400], [24000, 11400], [24000, 14700], [31500, 14700]], { style: 'double', centreline: false }),
    ],
    dimensions: [dimension(rg, 'bay', [0, 0], [8400, 0]), dimension(rg, 'three-bays', [0, 0], [25200, 0], -4800)],
    knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 33600, 0), known(rg, 'K3', 0, 16800), known(rg, 'K4', 33600, 16800)],
    title: titleBlock(90, 700, 450, 110, ['DOUBLE LINE PIPES', 'No centreline', 'Scale 1:100']),
  });
}

const SCAN_SKEW_DEG = 0.8;
function scan() {
  const b = box(landscape(SHEETS.A4));
  const { width, height } = pageSize(b);
  const cx = width / 2;
  const cy = height / 2;
  const t = (SCAN_SKEW_DEG * Math.PI) / 180;
  const xf = (p) => ({
    x: cx + (p.x - cx) * Math.cos(t) - (p.y - cy) * Math.sin(t),
    y: cy + (p.x - cx) * Math.sin(t) + (p.y - cy) * Math.cos(t),
  });
  const rg = region({ id: 'plan', n: 100, origin: { x: 60, y: 90 }, xs: bays(5, 4200), ys: bays(3, 4200), xf });
  return page({
    box: b, regions: [rg],
    routes: [route(rg, 'A', [[2100, 2100], [2100, 10500], [14700, 10500]], { color: [0.1, 0.1, 0.1] })],
    dimensions: [dimension(rg, 'bay', [0, 0], [4200, 0], -1500), dimension(rg, 'four-bays', [0, 0], [16800, 0], -2700)],
    knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 21000, 0), known(rg, 'K3', 0, 12600), known(rg, 'K4', 21000, 12600)],
    title: titleBlock(700, 90, 120, 360, ['SCAN', 'Raster only', 'Scale 1:100']),
    extra: { raster: { dpi: 150, skewDeg: SCAN_SKEW_DEG } },
  });
}

/** Nested transforms, a form XObject, rectangles via `re`, polylines and a Bezier pipe. */
function curvesAndTransforms() {
  const b = box(landscape(SHEETS.A3));
  const rg = region({ id: 'plan', n: 100, origin: { x: 70, y: 90 }, xs: bays(8, 4200), ys: bays(5, 4200) });

  // Matrices applied between the page-space frame and the drawing commands.
  const nested = [translate(37, -12), scaling(0.5), rotation(90)]; // q cm q cm q cm
  const doM = multiply(translate(5, 5), scaling(0.25));
  const formM = multiply(rotation(90), scaling(2));

  const poly = route(rg, 'polyline-nested-cm', [[2100, 2100], [2100, 8400], [12600, 8400], [12600, 14700]], { style: 'single', centreline: false, color: [0.1, 0.1, 0.1] });
  const inForm = route(rg, 'form-xobject', [[16800, 2100], [16800, 10500], [29400, 10500]], { style: 'single', centreline: false, color: [0.1, 0.1, 0.1] });

  // Bezier pipe: straight, quarter circle (radius 4200 mm), straight.
  const R = 4200;
  const k = 0.5522847498;
  const bez = {
    p0: [16800, 18900], p1: [21000, 18900], c1: [21000 + k * R, 18900], c2: [25200, 14700 + k * R], p2: [25200, 14700], p3: [25200, 12600],
  };
  const samples = Array.from({ length: 17 }, (_, i) => {
    const a = (i / 16) * (Math.PI / 2);
    return [21000 + R * Math.sin(a), 14700 + R * Math.cos(a)];
  });
  const curved = route(rg, 'bezier', [bez.p0, ...samples, bez.p3], { style: 'single', centreline: false, color: [0.1, 0.1, 0.1] });
  curved.lengthM = Math.round(4200 + (Math.PI * R) / 2 + 2100) / 1000;
  curved.elbows = { d90: 0, d45: 0, other: 0 };
  curved.curved = true;
  curved.bezier = {
    start: rg.pt(...bez.p1), c1: rg.pt(...bez.c1), c2: rg.pt(...bez.c2), end: rg.pt(...bez.p2),
    before: rg.pt(...bez.p0), after: rg.pt(...bez.p3),
  };

  const rects = [
    { x: rg.pt(24000, 2100).x, y: rg.pt(24000, 2100).y, width: r2((2400 / 100) * PT_PER_MM), height: r2((4200 / 100) * PT_PER_MM) },
    { x: rg.pt(4200, 16800).x, y: rg.pt(4200, 16800).y, width: r2((3000 / 100) * PT_PER_MM), height: r2((2400 / 100) * PT_PER_MM) },
  ];
  const segments = [
    { feature: 'polyline-nested-cm', list: polylineSegments(poly.points) },
    { feature: 'form-xobject', list: polylineSegments(inForm.points) },
    { feature: 'bezier-straights', list: [[curved.bezier.before, curved.bezier.start], [curved.bezier.end, curved.bezier.after]] },
    ...rects.map((r, i) => ({ feature: `rect-${i + 1}`, list: rectSegments(r) })),
  ];
  return page({
    box: b, regions: [rg],
    routes: [poly, inForm, curved],
    dimensions: [dimension(rg, 'bay', [0, 0], [4200, 0], -1500), dimension(rg, 'four-bays', [0, 0], [16800, 0], -2700)],
    knownPoints: [
      known(rg, 'K1', 0, 0), known(rg, 'K2', 33600, 0), known(rg, 'K3', 0, 21000), known(rg, 'K4', 33600, 21000),
      known(rg, 'N1', 2100, 2100), known(rg, 'F1', 16800, 2100), known(rg, 'C1', 25200, 12600),
    ],
    title: titleBlock(1060, 90, 100, 300, ['TRANSFORMS', 'cm, form, re, c', 'Scale 1:100']),
    extra: {
      transforms: { nested, doM, formM },
      bezier: bez,
      rects,
      segments,
    },
  });
}

const polylineSegments = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);
const rectSegments = (r) => {
  const a = { x: r.x, y: r.y };
  const b = { x: r.x + r.width, y: r.y };
  const c = { x: r.x + r.width, y: r.y + r.height };
  const d = { x: r.x, y: r.y + r.height };
  return [[a, b], [b, c], [c, d], [d, a]];
};

function userUnit() {
  const b = box(SHEETS.A4, { userUnit: 2 });
  const rg = region({ id: 'plan', n: 100, origin: { x: 110, y: 160 }, xs: bays(4, 8400), ys: bays(5, 8400) });
  return page({
    box: b, regions: [rg],
    routes: [route(rg, 'A', [[4200, 4200], [4200, 21000], [25200, 21000]])],
    dimensions: [dimension(rg, 'bay', [0, 0], [8400, 0]), dimension(rg, 'two-bays', [0, 0], [16800, 0], -4800)],
    knownPoints: [known(rg, 'K1', 0, 0), known(rg, 'K2', 33600, 0), known(rg, 'K3', 0, 42000), known(rg, 'K4', 33600, 42000)],
    title: titleBlock(110, 1500, 900, 110, ['USERUNIT 2', 'Each user unit is 2/72 inch', 'Scale 1:100']),
  });
}

/**
 * Single-line pipes drawn with a width that goes with their size, and labels that say the size. `pipes[].dn` is the truth of
 * each drawn piece; `how` is where the app can know it from.
 */
function pipeSizes() {
  const blue = [0, 0.2, 0.7];
  const pipe = (name, dn, how, w, ...points) => ({ name, dn, how, w, color: blue, points: points.map(([x, y]) => ({ x, y })) });
  const note = (text, x, y, up = false) => ({ text, x, y, up });
  const main = page({
    box: box(landscape(SHEETS.A3)), regions: [],
    title: titleBlock(900, 700, 240, 100, ['SAMPLE PIPE SIZES', 'Invented layout', 'Scale 1:100']),
    extra: {
      pipes: [
        pipe('main-150', 150, 'label', 3.6, [100, 420], [400, 420]),
        pipe('main-100', 100, 'label', 2.6, [400, 420], [700, 420]),
        pipe('main-end', 100, 'guess', 2.6, [700, 420], [1000, 420]),
        pipe('branch-up', 50, 'label', 1.4, [400, 420], [400, 200]),
        pipe('branch-down', 50, 'guess', 1.4, [700, 420], [700, 620]),
        pipe('pair-upper', 80, 'label', 2, [100, 700], [600, 700]),
        pipe('pair-lower', 32, 'label', 1, [100, 724], [600, 724]),
        pipe('led', 65, 'label', 1.7, [720, 160], [1080, 160]),
      ],
      leaders: [[{ x: 902, y: 98 }, { x: 870, y: 98 }, { x: 830, y: 160 }]],
      notes: [
        note('DN 150 TEST', 250, 413), note('DN 100 TEST', 550, 413), note('DN 50', 394, 300, true),
        note('DN 80 TEST', 250, 693), note('DN 32 TEST', 420, 737), note('DN 65 TEST', 935, 101),
        note('1234mm DIA. x 5678mm pit', 250, 560), note('\u00d86.5 bolts', 900, 560),
      ],
    },
  });
  const second = page({
    box: box(landscape(SHEETS.A4)), regions: [],
    title: titleBlock(560, 440, 240, 100, ['SAMPLE PIPE SIZES', 'Detail', 'Scale 1:50']),
    extra: {
      pipes: [pipe('detail', 40, 'label', 1.6, [100, 200], [500, 200], [500, 400])],
      notes: [note('40\u00d8 SAMPLE', 300, 193)],
    },
  });
  return [main, second];
}

/**
 * Every generated file. `pages` follow the PDF page order. `file` is relative to tests/fixtures/out.
 * @type {Record<string, { file: string, description: string, pages: ReturnType<typeof page>[], dense?: boolean, raster?: boolean, password?: string }>}
 */
export const FIXTURES = {
  'a1-landscape-1-100': {
    file: 'a1-landscape-1-100.pdf', description: 'A1 landscape, 1:100, double-line pipes with centreline',
    pages: [a1Landscape()],
  },
  'a3-portrait-single-line': {
    file: 'a3-portrait-single-line.pdf', description: 'A3 portrait, 1:50, black single-line pipes only',
    pages: [a3Portrait()],
  },
  'a0-dense': {
    file: 'a0-dense.pdf', description: 'A0, about 300,000 short line paths, 1:200 with a 1:75 region', dense: true,
    pages: [a0Dense()],
  },
  'a4-rotated-90': {
    file: 'a4-rotated-90.pdf', description: 'A4 portrait media box with /Rotate 90, 1:100',
    pages: [a4Rotated()],
  },
  'negative-origin': {
    file: 'negative-origin.pdf', description: 'Media box starting at negative numbers, smaller crop box, 1:100',
    pages: [negativeOrigin()],
  },
  'mixed-sizes': {
    file: 'mixed-sizes.pdf', description: 'Three pages: A4 portrait, A1 landscape, A3 with /Rotate 90',
    pages: mixedSizes(),
  },
  'dashed-pipes': {
    file: 'dashed-pipes.pdf', description: 'Dashed pipes: PDF dash pattern and dashes drawn as separate segments',
    pages: [dashed()],
  },
  'double-no-centreline': {
    file: 'double-no-centreline.pdf', description: 'Double-line pipes without a centreline',
    pages: [doubleNoCentre()],
  },
  'pipe-sizes': {
    file: 'pipe-sizes.pdf', description: 'Single-line pipes with size labels, a leader line and unlabelled lengths; second page at 1:50',
    pages: pipeSizes(),
  },
  scan: {
    file: 'scan.pdf', description: 'Raster image only, slightly skewed', raster: true,
    pages: [scan()],
  },
  'curves-and-transforms': {
    file: 'curves-and-transforms.pdf', description: 'Nested cm, form XObject, re rectangles, polylines, Bezier curves',
    pages: [curvesAndTransforms()],
  },
  userunit: {
    file: 'userunit.pdf', description: 'UserUnit 2: page space is twice the media box',
    pages: [userUnit()],
  },
  'password-protected': {
    file: 'password-protected.pdf', description: 'Opens only with the password (needs qpdf to generate)', password: PASSWORD, optional: true,
    pages: [a4Rotated()],
  },
};
