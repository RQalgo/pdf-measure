// Small geometry helpers shared by the fixture manifest and generator. Plain numbers, no dependencies.

export const MM_PER_PT = 25.4 / 72;
export const PT_PER_MM = 72 / 25.4;

/** Rounds to 0.01 so coordinates are stable and short in the PDF and in the manifest. */
export const r2 = (v) => Math.round(v * 100) / 100;

export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/** Affine matrices as PDF writes them: [a, b, c, d, e, f], x' = a x + c y + e, y' = b x + d y + f. */
export const IDENTITY = [1, 0, 0, 1, 0, 0];
export const translate = (tx, ty) => [1, 0, 0, 1, tx, ty];
export const scaling = (sx, sy = sx) => [sx, 0, 0, sy, 0, 0];
export const rotation = (deg) => {
  const t = (deg * Math.PI) / 180;
  return [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0];
};
/** Matrix product: `multiply(m, n)` applies n first, then m (like writing m · n). */
export function multiply(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
export function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}
export const apply = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

/** Turn (deflection) angle in degrees at b when walking a -> b -> c. 0 = straight on. */
export function deflection(a, b, c) {
  const u = Math.atan2(b.y - a.y, b.x - a.x);
  const v = Math.atan2(c.y - b.y, c.x - b.x);
  let d = Math.abs(((v - u) * 180) / Math.PI);
  if (d > 180) d = 360 - d;
  return d;
}

/** Offsets a polyline sideways by `d` (positive = left of travel in y-down space), with mitred corners. */
export function offsetPolyline(points, d) {
  const out = [];
  const n = points.length;
  const normal = (a, b) => {
    const len = dist(a, b);
    return { x: (-(b.y - a.y) / len) * d, y: ((b.x - a.x) / len) * d };
  };
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      const nm = normal(points[0], points[1]);
      out.push({ x: points[0].x + nm.x, y: points[0].y + nm.y });
    } else if (i === n - 1) {
      const nm = normal(points[n - 2], points[n - 1]);
      out.push({ x: points[n - 1].x + nm.x, y: points[n - 1].y + nm.y });
    } else {
      const n1 = normal(points[i - 1], points[i]);
      const n2 = normal(points[i], points[i + 1]);
      const mx = n1.x + n2.x;
      const my = n1.y + n2.y;
      const k = (2 * (d * d)) / (mx * mx + my * my);
      out.push({ x: points[i].x + mx * k, y: points[i].y + my * k });
    }
  }
  return out;
}

/** Cuts a polyline into dashes: pattern is [dash, gap, ...] in the same units. Returns a list of small polylines. */
export function dashPolyline(points, pattern) {
  const dashes = [];
  let current = null;
  let pi = 0;
  let left = pattern[0];
  let on = true;
  const emit = (p) => {
    if (on) {
      if (!current) current = [p];
      else if (dist(current[current.length - 1], p) > 1e-9) current.push(p);
    }
  };
  emit(points[0]);
  for (let i = 0; i < points.length - 1; i++) {
    let a = points[i];
    const b = points[i + 1];
    let seg = dist(a, b);
    while (seg > left) {
      const t = left / seg;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      emit(p);
      if (on && current) dashes.push(current);
      current = null;
      on = !on;
      pi = (pi + 1) % pattern.length;
      seg -= left;
      a = p;
      left = pattern[pi];
      if (on) current = [p];
    }
    left -= seg;
    emit(b);
  }
  if (on && current && current.length > 1) dashes.push(current);
  return dashes.filter((d) => d.length > 1 && dist(d[0], d[d.length - 1]) > 0.01);
}
