// Auto-trace methods 1 and 2: from a click to routes, on the lines of the drawing. Pure.

import { bodiesOf } from './bodies.js';
import { gapsOf } from './gaps.js';
import { distanceTo, inkOf, isChromatic, looksAt } from './ink.js';
import { joinPieces, withoutSymbols } from './joints.js';
import { judgeByReach, judgeByTouch, mindDashes, mindPaper } from './judges.js';
import { buildNetwork, clickedPart, routesOf } from './network.js';
import { pipesOf, pipesOfBodies } from './pipes.js';
import { placesOf } from './places.js';
import { MAX_WIDTH_PT, SAME_PEN } from './walls.js';

const MAX_KINDS = 3; // colours tried where several lie at the click
const SAME_SPOT_PT = 4;
const WORTH_PT = 10;
const SCRAP_PT = 12;
const NEXT_PT = 12; // from a fitting that was clicked to its pipe

/**
 * The pipe that was clicked and all others of its kind. Where pipes of several colours are within reach (hatching over a pipe, two
 * services side by side) it is the one the click is in or nearest to; of two coloured ones that it is in, the narrower.
 */
export function pipesAt(drawing, at, radius, { exact, mmPerPt } = {}) {
  let best = null, bestCost = Infinity, least = 0;
  /** Tries the kinds of line within reach; `inside`: only a pipe of two walls with the click between them will do. */
  const look = (reach, inside) => {
    const looks = looksAt(drawing, at, reach);
    const coloured = looks.filter((l) => isChromatic(l.color));
    for (const kind of (coloured.length ? coloured : looks).slice(0, MAX_KINDS)) {
      const ink = inkOf(drawing, kind, exact);
      const found = withoutSymbols(pipesOf(ink.lines, { at, radius, mmPerPt, rough: exact?.touch }), at, exact?.corner);
      for (const p of found.pipes) {
        const d = distanceTo(at, p.x0, p.y0, p.x1, p.y1) - p.width / 2;
        const cost = costOf(p, d, kind);
        if (d > (inside ? 0 : radius) || (inside && (p.form !== 'walls' || kind.width < least)) || cost >= bestCost) continue;
        bestCost = cost;
        best = { look: kind, ink, clicked: p, ...found };
      }
    }
  };
  look(radius + 4, false);
  // In the middle of a wide pipe there may be nothing, or only a bit of lettering or a thin line of the building.
  if (best?.clicked.form === 'walls') return best;
  if (best && best.clicked.length >= SCRAP_PT) least = SAME_PEN * best.look.width;
  look(MAX_WIDTH_PT / 2 + 1, true);
  return best;
}

/** The pipe with a body that was clicked, and all others with a body and outline in the same colours. Null when there is no body there. */
function bodiesAt(drawing, at, radius) {
  drawing.bodies ??= bodiesOf(drawing);
  const { strips, colorAt, outlinesOf } = drawing.bodies;
  let hit = null, best = -Infinity;
  for (const s of strips) {
    if (!isChromatic(s.color)) continue;
    const d = Math.max(0, distanceTo(at, s.x0, s.y0, s.x1, s.y1) - s.width / 2 - 0.05);
    const length = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
    if (d > radius || (d > 0 && length < 3 * s.width)) continue;
    // The longest of those that the click is in, or else the nearest.
    const score = d ? -d : length;
    if (score > best) [hit, best] = [s, score];
  }
  if (!hit) {
    // On a fitting: the pipe next to it.
    const color = colorAt(at.x, at.y);
    let nearest = NEXT_PT;
    for (const s of strips) {
      const d = distanceTo(at, s.x0, s.y0, s.x1, s.y1);
      if (color && s.color === color && d < nearest && Math.hypot(s.x1 - s.x0, s.y1 - s.y0) > 3 * s.width) [hit, nearest] = [s, d];
    }
  }
  if (!hit) return null;
  const all = pipesOfBodies(strips.filter((s) => s.color === hit.color));
  let mine = null, nearest = Infinity;
  for (const p of all) {
    const d = distanceTo(at, p.x0, p.y0, p.x1, p.y1) - p.width / 2;
    if (d < nearest) [mine, nearest] = [p, d];
  }
  const [outline] = outlinesOf(mine);
  const pipes = all.filter((p) => {
    if (!outline) return true;
    const its = outlinesOf(p);
    return !its.length || its.includes(outline);
  });
  return { color: hit.color, outline, clicked: mine, pipes, strips: strips.filter((s) => s.color === hit.color) };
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
 * @param {{ method: 'reach'|'touch', bold: boolean, radius: number, mmPerPt?: number, exact?: object, onInk?: (x: number, y: number) => boolean }} opts
 *   `radius`: how far from a line a click may be, in points; `mmPerPt`: real millimetres per point, when there is a scale. For lines read from a picture: `exact` (ink.js) says how exact they are, and
 *   `onInk` whether the picture has the pipe's colour at a point
 * @returns {{ routes: { x: number, y: number }[][], doubts: { x: number, y: number }[], left: number }} `left`: pieces not turned into
 *   routes because there were too many
 */
export function traceLines(drawing, at, { method, bold, radius, mmPerPt, exact, onInk }) {
  const nothing = { routes: [], doubts: [], left: 0 };
  const body = exact ? null : bodiesAt(drawing, at, radius);
  if (body) return traceBodies(drawing, at, body, { method, bold, radius });
  const found = pipesAt(drawing, at, radius, { exact, mmPerPt });
  if (!found) return nothing;
  const { ink, pipes, look } = found;
  drawing.places ??= placesOf(drawing);
  const byMethod = method === 'touch' ? judgeByTouch(pipes, ink) : judgeByReach(pipes);
  const judge = mindDashes(pipes, isChromatic(look.color), onInk ? mindPaper(pipes, onInk, byMethod) : byMethod);
  return routesFrom(pipes, joinPieces(pipes, { judge, bold, places: drawing.places, ink }), at, radius);
}

/** The same for pipes drawn as filled shapes, where the shapes say more than the lines round them. */
function traceBodies(drawing, at, { color, pipes: all, outline, clicked, strips }, { method, bold, radius }) {
  drawing.places ??= placesOf(drawing);
  const { covered, centrelines } = drawing.bodies;
  const own = (x, y) => covered(x, y, color);
  const axes = centrelines(all, [outline, color]);
  const { pipes } = withoutSymbols(all, at, undefined, { own, axes });
  const drawnAt = (x, y, r) => drawing.bodies.drawnAt(x, y, r, outline ?? color);
  const circles = drawing.places.filter((c) => c.round);
  const places = drawing.places.filter((c) => c.color !== color && c.color !== outline); // round valves and bends are part of the pipe
  const { under, judge } = gapsOf(pipes, { own, covered, strips, axes, drawnAt, circles, reach: method === 'reach' });
  const joined = joinPieces(pipes, { judge, under, bold, places, ink: null });
  return routesFrom(pipes, joined, at, Math.max(radius, distanceTo(at, clicked.x0, clicked.y0, clicked.x1, clicked.y1)));
}

/** The joined pieces around the click as routes. */
function routesFrom(pipes, { links, doubts, stops }, at, radius) {
  const net = buildNetwork(pipes, links, stops);
  const widest = pipes.reduce((w, p) => Math.max(w, p.width), 0);
  const part = clickedPart(net, at, radius + widest / 2 + 0.5);
  if (!part) return { routes: [], doubts: [], left: 0 };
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
