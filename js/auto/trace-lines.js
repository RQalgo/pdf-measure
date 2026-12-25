// Auto-trace methods 1 and 2: from a click to routes, on the lines of the drawing. Pure.

import { distanceTo, inkOf, isChromatic, looksAt } from './ink.js';
import { joinPieces, withoutSymbols } from './joints.js';
import { judgeByReach, judgeByTouch, mindDashes } from './judges.js';
import { buildNetwork, clickedPart, routesOf } from './network.js';
import { pipesOf } from './pipes.js';
import { placesOf } from './places.js';

const MAX_KINDS = 3; // colours tried where several lie at the click
const SAME_SPOT_PT = 4;
const WORTH_PT = 10;

/**
 * The pipe that was clicked and all others of its kind. Where pipes of several colours are within reach (hatching over a pipe, two
 * services side by side) it is the one the click is in or nearest to; of two coloured ones that it is in, the narrower.
 */
export function pipesAt(drawing, at, radius, exact) {
  let best = null, bestCost = Infinity;
  const looks = looksAt(drawing, at, radius + 4);
  const coloured = looks.filter((l) => isChromatic(l.color));
  for (const look of (coloured.length ? coloured : looks).slice(0, MAX_KINDS)) {
    const ink = inkOf(drawing, look, exact);
    const found = withoutSymbols(pipesOf(ink.lines), at, exact?.corner);
    for (const p of found.pipes) {
      const d = distanceTo(at, p.x0, p.y0, p.x1, p.y1) - p.width / 2;
      const cost = costOf(p, d, look);
      if (d <= radius && cost < bestCost) {
        bestCost = cost;
        best = { look, ink, ...found };
      }
    }
  }
  return best;
}

/** How little a click at distance `d` from pipe p speaks for it. Below 0.5 the click is in or on the pipe. */
function costOf(p, d, look) {
  const walls = p.form === 'walls';
  if (d > 0) return 0.5 + d;
  // Hatching over a coloured pipe is single lines. Among greys the heavier line is the pipe: a thin wall may stand round it.
  if (isChromatic(look.color)) return walls ? 0.001 * p.width : 0.2 - 0.01 * Math.min(p.width, 5);
  return 0.3 - 0.05 * Math.min(look.width, 4) + (walls ? 0 : 0.02);
}

/**
 * @param {import('../pdf/lines.js').StyledLines & { width: number, height: number, places?: object[] }} drawing
 * @param {{ x: number, y: number }} at
 * @param {{ method: 'reach'|'touch', bold: boolean, radius: number, exact?: object }} opts `radius`: how far from a line a click may be, in
 *   points; `exact`: how exact the lines are (ink.js), for lines read from a picture
 * @returns {{ routes: { x: number, y: number }[][], doubts: { x: number, y: number }[], left: number }} `left`: pieces not turned into
 *   routes because there were too many
 */
export function traceLines(drawing, at, { method, bold, radius, exact }) {
  const nothing = { routes: [], doubts: [], left: 0 };
  const found = pipesAt(drawing, at, radius, exact);
  if (!found) return nothing;
  const { ink, pipes, look } = found;
  drawing.places ??= placesOf(drawing);
  const judge = mindDashes(pipes, isChromatic(look.color), method === 'touch' ? judgeByTouch(pipes, ink) : judgeByReach(pipes));
  const { links, doubts, stops } = joinPieces(pipes, { judge, bold, places: drawing.places, ink });
  const net = buildNetwork(pipes, links, stops);
  const widest = pipes.reduce((w, p) => Math.max(w, p.width), 0);
  const part = clickedPart(net, at, radius + widest / 2 + 0.5);
  if (!part) return nothing;
  const { routes, left } = routesOf(net, part);
  const mine = new Set(part.edges.map((i) => net.edges[i].pipe));
  const spots = [];
  for (const d of doubts) {
    // Only where the trace could have gone on to something new that is more than a scrap of a symbol.
    if (mine.has(d.a) === mine.has(d.b) || pipes[mine.has(d.a) ? d.b : d.a].length < WORTH_PT) continue;
    if (!spots.some((s) => Math.hypot(s.x - d.at.x, s.y - d.at.y) < SAME_SPOT_PT)) spots.push(d.at);
  }
  return { routes, doubts: spots, left };
}
