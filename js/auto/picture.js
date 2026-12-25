// Auto-trace method 3: reads the pipes from the picture of the page, so it also works on scans. The picture comes in tiles. In each,
// what has the clicked colour is thinned to lines one pixel wide, and these become straight segments with a thickness, in page points.
// From there on it goes like the other methods. Pure: works on plain pixel arrays.

const GREY = 40; // of 255: less spread between red, green and blue than this is no colour
const HUE_NEAR = 12; // degrees
const DARK_NEAR = 70;
const MAX_THICK_PT = 9; // half of the widest filled pipe; what is thicker is an area
const COVER_PT = 3; // lines and letters no thicker than this may lie over a pipe
const MIN_PIECE_PX = 3;
const BEND_PX = 0.9;

const spread = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
function hue(r, g, b) {
  const max = Math.max(r, g, b), c = max - Math.min(r, g, b);
  if (!c) return 0;
  const h = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return h * 60;
}
const hex = (r, g, b) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/**
 * The colour that was clicked: the strongest one near the pointer, a real colour before black. Null on empty paper.
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} image RGBA
 */
export function colorAt(image, x, y, reach) {
  let best = null, bestScore = 0;
  for (let py = Math.max(0, Math.floor(y - reach)); py <= Math.min(image.height - 1, y + reach); py++) {
    for (let px = Math.max(0, Math.floor(x - reach)); px <= Math.min(image.width - 1, x + reach); px++) {
      const d = Math.hypot(px - x, py - y);
      if (d > reach) continue;
      const o = 4 * (py * image.width + px);
      const r = image.data[o], g = image.data[o + 1], b = image.data[o + 2];
      const c = spread(r, g, b);
      const strength = c >= GREY * 2 ? 1 + c / 255 : (255 - Math.max(r, g, b)) / 255;
      const score = strength * (1 - (0.5 * d) / reach);
      if (strength > 0.25 && score > bestScore) {
        bestScore = score;
        best = hex(r, g, b);
      }
    }
  }
  return best;
}

/**
 * Marks the pixels that have a colour. Edges of lines are blends with the paper: the same hue, only paler. `share` says how much of each
 * pixel is ink, of 255, also for the palest edges.
 */
function maskOf({ data, width, height }, color, scale) {
  const R = parseInt(color.slice(1, 3), 16), G = parseInt(color.slice(3, 5), 16), B = parseInt(color.slice(5, 7), 16);
  const c0 = spread(R, G, B), h0 = hue(R, G, B), v0 = Math.max(R, G, B);
  const mask = new Uint8Array(width * height);
  const share = new Uint8Array(width * height);
  const coloured = c0 >= GREY * 2;
  const other = coloured ? new Uint8Array(width * height) : null; // other ink, which may hide the pipe
  for (let i = 0, o = 0; i < mask.length; i++, o += 4) {
    const r = data[o], g = data[o + 1], b = data[o + 2];
    if (r > 250 && g > 250 && b > 250) continue;
    const c = spread(r, g, b);
    if (coloured) {
      const dh = Math.abs(hue(r, g, b) - h0);
      if (Math.min(dh, 360 - dh) <= HUE_NEAR) share[i] = Math.min(255, (255 * c) / c0);
      if (share[i] >= 0.42 * 255) mask[i] = 1;
      else if (Math.max(r, g, b) < 200 || c > GREY) other[i] = 1;
    } else if (c < GREY) {
      share[i] = Math.min(255, (255 * (255 - Math.max(r, g, b))) / (255 - v0));
      if (Math.max(r, g, b) <= Math.max(v0 + DARK_NEAR, 120)) mask[i] = 1;
    }
  }
  if (other) uncover(mask, share, other, width, height, Math.round(COVER_PT * scale));
  return { mask, share };
}

/** Marks the pixels of thin other lines that lie over the pipe: a short run of them with the pipe's colour at both ends. */
function uncover(mask, share, other, w, h, longest) {
  const found = [];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const step = dy * w + dx;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      let n = 1;
      for (; n <= longest; n++) {
        const px = x + dx * n, py = y + dy * n;
        if (px >= w || py >= h || py < 0) { n = 0; break; }
        if (!other[i + step * n]) break;
      }
      if (n > 1 && n <= longest && mask[i + step * n]) for (let k = 1; k < n; k++) found.push(i + step * k);
    }
  }
  for (const i of found) {
    mask[i] = 1;
    share[i] = 255;
  }
}

/** Distance of every marked pixel to the nearest unmarked one, in pixels (3-4 chamfer). */
function depthOf(mask, w, h) {
  const d = new Uint16Array(w * h);
  const FAR = 60000;
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? FAR : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? FAR : d[y * w + x]); // a pipe that leaves the tile isn't thinner there
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  return d;
}

/** Zhang and Suen's thinning, on the marked pixels only. The border row and column are left alone. */
function thin(mask, w, h) {
  let live = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (mask[y * w + x]) live.push(y * w + x);
  for (let changed = true; changed;) {
    changed = false;
    for (const odd of [0, 1]) {
      const gone = [];
      for (const i of live) {
        const p2 = mask[i - w], p3 = mask[i - w + 1], p4 = mask[i + 1], p5 = mask[i + w + 1];
        const p6 = mask[i + w], p7 = mask[i + w - 1], p8 = mask[i - 1], p9 = mask[i - w - 1];
        const n = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (n < 2 || n > 6) continue;
        const turns = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
        if (turns !== 1) continue;
        if (odd ? p2 * p4 * p8 || p2 * p6 * p8 : p2 * p4 * p6 || p4 * p6 * p8) continue;
        gone.push(i);
      }
      if (!gone.length) continue;
      changed = true;
      for (const i of gone) mask[i] = 0;
      live = live.filter((i) => mask[i]);
    }
  }
  return live;
}

/**
 * The lines of one colour in a tile.
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} image RGBA
 * @param {{ color: string, scale: number, x: number, y: number }} opts `scale`: pixels per point; `x`, `y`: page point of the tile's corner
 * @returns {{ lines: number[], ink: (x: number, y: number) => boolean }} `lines`: x1, y1, x2, y2, thickness, five numbers per segment, in
 *   points; `ink`: is there ink of this colour at a page point of this tile?
 */
export function linesInPicture(image, { color, scale, x: ox, y: oy }) {
  const { width: w, height: h } = image;
  const { mask, share } = maskOf(image, color, scale);
  const depth = depthOf(mask, w, h);
  const deepest = 3 * MAX_THICK_PT * scale;
  for (let i = 0; i < mask.length; i++) if (depth[i] > deepest) mask[i] = 0;
  const whole = mask.slice();
  const pixels = thin(mask, w, h);
  const around = [-w, 1, w, -1, -w + 1, w + 1, w - 1, -w - 1];
  /** Next pixels of the skeleton; a diagonal one only when no straight step leads there. */
  const nextTo = (i) => {
    const out = [];
    for (let k = 0; k < 4; k++) if (mask[i + around[k]]) out.push(i + around[k]);
    for (let k = 4; k < 8; k++) {
      const j = i + around[k];
      if (!mask[j]) continue;
      const dx = Math.abs(around[k]) === w + 1 ? Math.sign(around[k]) : -Math.sign(around[k]);
      if (mask[i + dx] || mask[j - dx]) continue;
      out.push(j);
    }
    return out;
  };
  const inner = (i) => {
    const x = i % w, y = (i - x) / w;
    return x > 0 && y > 0 && x < w - 1 && y < h - 1;
  };
  const degree = new Map();
  for (const i of pixels) degree.set(i, nextTo(i).filter(inner).length);
  const passed = new Set();
  const out = [];
  const chain = (start, second) => {
    const path = [start, second];
    let before = start, at = second;
    while (degree.get(at) === 2) {
      const next = nextTo(at).filter(inner).find((j) => j !== before);
      if (next === undefined || next === start) break;
      path.push(next);
      before = at;
      at = next;
    }
    return path;
  };
  const step = (a, b) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
  const walk = (i) => {
    for (const j of nextTo(i).filter(inner)) {
      if (passed.has(step(i, j))) continue;
      const path = chain(i, j);
      for (let k = 1; k < path.length; k++) passed.add(step(path[k - 1], path[k]));
      emit(path);
    }
  };
  function emit(path) {
    const pts = path.map((i) => ({ x: i % w, y: Math.floor(i / w) }));
    const cuts = [0, pts.length - 1];
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [lo, hi] = stack.pop();
      const a = pts[lo], b = pts[hi];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      let worst = -1, off = BEND_PX;
      for (let k = lo + 1; k < hi; k++) {
        const p = pts[k];
        const d = l ? Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l : Math.hypot(p.x - a.x, p.y - a.y);
        if (d > off) [off, worst] = [d, k];
      }
      if (worst < 0) continue;
      cuts.push(worst);
      stack.push([lo, worst], [worst, hi]);
    }
    cuts.sort((a, b) => a - b);
    for (let k = 1; k < cuts.length; k++) fit(pts.slice(cuts[k - 1], cuts[k] + 1));
  }
  /** How thick the ink is: the run of pixels up and down through the middle of a flat line (left and right of a steep one), seen square on. */
  function thickness(core, ux, uy) {
    const flat = Math.abs(ux) > Math.abs(uy);
    const step = flat ? w : 1;
    const found = [];
    const every = Math.max(1, Math.floor(core.length / 15));
    for (let k = every >> 1; k < core.length; k += every) {
      const at = core[k].y * w + core[k].x;
      const room = flat ? [core[k].y, h - 1 - core[k].y] : [core[k].x, w - 1 - core[k].x];
      let n = share[at];
      for (const [dir, far] of [[-step, room[0]], [step, room[1]]]) {
        // Up to and with the pale pixel at the edge.
        for (let t = 1; t <= Math.min(far, deepest); t++) {
          n += share[at + dir * t];
          if (!whole[at + dir * t]) break;
        }
      }
      // Beside another pipe the run goes on into that one; the depth of the ink says so.
      found.push(Math.min((n / 255) * Math.max(Math.abs(ux), Math.abs(uy)), (2 * depth[at]) / 3 + 1.5));
    }
    return found.sort((a, b) => a - b)[found.length >> 1];
  }
  /** The straight line that lies best through a run of pixels. */
  function fit(pts) {
    if (pts.length < MIN_PIECE_PX) return;
    // Near the ends of a run other lines pull the skeleton aside.
    const trim = Math.min(Math.floor(pts.length / 4), 12);
    const core = pts.slice(trim, pts.length - trim);
    const mx = core.reduce((s, p) => s + p.x, 0) / core.length, my = core.reduce((s, p) => s + p.y, 0) / core.length;
    let xx = 0, xy = 0, yy = 0;
    for (const p of core) {
      xx += (p.x - mx) ** 2;
      xy += (p.x - mx) * (p.y - my);
      yy += (p.y - my) ** 2;
    }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const thick = thickness(core, ux, uy);
    const ts = [pts[0], pts.at(-1)].map((p) => (p.x - mx) * ux + (p.y - my) * uy);
    // A thinned line is shorter than the drawn one by half its thickness at a free end.
    const [lo, hi] = ts[0] < ts[1] ? ts : [ts[1], ts[0]];
    const free = [pts[0], pts.at(-1)].map((p) => degree.get(p.y * w + p.x) === 1);
    const grow = thick / 2;
    const a = lo - ((ts[0] < ts[1] ? free[0] : free[1]) ? grow : 0), b = hi + ((ts[0] < ts[1] ? free[1] : free[0]) ? grow : 0);
    const at = (t) => [ox + (mx + ux * t + 0.5) / scale, oy + (my + uy * t + 0.5) / scale];
    out.push(...at(a), ...at(b), thick / scale);
  }
  for (const i of pixels) if (degree.get(i) !== 2) walk(i);
  for (const i of pixels) walk(i); // closed rings
  const ink = (x, y) => {
    const px = Math.floor((x - ox) * scale), py = Math.floor((y - oy) * scale);
    return px >= 0 && py >= 0 && px < w && py < h && whole[py * w + px] === 1;
  };
  return { lines: out, ink };
}

/** Segments of all tiles so far as a drawing, for the steps the line methods use too. */
export function drawingOf(pieces, color, width, height) {
  const n = pieces.length / 5;
  const seg = new Float32Array(4 * n), style = new Uint16Array(n), shape = new Int32Array(n);
  const styles = [];
  const numbers = new Map();
  for (let i = 0; i < n; i++) {
    seg.set(pieces.slice(5 * i, 5 * i + 4), 4 * i);
    const pen = Math.round(pieces[5 * i + 4] * 20) / 20;
    if (!numbers.has(pen)) numbers.set(pen, styles.push({ kind: 'stroke', color, width: pen, dashed: false }) - 1);
    style[i] = numbers.get(pen);
  }
  return { seg, style, shape, styles, width, height };
}
