// Auto-trace: finds pieces of pipe near a point. Pure.

/**
 * @param {{ x0: number, y0: number, x1: number, y1: number, length: number }[]} items
 * @returns {(x: number, y: number, r: number) => Set<number>} the numbers of the items that may lie within `r` of a point
 */
export function createGrid(items, cell = 32) {
  const grid = new Map();
  items.forEach((p, i) => {
    const steps = Math.max(1, Math.ceil((2 * p.length) / cell));
    let last = '';
    for (let s = 0; s <= steps; s++) {
      const k = `${Math.floor((p.x0 + ((p.x1 - p.x0) * s) / steps) / cell)},${Math.floor((p.y0 + ((p.y1 - p.y0) * s) / steps) / cell)}`;
      if (k === last) continue;
      last = k;
      const list = grid.get(k);
      if (list) list.push(i);
      else grid.set(k, [i]);
    }
  });
  return (x, y, r) => {
    const out = new Set();
    for (let gx = Math.floor((x - r) / cell); gx <= Math.floor((x + r) / cell); gx++) {
      for (let gy = Math.floor((y - r) / cell); gy <= Math.floor((y + r) / cell); gy++) for (const i of grid.get(`${gx},${gy}`) ?? []) out.add(i);
    }
    return out;
  };
}
