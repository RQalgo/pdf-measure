// The routes of a file as rows of the pipe list (js/iso/pipe-list.js, docs/ISOMETRIC.md section 1). Pure. Runs, fittings and
// lengths come from `routeBreakdown` of each route as it is stored, so the counts of the list are the app's counts. A
// route written the other way round is that sequence reversed, not the route counted again.

import { itemSpans, routeBreakdown, routeSlice } from './breakdown.js';
import { distance, normalizeAngle, segmentAngle } from './geometry.js';
import { JUNCTION_TOUCH_PT, isLoop, touchesPipe } from './junctions.js';
import { runSize } from './run-size.js';
import { teeFrame } from './tee-branch.js';
import { DIRECTIONS, plainTee } from '../iso/pipe-list.js';

const ENDS = ['start', 'end'];
const pointAtEnd = (route, end) => (end === 'start' ? route.points[0] : route.points.at(-1));

/** The direction (degrees on the page) from the start of a piece of pipe to its end; its longest segment where they meet. */
function chordAngle(pts) {
  if (distance(pts[0], pts.at(-1)) > JUNCTION_TOUCH_PT) return segmentAngle(pts[0], pts.at(-1));
  let best = 0;
  for (let i = 1; i < pts.length - 1; i++) if (distance(pts[i], pts[i + 1]) > distance(pts[best], pts[best + 1])) best = i;
  return segmentAngle(pts[best], pts[best + 1]);
}

/** A route's runs and fittings in the order it is stored. */
function parts(route, b) {
  const spans = itemSpans(b);
  return b.items.flatMap((item, i) => {
    if (item.type === 'note') return [];
    if (item.type === 'fitting') return [{ fitting: item.kind, tee: b.teeOf.get(item) ?? null }];
    return [{ run: { angle: chordAngle(routeSlice(route.points, spans[i].from, spans[i].to)), length: item.m, dn: runSize(route, spans[i]) } }];
  });
}

/**
 * The angle (at most 22.5 degrees either way) that turns a page's runs best onto the eight directions, weighted by
 * their length on paper.
 */
function pageSkew(breakdowns, routes) {
  let sin = 0;
  let cos = 0;
  breakdowns.forEach((b, i) => {
    const spans = itemSpans(b);
    b.items.forEach((item, k) => {
      if (item.type !== 'run') return;
      const eight = (8 * chordAngle(routeSlice(routes[i].points, spans[k].from, spans[k].to)) * Math.PI) / 180;
      sin += item.pt * Math.sin(eight);
      cos += item.pt * Math.cos(eight);
    });
  });
  return (Math.atan2(sin, cos) * 180) / Math.PI / 8;
}

/** The direction on the sheet of a page angle. Page y grows downwards, so 0 is E and 90 is S. */
function compass(angle, skew) {
  const eighth = Math.round(normalizeAngle(angle - skew) / 45);
  return DIRECTIONS[(eighth + 2 + 8) % 8]; // DIRECTIONS starts at N, two eighths before E
}

/** The routes that start or end at a tee, including those of the automatic tee that a placed one replaces. */
const joinedAt = (tee) => [tee, ...(tee.replaces ?? [])].flatMap((t) => t.branches);

/**
 * The tees of other routes that an end of a route is on, in list order. A tee placed by hand also takes the ends at its
 * place where the app has no automatic junction.
 */
function teesUnder(routes, fits, route, end) {
  const p = pointAtEnd(route, end);
  return routes.flatMap((other, i) => (other === route ? [] : fits[i].tees
    .filter((tee) => joinedAt(tee).some((b) => b.routeId === route.id && b.end === end) || (!tee.auto && distance(tee, p) <= JUNCTION_TOUCH_PT))
    .map((tee) => ({ route: i, tee }))));
}

/** How each route of a page is to be written: reversed or not, and on which tee it starts. */
function directionsOfFlow(routes, fits) {
  return routes.map((route, i) => {
    const under = { start: teesUnder(routes, fits, route, 'start'), end: teesUnder(routes, fits, route, 'end') };
    const used = ENDS.find((end) => under[end].length) ?? null;
    // Three ends at one place with the tee on this route's end: better written so that it ends there.
    const meets = (end) => !isLoop(route.points)
      && fits[i].tees.some((t) => joinedAt(t).length && distance(t, pointAtEnd(route, end)) <= JUNCTION_TOUCH_PT);
    const reversed = used ? used === 'end' : touchesPipe(route, route, 'start') || (meets('start') && !meets('end'));
    return { under, used, join: used ? under[used][0] : null, reversed };
  });
}

/** True when an end other than the one the route starts from is on a pipe: it is left open. */
const leftOpen = (routes, route, way, used) => ENDS.some((end) => end !== used
  && (way.under[end].length > 0 || routes.some((other) => touchesPipe(other, route, end))));

/** The route's written sequence as list rows, each a run with the fitting at its end. */
function routeRows(route, sequence, reversed) {
  const written = reversed ? [...sequence].reverse() : sequence;
  const rows = [];
  for (const part of written) {
    const last = rows.at(-1);
    if (part.run) rows.push({ run: part.run, fitting: null, tee: null });
    else if (last && !last.fitting) Object.assign(last, part);
    else rows.push({ run: null, ...part }); // a fitting with no pipe before it
  }
  const turned = reversed ? 180 : 0;
  const lastRun = rows.findLast((r) => r.run)?.run;
  // A row with no pipe takes the direction and size of the pipe that arrives there (round a loop, the last one), else of
  // the one that leaves.
  let arriving = isLoop(route.points) ? lastRun : null;
  return rows.map((row, i) => {
    const near = row.run ?? arriving ?? rows.slice(i).find((r) => r.run)?.run ?? { angle: 0, dn: null };
    if (row.run) arriving = row.run;
    return { angle: near.angle + turned, dn: near.dn, length: row.run ? row.run.length : 0, fitting: row.fitting, tee: row.tee };
  });
}

/** True when following From back from route `i` leads to `i` again. */
function onCircle(ways, i) {
  let k = i;
  for (let step = 0; step < ways.length && ways[k].join; step++) {
    k = ways[k].join.route;
    if (k === i) return true;
  }
  return false;
}

/** Names for a message: all of one or two, else the first two and how many more. */
const named = (names) => (names.length < 3 ? names.join(' and ') : `${names[0]}, ${names[1]} and ${names.length - 2} more`);

/**
 * The pipe list of a file: pages in order, on each the routes that start on no other, in list order, each followed by
 * the routes that leave its tees (in order along it), and so on.
 * @param {{ pages: Record<string, import('./model.js').PageData> }} doc
 * @param {{ first?: number }} [options] the number of the first row
 * @returns {{ rows: import('../iso/pipe-list.js').PipeRow[], messages: string[] }} `messages` are sentences to tell the user
 */
export function pipeRows(doc, { first = 1 } = {}) {
  const rows = [];
  const tees = new Map(); // row -> { kind, branch } as the app counts it
  const unscaled = [];
  const open = [];
  const pages = Object.entries(doc.pages).map(([key, page]) => ({ number: Number(key) + 1, page })).sort((a, b) => a.number - b.number);

  for (const { number, page } of pages) {
    const routes = page.routes.filter((r) => r.points.length >= 2);
    const cache = new Map();
    const breakdowns = routes.map((route) => routeBreakdown(page, route, undefined, cache));
    const fits = routes.map((route) => cache.get(route));
    const skew = pageSkew(breakdowns, routes);
    const ways = directionsOfFlow(routes, fits);
    const rowOfTee = new Map();
    const written = new Set();
    routes.forEach((route, i) => {
      if (breakdowns[i].total === null) unscaled.push(route.name);
    });

    const write = (i, join) => {
      const route = routes[i];
      const way = ways[i];
      written.add(i);
      if (leftOpen(routes, route, way, join ? way.used : null)) open.push(route.name);
      const own = []; // this route's tees, in the order written
      routeRows(route, parts(route, breakdowns[i]), way.reversed).forEach((r, k) => {
        const row = {
          no: first + rows.length, floor: `Page ${number}`, route: route.name, direction: compass(r.angle, skew), length: r.length, dn: r.dn,
          end: r.fitting === '90' || r.fitting === '45' ? `Elbow ${r.fitting}` : '', branch: '',
          from: k ? '' : join ? rowOfTee.get(join.tee) : 'Start',
        };
        if (r.tee) {
          const third = [r.tee, ...(r.tee.replaces ?? [])].map((t) => teeFrame(route, t, fits[i].byPoint, t.branch)).find(Boolean)?.third;
          if (third !== undefined) row.branch = compass(third, skew);
          tees.set(row, r.tee.kind);
          rowOfTee.set(r.tee, row.no);
          own.push(r.tee);
        }
        rows.push(row);
      });
      const branches = own.flatMap((tee) => routes.map((_, k) => k).filter((k) => ways[k].join?.tee === tee));
      for (const k of branches) if (!written.has(k)) write(k, ways[k].join);
    };

    routes.forEach((_, i) => {
      if (!ways[i].join) write(i, null);
    });
    // What is left is on circles of routes starting on each other, or hangs on one. Each circle is cut at its first route
    // in the list, so the routes hanging on it keep their From.
    routes.forEach((_, i) => {
      if (!written.has(i) && onCircle(ways, i)) write(i, null);
    });
  }

  // Now that every From is known: plain "Tee" where that reads as what the app counts, else the kind is written out.
  rows.forEach((row, i) => {
    if (!tees.has(row)) return;
    const next = rows[i + 1]?.from === '' ? rows[i + 1].direction : null;
    const leaving = rows.filter((r) => r.from === row.no).map((r) => r.direction);
    row.end = plainTee(row.direction, next, leaving) === tees.get(row) ? 'Tee' : `Tee (${tees.get(row)})`;
  });

  const messages = [];
  if (unscaled.length) {
    messages.push(`${named(unscaled)} ${unscaled.length === 1 ? 'has no scale, so its lengths are' : 'have no scale, so their lengths are'} blank.`);
  }
  if (open.length) messages.push(`${named(open)} ${open.length === 1 ? 'has an end' : 'have ends'} left open.`);
  return { rows, messages };
}
