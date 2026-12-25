// Invented pipework for the auto-trace tests: lines with a look, as pdf/lines.js reads them, and the same as a picture.

const BLUE = '#0050d0';
const BLACK = '#000000';

/** Collects lines. Every `add` draws a polyline; `dashes` breaks it into separate pieces, as CAD programs plot them. */
export function createSheet(width = 600, height = 400) {
  const seg = [], style = [], shape = [], styles = [];
  let shapes = 0;
  const look = (color, pen, kind, dashed) => {
    const at = styles.findIndex((s) => s.color === color && s.width === pen && s.kind === kind && s.dashed === dashed);
    return at >= 0 ? at : styles.push({ kind, color, width: pen, dashed }) - 1;
  };
  const piece = (a, b, s) => {
    seg.push(a[0], a[1], b[0], b[1]);
    style.push(s);
    shape.push(shapes);
  };
  const sheet = {
    width, height,
    add(points, { color = BLUE, pen = 0.7, dashes = null, dashed = false } = {}) {
      const s = look(color, pen, 'stroke', dashed);
      shapes += 1;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (!dashes) {
          piece(a, b, s);
          continue;
        }
        // The pattern starts anew at every corner and the last dash is cut there.
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const at = (t) => [a[0] + ((b[0] - a[0]) * t) / l, a[1] + ((b[1] - a[1]) * t) / l];
        for (let t = 0, k = 0; t < l; k += 1) {
          const n = dashes[k % dashes.length];
          if (k % 2 === 0) {
            shapes += 1;
            piece(at(t), at(Math.min(t + n, l)), s);
          }
          t += n;
        }
      }
      return sheet;
    },
    /** A pipe as two walls with closed ends. */
    walls(a, b, wide, opts) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = (-(b[1] - a[1]) / l) * (wide / 2), ny = ((b[0] - a[0]) / l) * (wide / 2);
      return sheet.add([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]], opts);
    },
    /** A filled shape. */
    fill(points, color) {
      const s = look(color, 0, 'fill', false);
      shapes += 1;
      points.forEach((a, i) => piece(a, points[(i + 1) % points.length], s));
      return sheet;
    },
    /** A pipe as 3D programs draw it: two pale halves, a darker line along each side and, unless `middle` is off, one along its middle. */
    body(a, b, wide, { body, outline, pen = 0.5, middle = true, dashes = null }) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = (-(b[1] - a[1]) / l) * (wide / 2), ny = ((b[0] - a[0]) / l) * (wide / 2);
      for (const side of [1, -1]) {
        const A = [a[0] + side * nx, a[1] + side * ny], B = [b[0] + side * nx, b[1] + side * ny];
        sheet.fill([a, b, B, A], body).add([A, B], { color: outline, pen, dashes });
      }
      return middle ? sheet.add([a, b], { color: outline, pen: pen / 2 }) : sheet;
    },
    /** The bend between two such pipes, from (cx + r, cy) to (cx, cy + r) turned by quarters. */
    bend(cx, cy, r, wide, { body, outline, pen = 0.5, middle = true }, quarter = 0) {
      const arc = (radius) => Array.from({ length: 9 }, (_, i) => {
        const t = (quarter + i / 8) * (Math.PI / 2);
        return [cx + radius * Math.cos(t), cy + radius * Math.sin(t)];
      });
      const inner = arc(r - wide / 2), outer = arc(r + wide / 2);
      sheet.fill([...inner, ...outer.reverse()], body).add(inner, { color: outline, pen }).add(outer, { color: outline, pen });
      return middle ? sheet.add(arc(r), { color: outline, pen: pen / 2 }) : sheet;
    },
    /** A round valve or a pipe seen from above. */
    disc(x, y, r, { body, outline, pen = 0.5 }) {
      const ring = Array.from({ length: 24 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 12), y + r * Math.sin((i * Math.PI) / 12)]);
      return sheet.fill(ring, body).add([...ring, ring[0]], { color: outline, pen });
    },
    /** A gate valve: two triangles point to point. */
    valve(x, y, size = 10, opts = {}, upright = false) {
      const p = (dx, dy) => (upright ? [x + dy, y + dx] : [x + dx, y + dy]);
      const h = size / 2, w = size / 3;
      return sheet.add([p(-h, -w), p(0, 0), p(-h, w), p(-h, -w)], opts).add([p(h, -w), p(0, 0), p(h, w), p(h, -w)], opts);
    },
    box(x, y, side, opts = { color: BLACK, pen: 0.3 }) {
      const h = side / 2;
      return sheet.add([[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]], opts);
    },
    drawing: () => ({ seg: Float32Array.from(seg), style: Uint16Array.from(style), shape: Int32Array.from(shape), styles, width, height }),

    /** A square of the sheet as pixels; `scale` pixels per point. Lines get soft edges, like those a browser draws. */
    picture(x0, y0, size, scale) {
      const n = Math.round(size * scale);
      const data = new Uint8ClampedArray(4 * n * n).fill(255);
      for (let i = 0; i < style.length; i++) {
        const { color, width: pen } = styles[style[i]];
        const rgb = [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16));
        const [ax, ay, bx, by] = seg.slice(4 * i, 4 * i + 4).map((v, k) => (v - (k % 2 ? y0 : x0)) * scale);
        const half = Math.max(0.5, (pen * scale) / 2);
        const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
        for (let py = Math.max(0, Math.floor(Math.min(ay, by) - half - 1)); py <= Math.min(n - 1, Math.max(ay, by) + half + 1); py++) {
          for (let px = Math.max(0, Math.floor(Math.min(ax, bx) - half - 1)); px <= Math.min(n - 1, Math.max(ax, bx) + half + 1); px++) {
            const cx = px + 0.5, cy = py + 0.5;
            const t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * (bx - ax) + (cy - ay) * (by - ay)) / l2)) : 0;
            const cover = Math.max(0, Math.min(1, half + 0.5 - Math.hypot(cx - ax - t * (bx - ax), cy - ay - t * (by - ay))));
            if (!cover) continue;
            const o = 4 * (py * n + px);
            for (let k = 0; k < 3; k++) data[o + k] = data[o + k] * (1 - cover) + rgb[k] * cover;
          }
        }
      }
      return { data, width: n, height: n };
    },
  };
  return sheet;
}

export { BLUE, BLACK };
