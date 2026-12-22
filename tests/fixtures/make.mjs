// Generates the made-up test drawings into tests/fixtures/out (git-ignored). Deterministic: same bytes every run.
//   node tests/fixtures/make.mjs                 all fixtures
//   node tests/fixtures/make.mjs --if-missing    only if something is missing
//   node tests/fixtures/make.mjs a1-landscape-1-100 scan
// What is in each file is described in manifest.mjs, which tests import.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFNumber, StandardFonts, degrees } from 'pdf-lib';
import { PT_PER_MM, apply, dashPolyline, dist, invert, multiply, offsetPolyline } from './geometry.mjs';
import { FIXTURES, pageToUser, visibleBox } from './manifest.mjs';

export const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'out');

// ------------------------------------------------------------------ drawing surfaces

const f = (v) => String(Math.round(v * 100) / 100);
const rgbOps = (c) => `${c.map(f).join(' ')}`;
const BLACK = [0, 0, 0];

/** Writes PDF content stream operators. All coordinates are page space (y down); a leading `cm` maps them to the PDF. */
class PdfSurface {
  constructor(font) {
    this.font = font;
    this.ops = [];
    this.cur = { w: null, rgb: null, dash: null, fill: null };
  }

  style({ w = 0.5, rgb = BLACK, dash = null }) {
    const c = this.cur;
    if (c.w !== w) this.ops.push(`${f(w)} w`);
    if (c.rgb === null || c.rgb.join() !== rgb.join()) this.ops.push(`${rgbOps(rgb)} RG`);
    const d = dash ? dash.join() : '';
    if (c.dash !== d) this.ops.push(dash ? `[${dash.map(f).join(' ')}] 0 d` : '[] 0 d');
    this.cur = { ...c, w, rgb, dash: d };
  }

  path(points, style, closed = false) {
    this.style(style);
    const [p0, ...rest] = points;
    this.ops.push(`${f(p0.x)} ${f(p0.y)} m`, ...rest.map((p) => `${f(p.x)} ${f(p.y)} l`), closed ? 'h S' : 'S');
  }

  rect(x, y, width, height, style) {
    this.style(style);
    this.ops.push(`${f(x)} ${f(y)} ${f(width)} ${f(height)} re S`);
  }

  dot(p, r, rgb) {
    const k = 0.5523 * r;
    this.ops.push(
      `${rgbOps(rgb)} rg`,
      `${f(p.x + r)} ${f(p.y)} m`,
      `${f(p.x + r)} ${f(p.y + k)} ${f(p.x + k)} ${f(p.y + r)} ${f(p.x)} ${f(p.y + r)} c`,
      `${f(p.x - k)} ${f(p.y + r)} ${f(p.x - r)} ${f(p.y + k)} ${f(p.x - r)} ${f(p.y)} c`,
      `${f(p.x - r)} ${f(p.y - k)} ${f(p.x - k)} ${f(p.y - r)} ${f(p.x)} ${f(p.y - r)} c`,
      `${f(p.x + k)} ${f(p.y - r)} ${f(p.x + r)} ${f(p.y - k)} ${f(p.x + r)} ${f(p.y)} c f`,
    );
  }

  circle(c, r, style) {
    const k = 0.5523 * r;
    this.style(style);
    this.ops.push(
      `${f(c.x + r)} ${f(c.y)} m`,
      `${f(c.x + r)} ${f(c.y + k)} ${f(c.x + k)} ${f(c.y + r)} ${f(c.x)} ${f(c.y + r)} c`,
      `${f(c.x - k)} ${f(c.y + r)} ${f(c.x - r)} ${f(c.y + k)} ${f(c.x - r)} ${f(c.y)} c`,
      `${f(c.x - r)} ${f(c.y - k)} ${f(c.x - k)} ${f(c.y - r)} ${f(c.x)} ${f(c.y - r)} c`,
      `${f(c.x + k)} ${f(c.y - r)} ${f(c.x + r)} ${f(c.y - k)} ${f(c.x + r)} ${f(c.y)} c S`,
    );
  }

  /** `up` turns the text to read from the bottom of the page to the top. */
  text(str, x, y, size, { align = 'left', rgb = [0.15, 0.15, 0.15], up = false } = {}) {
    const width = this.font.widthOfTextAtSize(str, size);
    const x0 = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    const safe = str.replace(/[\\()]/g, (ch) => `\\${ch}`);
    // The flip in the text matrix cancels the page-space flip so letters stand upright.
    const place = up ? `0 -1 -1 0 ${f(x)} ${f(y + x - x0)}` : `1 0 0 -1 ${f(x0)} ${f(y)}`;
    this.ops.push(`BT /F1 ${f(size)} Tf ${place} Tm ${rgbOps(rgb)} rg (${safe}) Tj ET`);
  }

  raw(line) {
    this.ops.push(line);
  }
}

/** Draws the same things into an RGB pixel buffer, for the scanned fixture. Page-space points in, pixels out. */
class RasterSurface {
  constructor(widthPt, heightPt, dpi) {
    this.k = dpi / 72;
    this.width = Math.round(widthPt * this.k);
    this.height = Math.round(heightPt * this.k);
    this.px = new Uint8Array(this.width * this.height * 3).fill(250);
  }

  blend(x, y, rgb, cover) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || cover <= 0) return;
    const i = (y * this.width + x) * 3;
    for (let c = 0; c < 3; c++) this.px[i + c] = Math.round(this.px[i + c] * (1 - cover) + rgb[c] * 255 * cover);
  }

  segment(a, b, w, rgb) {
    const half = Math.max(w * this.k, 1.4) / 2;
    const ax = a.x * this.k, ay = a.y * this.k, bx = b.x * this.k, by = b.y * this.k;
    const x0 = Math.floor(Math.min(ax, bx) - half - 1), x1 = Math.ceil(Math.max(ax, bx) + half + 1);
    const y0 = Math.floor(Math.min(ay, by) - half - 1), y1 = Math.ceil(Math.max(ay, by) + half + 1);
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    for (let y = Math.max(y0, 0); y <= Math.min(y1, this.height - 1); y++) {
      for (let x = Math.max(x0, 0); x <= Math.min(x1, this.width - 1); x++) {
        const t = Math.min(1, Math.max(0, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len2));
        const d = Math.hypot(x + 0.5 - (ax + t * dx), y + 0.5 - (ay + t * dy));
        this.blend(x, y, rgb, Math.min(1, half + 0.5 - d));
      }
    }
  }

  path(points, { w = 0.5, rgb = BLACK, dash = null }, closed = false) {
    const pts = closed ? [...points, points[0]] : points;
    const parts = dash ? dashPolyline(pts, dash) : [pts];
    for (const part of parts) for (let i = 1; i < part.length; i++) this.segment(part[i - 1], part[i], w, rgb);
  }

  rect(x, y, width, height, style) {
    this.path([{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }], style, true);
  }

  dot(p, r, rgb) {
    const cx = p.x * this.k, cy = p.y * this.k, rr = r * this.k;
    for (let y = Math.floor(cy - rr - 1); y <= Math.ceil(cy + rr + 1); y++) {
      for (let x = Math.floor(cx - rr - 1); x <= Math.ceil(cx + rr + 1); x++) {
        this.blend(x, y, rgb, Math.min(1, rr + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
      }
    }
  }

  circle(c, r, style) {
    const pts = Array.from({ length: 24 }, (_, i) => ({ x: c.x + r * Math.cos((i / 24) * 2 * Math.PI), y: c.y + r * Math.sin((i / 24) * 2 * Math.PI) }));
    this.path(pts, style, true);
  }

  /** Scans have letters; here they are small dark blocks of varying height, which reads as text from a distance. */
  text(str, x, y, size, { align = 'left', rgb = [0.2, 0.2, 0.2] } = {}) {
    const adv = size * 0.55;
    const width = str.length * adv;
    const x0 = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    for (let i = 0; i < str.length; i++) {
      if (str[i] === ' ') continue;
      const h = size * (0.45 + 0.3 * ((str.charCodeAt(i) * 7) % 3) / 2);
      this.rect(x0 + i * adv, y - h, adv * 0.6, h, { w: 0.5, rgb });
    }
  }

  raw() {}
}

// ------------------------------------------------------------------ drawing a page

const palette = (mono) => ({
  wall: mono ? BLACK : [0.25, 0.25, 0.28],
  grid: mono ? BLACK : [0.55, 0.57, 0.6],
  text: mono ? BLACK : [0.2, 0.2, 0.22],
  dim: mono ? BLACK : [0.3, 0.3, 0.33],
  known: [1, 0, 0],
});
const ROOMS = ['OFFICE', 'STORE', 'WC', 'PLANT', 'LAB', 'HALL', 'KITCHEN', 'MEETING', 'ARCHIVE'];
const GRID_OVERSHOOT_MM = 1500;
const WALL_MM = 200;

function drawRegion(s, rg, pal) {
  const { xs, ys, pt } = rg;
  const y0 = ys[0], y1 = ys.at(-1), x0 = xs[0], x1 = xs.at(-1);
  const over = GRID_OVERSHOOT_MM;
  const grid = { w: 0.35, rgb: pal.grid, dash: [12, 3, 2, 3] };
  const bubble = { w: 0.5, rgb: pal.grid, dash: null };
  xs.forEach((x, i) => {
    const a = pt(x, y0 - over), b = pt(x, y1 + over);
    s.path([a, b], grid);
    s.circle({ x: a.x, y: a.y - 7 }, 7, bubble);
    s.text(String(i + 1), a.x, a.y - 4.5, 7, { align: 'center', rgb: pal.text });
  });
  ys.forEach((y, j) => {
    const a = pt(x0 - over, y), b = pt(x1 + over, y);
    s.path([a, b], grid);
    s.circle({ x: a.x - 7, y: a.y }, 7, bubble);
    s.text(String.fromCharCode(65 + j), a.x - 7, a.y + 2.5, 7, { align: 'center', rgb: pal.text });
  });

  // Rooms: a label in the middle of every 2x2 block of bays.
  let room = 0;
  for (let i = 0; i + 2 < xs.length; i += 2) {
    for (let j = 0; j + 2 < ys.length; j += 2) {
      const c = pt((xs[i] + xs[i + 2]) / 2, (ys[j] + ys[j + 2]) / 2);
      const w = (xs[i + 2] - xs[i]) / rg.n * PT_PER_MM;
      if (w > 70) s.text(`${ROOMS[room % ROOMS.length]} ${room + 1}`, c.x, c.y - 6, 8, { align: 'center', rgb: pal.text });
      room += 1;
    }
  }

  const wall = { w: 0.6, rgb: pal.wall };
  const t = WALL_MM / 2;
  for (const [ax, ay, bx, by] of rg.walls) {
    const lo = [Math.min(ax, bx) - t, Math.min(ay, by) - t];
    const hi = [Math.max(ax, bx) + t, Math.max(ay, by) + t];
    if (!rg.xf) {
      const p = pt(lo[0], lo[1]), q = pt(hi[0], hi[1]);
      s.rect(p.x, p.y, q.x - p.x, q.y - p.y, wall);
    } else {
      s.path([pt(lo[0], lo[1]), pt(hi[0], lo[1]), pt(hi[0], hi[1]), pt(lo[0], hi[1])], wall, true);
    }
  }
}

function drawRoute(s, r) {
  const pipe = { w: 1.2, rgb: r.color };
  const half = (50 / r.n) * PT_PER_MM; // the pipe is 100 mm wide in real life
  const double = (dash) => {
    const sides = [offsetPolyline(r.points, half), offsetPolyline(r.points, -half)];
    for (const side of sides) s.path(side, { w: 0.8, rgb: r.color, dash });
    if (!dash) {
      s.path([sides[0][0], sides[1][0]], { w: 0.8, rgb: r.color });
      s.path([sides[0].at(-1), sides[1].at(-1)], { w: 0.8, rgb: r.color });
    }
  };
  switch (r.style) {
    case 'single': s.path(r.points, pipe); break;
    case 'dashed-pattern': s.path(r.points, { ...pipe, dash: [10, 5] }); break;
    case 'dashed-segments':
      for (const d of dashPolyline(r.points, [10, 5])) s.path(d, pipe);
      break;
    case 'double': double(null); break;
    case 'double-dashed-pattern': double([10, 5]); break;
    default: throw new Error(`Unknown pipe style ${r.style}`);
  }
  if (r.centreline) s.path(r.points, { w: 0.35, rgb: r.color, dash: [8, 2, 1, 2] });
  const p = r.points[0];
  s.text(`P-${r.name}`, p.x + 5, p.y - 5, 7, { rgb: r.color });
}

function drawDimension(s, d, pal) {
  const style = { w: 0.4, rgb: pal.dim };
  const gap = 2;
  const ext = (from, to) => {
    const len = dist(from, to);
    const u = { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
    s.path([{ x: from.x + u.x * gap, y: from.y + u.y * gap }, { x: to.x + u.x * 3, y: to.y + u.y * 3 }], style);
  };
  ext(d.a, d.dimA);
  ext(d.b, d.dimB);
  s.path([d.dimA, d.dimB], style);
  const len = dist(d.dimA, d.dimB);
  const u = { x: (d.dimB.x - d.dimA.x) / len, y: (d.dimB.y - d.dimA.y) / len };
  for (const e of [d.dimA, d.dimB]) {
    s.path([{ x: e.x - (u.x - u.y) * 3, y: e.y - (u.y + u.x) * 3 }, { x: e.x + (u.x - u.y) * 3, y: e.y + (u.y + u.x) * 3 }], { w: 0.8, rgb: pal.dim });
  }
  const mid = { x: (d.dimA.x + d.dimB.x) / 2, y: (d.dimA.y + d.dimB.y) / 2 };
  const vertical = Math.abs(d.dimB.y - d.dimA.y) > Math.abs(d.dimB.x - d.dimA.x);
  s.text(String(d.realMm), vertical ? mid.x - 4 : mid.x, vertical ? mid.y : mid.y - 3, 7, { align: vertical ? 'right' : 'center', rgb: pal.dim });
}

function drawHatch(s, hatch) {
  s.raw('0.3 w 0.45 0.45 0.45 RG [] 0 d');
  let count = 0;
  const { spacing, length, lineCount } = hatch;
  for (const z of hatch.zones) {
    for (let y = z.y; y < z.y + z.height; y += spacing) {
      for (let x = z.x; x < z.x + z.width; x += spacing) {
        if (count === lineCount) return;
        s.raw(`${f(x)} ${f(y + length)} m ${f(x + length)} ${f(y)} l S`);
        count += 1;
      }
    }
  }
  if (count < lineCount) throw new Error(`Hatch zones only hold ${count} of ${lineCount} lines`);
}

function drawPage(s, spec, { hatch = true } = {}) {
  const pal = palette(spec.monochrome);
  if (spec.hatch && hatch) drawHatch(s, spec.hatch);
  for (const fr of spec.frames ?? []) {
    s.rect(fr.x, fr.y, fr.width, fr.height, { w: 1, rgb: pal.wall });
    s.text(fr.label, fr.x + 10, fr.y + fr.height - 8, 11, { rgb: pal.text });
  }
  for (const rg of spec.regions) drawRegion(s, rg, pal);
  for (const d of spec.dimensions) drawDimension(s, d, pal);
  for (const r of spec.routes) drawRoute(s, r);
  for (const p of spec.pipes ?? []) s.path(p.points, { w: p.w, rgb: p.color });
  for (const l of spec.leaders ?? []) s.path(l, { w: 0.25, rgb: BLACK });
  for (const n of spec.notes ?? []) s.text(n.text, n.x, n.y, 9, { align: 'center', up: n.up });
  const t = spec.title;
  s.rect(t.x, t.y, t.width, t.height, { w: 1, rgb: pal.wall });
  t.lines.forEach((line, i) => s.text(line, t.x + 8, t.y + 18 + i * 14, i === 0 ? 10 : 8, { rgb: pal.text }));
  for (const k of spec.knownPoints) {
    s.dot(k, 2.5, pal.known);
    s.text(k.id, k.x + 4, k.y - 4, 6, { rgb: pal.text });
  }
}

// ------------------------------------------------------------------ building the files

/** Page content for the transform fixture: the same routes, drawn through nested cm, a form XObject and Bezier curves. */
function transformContent(s, spec, doc, page) {
  const pal = palette(false);
  const t = spec.transforms;
  const ink = { w: 1, rgb: [0.1, 0.1, 0.1] };
  const [poly, inForm] = spec.routes;
  const inFormWidth = (m) => 1 / Math.hypot(m[0], m[1]);

  // 1. Nested cm: three matrices, points written in the innermost frame.
  const chain = t.nested.reduce((m, n) => multiply(m, n));
  const local = (p, m) => apply(invert(m), p);
  s.raw('q');
  for (const m of t.nested) s.raw(`${m.map((v) => +v.toFixed(6)).join(' ')} cm`);
  s.path(poly.points.map((p) => local(p, chain)), { ...ink, w: inFormWidth(chain) * ink.w });
  s.raw('Q');

  // 2. Form XObject with its own Matrix, placed with a cm.
  const net = multiply(t.doM, t.formM);
  const pts = inForm.points.map((p) => local(p, net));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const bbox = [Math.min(...xs) - 50, Math.min(...ys) - 50, Math.max(...xs) + 50, Math.max(...ys) + 50];
  const form = new PdfSurface(null);
  form.path(pts, { ...ink, w: inFormWidth(net) });
  const ref = doc.context.register(doc.context.flateStream(form.ops.join('\n'), {
    Type: 'XObject', Subtype: 'Form', BBox: bbox, Matrix: t.formM.map((v) => +v.toFixed(6)), Resources: {},
  }));
  page.node.setXObject(PDFName.of('Fm1'), ref);
  s.raw(`q ${t.doM.map((v) => +v.toFixed(6)).join(' ')} cm /Fm1 Do Q`);

  // 3. Bezier pipe, with `re` rectangles and a closed polyline for equipment.
  const rg = spec.regions[0];
  const P = (xy) => rg.pt(...xy);
  const b = spec.bezier;
  s.style(ink);
  const [a0, a1, c1, c2, a2, a3] = [P(b.p0), P(b.p1), P(b.c1), P(b.c2), P(b.p2), P(b.p3)];
  s.raw(`${f(a0.x)} ${f(a0.y)} m ${f(a1.x)} ${f(a1.y)} l ${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(a2.x)} ${f(a2.y)} c ${f(a3.x)} ${f(a3.y)} l S`);
  for (const r of spec.rects) s.rect(r.x, r.y, r.width, r.height, { w: 0.8, rgb: pal.wall });
}

function buildRaster(spec) {
  const dpi = spec.raster.dpi;
  const r = new RasterSurface(spec.width, spec.height, dpi);
  drawPage(r, spec);
  return r;
}

async function buildPdf(fixture) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const spec of fixture.pages) {
    const b = spec.box;
    const [mx0, my0, mx1, my1] = b.mediaBox;
    const page = doc.addPage([mx1 - mx0, my1 - my0]);
    page.setMediaBox(mx0, my0, mx1 - mx0, my1 - my0);
    if (b.cropBox) page.setCropBox(b.cropBox[0], b.cropBox[1], b.cropBox[2] - b.cropBox[0], b.cropBox[3] - b.cropBox[1]);
    if (b.rotate) page.setRotation(degrees(b.rotate));
    if (b.userUnit !== 1) page.node.set(PDFName.of('UserUnit'), PDFNumber.of(b.userUnit));
    page.node.setFontDictionary(PDFName.of('F1'), font.ref);

    const s = new PdfSurface(font);
    s.raw(`${pageToUser(b).map((v) => +v.toFixed(6)).join(' ')} cm`);
    if (spec.decoyOutsideCrop) {
      // Content that lies in the media box but outside the crop box, so it must not show.
      s.rect(-120, -120, spec.width + 240, spec.height + 240, { w: 6, rgb: [1, 0, 0] });
      s.dot({ x: -80, y: -80 }, 20, [1, 0, 0]);
    }
    if (spec.raster) {
      const r = buildRaster(spec);
      const image = doc.context.register(doc.context.flateStream(r.px, {
        Type: 'XObject', Subtype: 'Image', Width: r.width, Height: r.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
      }));
      page.node.setXObject(PDFName.of('Im1'), image);
      s.raw(`q ${f(spec.width)} 0 0 ${f(-spec.height)} 0 ${f(spec.height)} cm /Im1 Do Q`);
    } else if (spec.transforms) {
      drawPage(s, { ...spec, routes: [] });
      transformContent(s, spec, doc, page);
    } else {
      drawPage(s, spec);
    }
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(s.ops.join('\n'))));
  }
  return doc.save({ useObjectStreams: false });
}

function encrypt(bytes, password) {
  const dir = mkdtempSync(join(tmpdir(), 'pdfm-'));
  try {
    const src = join(dir, 'in.pdf'), dst = join(dir, 'out.pdf');
    writeFileSync(src, bytes);
    execFileSync('qpdf', ['--static-id', '--static-aes-iv', '--encrypt', password, 'owner-secret', '128', '--use-aes=y', '--', src, dst], { stdio: 'pipe' });
    return readFileSync(dst);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function generate(names = Object.keys(FIXTURES), { outDir = OUT_DIR, log = () => {} } = {}) {
  mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const name of names) {
    const fixture = FIXTURES[name];
    if (!fixture) throw new Error(`Unknown fixture "${name}". Known: ${Object.keys(FIXTURES).join(', ')}`);
    const t0 = Date.now();
    let bytes = await buildPdf(fixture);
    if (fixture.password) {
      try {
        bytes = encrypt(bytes, fixture.password);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        log(`skipped ${name}: qpdf is not installed`);
        continue;
      }
    }
    writeFileSync(join(outDir, fixture.file), bytes);
    written.push(fixture.file);
    log(`${fixture.file}  ${(bytes.length / 1024).toFixed(0)} KB  ${Date.now() - t0} ms`);
  }
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ifMissing = args.includes('--if-missing');
  const names = args.filter((a) => !a.startsWith('--'));
  const wanted = names.length ? names : Object.keys(FIXTURES);
  const missing = wanted.filter((n) => !existsSync(join(OUT_DIR, FIXTURES[n]?.file ?? '?')));
  if (ifMissing && missing.length === 0) process.exit(0);
  const started = Date.now();
  await generate(ifMissing ? missing : wanted, { log: (m) => console.log(m) });
  console.log(`done in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
