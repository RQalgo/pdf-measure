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

/** True when the two boxes share more than an edge. */
const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** A little air between labels, so two lengths don't read as one. */
const aired = (box) => ({ left: box.left - 3, right: box.right + 3, top: box.top - 1, bottom: box.bottom + 1 });

/** The box round all the places of a label. */
function spanOf(places) {
  const span = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const { box } of places) {
    span.left = Math.min(span.left, box.left);
    span.right = Math.max(span.right, box.right);
    span.top = Math.min(span.top, box.top);
    span.bottom = Math.max(span.bottom, box.bottom);
  }
  return span;
}

/**
 * Place the labels in the order given (names first, then lengths). Those with a `fixed` box, moved there by hand, are
 * where they are before any other is placed.
 *
 * This is the largest part of drawing a big sheet, so each label looks only at what is near its places, and a place is
 * given up as soon as what is summed of its cost can't beat the best one. The sums are of the same numbers in the same
 * order as without that, so the outcome is the same to the last digit.
 * @param {((PointLabel|PipeLabel) & { fixed?: Box })[]} labels
 * @param {{ segments: number[][][], boxes: Box[], area: Box }} around pipes, symbols, and where labels may go
 * @returns {{ box: Box, clear: boolean }[]} `clear` is false when no place was free
 */
export function placeLabels(labels, { segments, boxes, area }) {
  const taken = labels.filter((l) => l.fixed).map((l) => aired(l.fixed));
  // The box of each segment: most are nowhere near a label, and this says so without the exact test.
  const reach = segments.map(([p, q]) => ({
    p, q, left: Math.min(p[0], q[0]), right: Math.max(p[0], q[0]), top: Math.min(p[1], q[1]), bottom: Math.max(p[1], q[1]),
  }));
  const touches = (s, box) => s.right >= box.left && s.left <= box.right && s.bottom >= box.top && s.top <= box.bottom;
  return labels.map((label) => {
    if (label.fixed) return { box: label.fixed, clear: true };
    const places = label.at ? aroundPoint(label) : besidePipe(label);
    const span = spanOf(places);
    const lines = reach.filter((s) => touches(s, span));
    const symbols = boxes.filter((b) => meet(b, span));
    const words = taken.filter((b) => meet(b, span));
    let best = null;
    for (const { box, far } of places) {
      // A place costs at least how far off it is.
      if (best && far >= best.cost - 1e-9) continue;
      // What a place may cost at most and still be taken; every part of the cost only adds.
      const most = best ? best.cost : Infinity;
      const outside = label.w * label.h - overlapArea(box, area);
      const outsideCost = outside > 0.5 ? 1e6 + outside * 100 : 0;
      if (outsideCost + far > most) continue;
      let onLabel = 0;
      for (const other of words) onLabel += overlapArea(box, other);
      const labelCost = onLabel > 0.5 ? 2000 + onLabel * 10 : 0;
      if (outsideCost + labelCost + far > most) continue;
      let covered = 0;
      for (const other of symbols) covered += overlapArea(box, other);
      const coveredCost = covered > 0.5 ? 300 + covered : 0;
      const known = outsideCost + labelCost + coveredCost + far;
      if (known > most) continue;
      let hits = 0;
      for (let k = 0; k < lines.length && known + hits * 500 <= most; k++) {
        if (touches(lines[k], box) && crosses(lines[k].p, lines[k].q, box)) hits += 1;
      }
      const clash = outsideCost + labelCost + hits * 500 + coveredCost;
      const cost = clash + far;
      if (!best || cost < best.cost - 1e-9) best = { box, cost, clear: clash === 0 };
    }
    taken.push(aired(best.box));
    return { box: best.box, clear: best.clear };
  });
}
