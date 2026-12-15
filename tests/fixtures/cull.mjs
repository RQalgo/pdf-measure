// Small PDFs built to catch drawing operations that a culled render might drop or change: many annotations
// with appearance streams, Multiply strokes, a soft mask, repeated inline images under a scaled cm, thick
// strokes (fill-and-stroke, mitres, caps) and clips. Every page has a grid of thin lines for things to land on.
// Made in memory, deterministic, for the viewer's equality tests. Nothing here is a measuring fixture.

import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';

const W = 1190;
const H = 842;

function rng(seed) {
  let s = seed;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** Builds one PDF whose single page runs `content`, with the given resources and annotations. */
async function build({ content, resources = {}, annots = [], seed = 1 }) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ctx = doc.context;
  const page = doc.addPage([W, H]);
  const rand = rng(seed);
  const grid = [];
  for (let x = 20; x < W; x += 40) grid.push(`${x} 0 m ${x} ${H} l S`);
  for (let y = 20; y < H; y += 40) grid.push(`0 ${y} m ${W} ${y} l S`);
  const text = `q 0.6 w 0.3 g 0 G ${grid.join('\n')} Q\n${content(rand)}`;
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(text)));
  const res = { Font: { F1: font.ref }, ...resources(ctx, rand) };
  page.node.set(PDFName.of('Resources'), ctx.obj(res));
  if (annots.length) {
    const list = annots.map((make) => ctx.register(ctx.obj(make(ctx, rand))));
    page.node.set(PDFName.of('Annots'), ctx.obj(list));
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

const form = (ctx, body, bbox, { resources = {}, matrix, group } = {}) => {
  const dict = { Type: 'XObject', Subtype: 'Form', BBox: bbox, Resources: resources };
  if (matrix) dict.Matrix = matrix;
  if (group) dict.Group = group;
  return ctx.register(ctx.stream(body, dict));
};

const at = (rand, margin = 60) => [Math.floor(margin + rand() * (W - 2 * margin - 200)), Math.floor(margin + rand() * (H - 2 * margin - 200))];

const helvetica = (ctx) => ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }));

const stamp = (n) => (ctx, rand) => {
  const [x, y] = at(rand);
  const w = 60 + Math.floor(rand() * 140);
  const h = 40 + Math.floor(rand() * 80);
  const c = `${rand().toFixed(2)} 0 ${rand().toFixed(2)}`;
  const ap = form(ctx, `q ${c} RG 4 w 4 4 ${w - 8} ${h - 8} re S Q q ${c} rg 10 10 ${Math.floor(w / 3)} ${Math.floor(h / 3)} re f Q BT /F1 14 Tf 10 ${Math.floor(h / 2)} Td (Note ${n}) Tj ET`, [0, 0, w, h], { resources: { Font: { F1: helvetica(ctx) } } });
  return { Type: 'Annot', Subtype: 'Stamp', Rect: [x, y, x + w, y + h], AP: { N: ap }, F: 4 };
};

const MULTIPLY = (ctx) => ({ ExtGState: { M: { Type: 'ExtGState', BM: 'Multiply' } } });

/** The pages, by name. Each is built on demand and returned as a Buffer. */
export const CULL_FIXTURES = {
  'many-annotations': () => build({
    content: () => '',
    resources: () => ({}),
    annots: Array.from({ length: 40 }, (_, i) => stamp(i)),
  }),
  'multiply-strokes': () => build({
    content: (rand) => `q /M gs 1 1 0 RG 30 w\n${Array.from({ length: 40 }, () => { const [x, y] = at(rand); return `${x} ${y} m ${x + 300} ${y + 60} l S`; }).join('\n')}\nQ`,
    resources: MULTIPLY,
  }),
  'multiply-strokes-each-in-q': () => build({
    content: (rand) => Array.from({ length: 40 }, () => { const [x, y] = at(rand); return `q /M gs 1 0.8 0 RG 26 w ${x} ${y} m ${x + 260} ${y + 80} l S Q`; }).join('\n'),
    resources: MULTIPLY,
  }),
  'soft-mask-strokes': () => build({
    content: (rand) => `q /SM gs 1 0 0 RG 28 w\n${Array.from({ length: 40 }, () => { const [x, y] = at(rand); return `${x} ${y} m ${x + 280} ${y + 40} l S`; }).join('\n')}\nQ\nq 0 0 1 rg /SM gs 200 200 400 300 re f Q`,
    resources: (ctx) => {
      const mask = form(ctx, '0.5 g 0 0 1190 842 re f 1 g 300 0 300 842 re f', [0, 0, W, H], { group: { S: 'Transparency', CS: 'DeviceGray' } });
      return { ExtGState: { SM: { Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: mask } } } };
    },
  }),
  'inline-images-scaled-cm': () => build({
    content: (rand) => Array.from({ length: 60 }, () => {
      const [x, y] = at(rand);
      const s = 20 + Math.floor(rand() * 40);
      return `q ${s} 0 0 ${s} ${x} ${y} cm BI /W 2 /H 2 /BPC 8 /CS /G /F /AHx ID 00FF FF80> EI Q q ${s * 2} 0 0 ${s} ${x} ${y + 120} cm BI /W 2 /H 2 /BPC 8 /CS /G /F /AHx ID 40C0 C040> EI Q`;
    }).join('\n'),
    resources: () => ({}),
  }),
  'thick-fill-and-stroke': () => build({
    content: (rand) => `1 0 0 RG 0.8 1 0.8 rg 40 w 0 j\n${Array.from({ length: 40 }, () => { const [x, y] = at(rand); return `${x} ${y} 120 80 re B`; }).join('\n')}`,
    resources: () => ({}),
  }),
  'thick-mitres-and-caps': () => build({
    content: (rand) => `0 0 1 RG 24 w 10 M 0 j 2 J\n${Array.from({ length: 60 }, () => { const [x, y] = at(rand); return `${x} ${y} m ${x + 200} ${y + 10} l ${x} ${y + 40} l S`; }).join('\n')}\n1 J 1 j 1 0 0 RG 30 w\n${Array.from({ length: 30 }, () => { const [x, y] = at(rand); return `${x} ${y} m ${x + 60} ${y} l S`; }).join('\n')}`,
    resources: () => ({}),
  }),
  'clip-then-fill': () => build({
    content: (rand) => Array.from({ length: 40 }, () => { const [x, y] = at(rand); return `q ${x} ${y} 150 100 re W f 0 0.5 0 RG 3 w ${x - 20} ${y - 20} m ${x + 170} ${y + 120} l S Q`; }).join('\n'),
    resources: () => ({}),
  }),
};

export const CULL_NAMES = Object.keys(CULL_FIXTURES);
