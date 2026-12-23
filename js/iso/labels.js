// Where the point names and lengths go: beside their point or pipe, crossing as little as possible. Pure, and the same
// every time. All numbers are page points, y down; a label is a level box.

/**
 * @typedef {{ left: number, top: number, right: number, bottom: number }} Box
 * @typedef {{ w: number, h: number, at: number[] }} PointLabel  beside the point `at`
 * @typedef {{ w: number, h: number, a: number[], b: number[] }} PipeLabel  beside the pipe from `a` to `b`
 */

const overlapArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** True when the segment from `a` to `b` passes through the inside of the box. */
export function crosses([ax, ay], [bx, by], box) {
  let from = 0;
  let to = 1;
  for (const [p, q] of [[ax - bx, ax - box.left], [bx - ax, box.right - ax], [ay - by, ay - box.top], [by - ay, box.bottom - ay]]) {
    if (p === 0) {
      if (q <= 0) return false;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  return to - from > 1e-6;
}

const boxAt = (x, y, w, h) => ({ left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 });

/** Places to try beside a point, nearest first. */
function aroundPoint({ at: [x, y], w, h }) {
  const out = [];
  for (const gap of [6, 10, 15, 23, 33]) {
    for (const [dx, dy] of [[1, -1], [-1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
      out.push({ box: boxAt(x + dx * (w / 2 + gap * (dy ? 0.6 : 1)), y + dy * (h / 2 + gap * (dx ? 0.6 : 1)), w, h), far: gap });
    }
  }
  return out;
}

/** Places to try beside a pipe: along both sides, the middle first. */
function besidePipe({ a, b, w, h }) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const normal = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  // Upright pipes are labelled on the right first, sloping ones above.
  const first = Math.abs(normal[1]) < 1e-6 ? Math.sign(normal[0]) : -Math.sign(normal[1]);
  const reach = (Math.abs(normal[0]) * w + Math.abs(normal[1]) * h) / 2;
  const out = [];
  for (const gap of [1.5, 5, 10, 18]) {
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.08, 0.92]) {
      for (const side of [first, -first]) {
        const d = side * (reach + gap);
        out.push({ box: boxAt(a[0] + (b[0] - a[0]) * t + normal[0] * d, a[1] + (b[1] - a[1]) * t + normal[1] * d, w, h), far: gap + Math.abs(t - 0.5) * 8 });
      }
    }
  }
  // For a pipe too crowded to be labelled beside itself (short, in a corner, by a tank): beyond its ends, on its line and
  // beside it, and further off. These cost more than every place above that is free.
  const along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const half = (Math.abs(along[0]) * w + Math.abs(along[1]) * h) / 2;
  for (const past of [2, 10, 20, 32]) {
    for (const [end, way] of [[a, -1], [b, 1]]) {
      for (const d of [0, first * (reach + 2), -first * (reach + 2)]) {
        const d2 = way * (half + past);
        out.push({ box: boxAt(end[0] + along[0] * d2 + normal[0] * d, end[1] + along[1] * d2 + normal[1] * d, w, h), far: 22 + past + (d ? 1 : 0) });
      }
    }
  }
  for (const gap of [26, 36, 48]) {
    for (const t of [0.5, 0.2, 0.8]) {
      for (const side of [first, -first]) {
        const d = side * (reach + gap);
        out.push({ box: boxAt(a[0] + (b[0] - a[0]) * t + normal[0] * d, a[1] + (b[1] - a[1]) * t + normal[1] * d, w, h), far: 22 + gap });
      }
    }
  }
  return out;
}

/**
 * Place the labels in the order given (names first, then lengths). Those with a `fixed` box, moved there by hand, are
 * where they are before any other is placed.
 * @param {((PointLabel|PipeLabel) & { fixed?: Box })[]} labels
 * @param {{ segments: number[][][], boxes: Box[], area: Box }} around pipes, symbols, and where labels may go
 * @returns {{ box: Box, clear: boolean }[]} `clear` is false when no place was free
 */
export function placeLabels(labels, { segments, boxes, area }) {
  const taken = labels.filter((l) => l.fixed).map((l) => l.fixed);
  // The box of each segment: most are nowhere near a label, and this says so without the exact test.
  const reach = segments.map(([p, q]) => ({
    p, q, left: Math.min(p[0], q[0]), right: Math.max(p[0], q[0]), top: Math.min(p[1], q[1]), bottom: Math.max(p[1], q[1]),
  }));
  return labels.map((label) => {
    if (label.fixed) return { box: label.fixed, clear: true };
    let best = null;
    for (const { box, far } of label.at ? aroundPoint(label) : besidePipe(label)) {
      // A place costs at least how far off it is.
      if (best && far >= best.cost - 1e-9) continue;
      const outside = label.w * label.h - overlapArea(box, area);
      let hits = 0;
      for (const s of reach) {
        if (s.right >= box.left && s.left <= box.right && s.bottom >= box.top && s.top <= box.bottom && crosses(s.p, s.q, box)) hits += 1;
      }
      let covered = 0;
      for (const other of boxes) covered += overlapArea(box, other);
      let onLabel = 0;
      // A little air between labels, so two lengths don't read as one.
      for (const other of taken) onLabel += overlapArea(box, { left: other.left - 3, right: other.right + 3, top: other.top - 1, bottom: other.bottom + 1 });
      const clash = (outside > 0.5 ? 1e6 + outside * 100 : 0) + (onLabel > 0.5 ? 2000 + onLabel * 10 : 0) + hits * 500 + (covered > 0.5 ? 300 + covered : 0);
      const cost = clash + far;
      if (!best || cost < best.cost - 1e-9) best = { box, cost, clear: clash === 0 };
    }
    taken.push(best.box);
    return { box: best.box, clear: best.clear };
  });
}
