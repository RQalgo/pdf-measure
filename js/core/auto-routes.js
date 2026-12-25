// Lines found by auto-trace -> routes of the page. Pure.

import { createRoute, createRoutePt } from './model.js';
import { nextColor, nextName } from './palette.js';

const SAME_PT = 1.5; // closer than this to a route all along is on that route
const STEP_PT = 5;

function distanceToRoute(p, points) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}

/** Does a line run along routes that are there already, from its start to its end? */
export function isCovered(points, routes) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP_PT));
    for (let k = 0; k <= steps; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
      if (!routes.some((r) => distanceToRoute(p, r.points) <= SAME_PT)) return false;
    }
  }
  return true;
}

/**
 * New routes for the found lines, named and coloured after those of the file. Lines that routes of the page already cover are left out, so
 * that no pipe is measured twice.
 * @param {{ x: number, y: number }[][]} lines the main one first
 * @param {{ routes: any[], activeScaleId: string|null }} page
 * @param {{ routes: { name: string, color: string }[] }} file every route of the file (`fileRoutes`)
 * @returns {{ routes: import('./model.js').Route[], covered: number }}
 */
export function routesFromLines(lines, page, file) {
  const names = { routes: [...file.routes] };
  const routes = [];
  let covered = 0;
  for (const line of lines) {
    if (line.length < 2) continue;
    if (isCovered(line, page.routes)) {
      covered += 1;
      continue;
    }
    const route = createRoute({
      name: nextName(names), color: nextColor(names), scaleId: page.activeScaleId, points: line.map((p) => createRoutePt({ x: p.x, y: p.y })),
    });
    names.routes.push(route);
    routes.push(route);
  }
  return { routes, covered };
}
