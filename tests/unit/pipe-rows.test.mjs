// The pipe list of traced routes: what Export writes. All pages here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLoop, routeFittings } from '../../js/core/junctions.js';
import { pipeRows } from '../../js/core/pipe-rows.js';
import { setRunSize } from '../../js/core/run-size.js';
import { projectTotals, routeSummary } from '../../js/core/totals.js';
import { readXlsx, writeXlsx } from '../../js/core/xlsx.js';
import { endKinds, readPipeList, readWorkbookList } from '../../js/iso/pipe-list.js';
import { measureWorkbook } from '../../js/iso/summary.js';
import { writePipeList } from '../csv.mjs';

const M = (72 / 25.4) * 10; // page points in one metre at 1:100
/** A route through points in metres. */
const route = (name, coords, extra = {}) => ({
  id: name, name, color: '#000', scaleId: 's1', bends: {}, markers: [], ...extra,
  points: coords.map(([x, y], i) => ({ id: `${name}.${i}`, x: x * M, y: y * M })),
});
const page = (...routes) => ({ width: 5000, height: 5000, activeScaleId: 's1', scales: [{ id: 's1', n: 100 }, { id: 's2', n: 50 }], measures: [], routes });
const file = (...pages) => ({ pages: Object.fromEntries(pages.map((p, i) => [i, p])) });
const tee = (routeName, i, t = 0, branch) => ({ id: `t${routeName}${i}${t}`, kind: 'tee', pointId: `${routeName}.${i}`, t, ...(branch ? { branch } : {}) });
/** The rows as short lines: "Route N 6.00 Elbow 90 E from". */
const lines = (doc) => pipeRows(doc).rows.map((r) => [r.route, r.direction, r.length?.toFixed(2) ?? '?', r.end || '-', r.branch || '-', r.from === '' ? '.' : r.from].join(' '));
const messages = (doc) => pipeRows(doc).messages;

test('a route with a branch: rows in flow order, From at the tee, floor by page', () => {
  const main = route('Main', [[0, 10], [0, 4], [6, 4]]);
  const spur = route('Spur', [[3, 8], [3, 4]]); // ends on Main, so it is written the other way round
  const doc = file(page(main, spur));
  assert.deepEqual(lines(doc), ['Main N 6.00 Elbow 90 - Start', 'Main E 3.00 Tee S .', 'Main E 3.00 - - .', 'Spur S 4.00 - - 2']);
  assert.deepEqual(pipeRows(doc).rows.map((r) => [r.no, r.floor]), [[1, 'Page 1'], [2, 'Page 1'], [3, 'Page 1'], [4, 'Page 1']]);
  assert.deepEqual(messages(doc), []);
  assert.equal(pipeRows(doc, { first: 11 }).rows[3].from, 12);
});

test('roots in list order, each followed by its branches in order along it, each with its own branches', () => {
  const late = route('Late', [[8, 0], [8, 3]]);
  const early = route('Early', [[2, 0], [2, 3]]);
  const sub = route('Sub', [[2, 2], [5, 2]]);
  const main = route('Main', [[0, 0], [10, 0]]);
  const other = route('Other', [[0, 20], [4, 20]]);
  assert.deepEqual(pipeRows(file(page(late, early, sub, main, other))).rows.map((r) => r.route),
    ['Main', 'Main', 'Main', 'Early', 'Early', 'Sub', 'Late', 'Other']);
});

test('pages follow each other with their own floor, and two routes meeting end to end are two starts', () => {
  const doc = { pages: { 2: page(route('B', [[0, 0], [2, 0]])), 0: page(route('A', [[0, 0], [1, 0]]), route('C', [[1, 0], [1, 2]])) } };
  assert.deepEqual(pipeRows(doc).rows.map((r) => [r.route, r.floor, r.from]), [['A', 'Page 1', 'Start'], ['C', 'Page 1', 'Start'], ['B', 'Page 3', 'Start']]);
  assert.deepEqual(messages(doc), ['A and C meet end to end. Merge them to make one pipe.']);
});

test('end to end pairs are counted in one message; three ends or a tee there are not such a pair', () => {
  const pair = (n, y) => [route(`${n}1`, [[0, y], [2, y]]), route(`${n}2`, [[2, y], [4, y]])];
  assert.deepEqual(messages(file(page(...pair('A', 0), ...pair('B', 5), ...pair('C', 9)))),
    ['A1 and A2 meet end to end, and so do 2 other pairs. Merge them to make one pipe.']);
  assert.deepEqual(messages(file(page(route('A', [[5, 0], [0, 0]]), route('B', [[5, 0], [9, 0]]), route('C', [[5, 0], [5, 4]])))), []);
  const teed = page(route('A', [[0, 0], [4, 0]], { markers: [tee('A', 0, 1)] }), route('B', [[4, 0], [4, 4]]));
  assert.ok(!messages(file(teed)).some((m) => m.includes('end to end')), messages(file(teed)).join());
});

test('the run beside a swept bend is measured between the bends, not from the middle of them', () => {
  // East, a bend of three 30 degree steps, a short leg south, the same bend back, east.
  const pts = [[0, 0]];
  for (const [angle, pt] of [[0, 100], [30, 2.9], [60, 2.9], [90, 10], [60, 2.9], [30, 2.9], [0, 100]]) {
    const [x, y] = pts.at(-1);
    pts.push([x + pt * Math.cos((angle * Math.PI) / 180), y + pt * Math.sin((angle * Math.PI) / 180)]);
  }
  const r = route('A', pts.map(([x, y]) => [x / M, y / M]));
  assert.deepEqual(pipeRows(file(page(r))).rows.map((x) => x.direction), ['E', 'S', 'E']);
});

test('the Branch of a tee left by one pipe is the way that pipe is written', () => {
  // The branch route sets off south and turns at once, so its first row is S whatever the tee\u2019s own direction says.
  const main = route('Main', [[0, 0], [10, 0]], { markers: [tee('Main', 0, 0.4, 'left')] });
  const rows = pipeRows(file(page(main, route('Spur', [[4, 0], [4, 3], [8, 3]])))).rows;
  assert.equal(rows.find((r) => r.route === 'Spur').direction, 'S');
  assert.equal(rows[0].branch, 'S');
});

test('a route on a circle whose other end is on a tee already written is written from there, and nothing is cut', () => {
  const root = route('Root', [[-2, 8], [8, 8]]);
  const a = route('A', [[0, 2], [6, 2], [6, 8]]); // starts on B, ends on Root
  const b = route('B', [[3, 2], [3, 0], [0, 0], [0, 4]]); // starts on A, and A starts on it
  const rows = pipeRows(file(page(a, b, root))).rows;
  assert.deepEqual(rows.filter((r) => r.from === 'Start').map((r) => r.route), ['Root']);
  assert.match(String(rows.find((r) => r.route === 'A').from), /^\d+$/);
});

test('a route joined at both ends is written from its start, and the other end is said to be open', () => {
  const doc = file(page(route('A', [[0, 0], [10, 0]]), route('B', [[0, 5], [10, 5]]), route('Link', [[3, 0], [3, 5]])));
  assert.deepEqual(lines(doc), ['A E 3.00 Tee S Start', 'A E 7.00 - - .', 'Link S 5.00 - - 1', 'B E 3.00 Tee N Start', 'B E 7.00 - - .']);
  assert.deepEqual(messages(doc), ['Link has an end left open.']);
});

test('routes starting on each other: the first in the list begins with Start', () => {
  const a = route('A', [[0, 0], [0, 4], [6, 4]]); // starts on B
  const b = route('B', [[0, 2], [4, 2], [4, 0], [-4, 0]]); // starts on A, and A on it
  const doc = file(page(a, b));
  const out = pipeRows(doc).rows;
  assert.equal(out[0].route, 'A');
  assert.equal(out[0].from, 'Start');
  assert.match(String(out.find((r) => r.route === 'B').from), /^\d+$/);
  assert.deepEqual(messages(doc), ['A has an end left open.']);
});

test('a route hanging on a circle keeps its From, wherever it stands in the list', () => {
  const hang = route('Hang', [[2, 4], [2, 9]]); // starts on A, and is listed before the circle
  const a = route('A', [[0, 0], [0, 4], [6, 4]]);
  const b = route('B', [[0, 2], [4, 2], [4, 0], [-4, 0]]);
  const out = pipeRows(file(page(hang, a, b))).rows;
  assert.equal(out[0].route, 'A', 'the circle is cut at its first member');
  assert.equal(out[0].from, 'Start');
  assert.match(String(out.find((r) => r.route === 'Hang').from), /^\d+$/);
  assert.deepEqual(messages(file(page(hang, a, b))), ['A has an end left open.']);
});

test('a route ending on its own middle leaves that end open; written from its other end', () => {
  const end = route('P', [[0, 0], [6, 0], [6, 3], [3, 3], [3, 0]]);
  const start = route('P', [...[[0, 0], [6, 0], [6, 3], [3, 3], [3, 0]]].reverse());
  for (const r of [end, start]) {
    const doc = file(page(r));
    assert.equal(pipeRows(doc).rows[0].direction, 'E', 'both are written from the free end');
    assert.deepEqual(messages(doc), ['P has an end left open.']);
  }
});

test('three ends at one place: the owner ends with the tee and the others leave it', () => {
  // The owner is traced away from the meeting, so it is written reversed.
  const doc = file(page(route('A', [[5, 0], [0, 0]]), route('B', [[5, 0], [9, 0]]), route('C', [[5, 0], [5, 4]])));
  assert.deepEqual(lines(doc), ['A E 5.00 Tee - Start', 'B E 4.00 - - 1', 'C S 4.00 - - 1']);
  assert.deepEqual(messages(doc), []);
});

test('a closed loop with a branch at its start: a row with no pipe holds the tee', () => {
  const loop = route('Loop', [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]);
  const out = lines(file(page(loop, route('F', [[0, 0], [-4, 0]]))));
  assert.equal(out[0], 'Loop N 0.00 Tee W Start');
  assert.equal(out.at(-1), 'F W 4.00 - - 1');
});

test('plain Tee where the directions say what the app counts, else the kind in words', () => {
  // A hand-placed tee where the route turns is a branch; the next pipe turns, so plain Tee.
  assert.equal(lines(file(page(route('A', [[0, 0], [4, 0], [4, 4]], { markers: [tee('A', 1)] }))))[0], 'A E 4.00 Tee - Start');
  // A tee on a 30 degree joint corrected to straight: the app counts a straight tee, the runs read E and NE.
  const joint = [[0, 0], [40, 0], [40 + 4 * Math.cos(Math.PI / 6), -4 * Math.sin(Math.PI / 6)]];
  const doc = file(page(route('A', joint, { bends: { 'A.1': 'none' }, markers: [tee('A', 1)] })));
  assert.deepEqual(lines(doc), ['A E 40.00 Tee (straight) - Start', 'A NE 4.00 - - .']);
  const read = readPipeList(writePipeList(pipeRows(doc).rows));
  assert.deepEqual(read.marks, [{ line: 2, text: 'Row 2: End says Tee (straight), but the directions make it a branch tee. A straight tee is counted, the drawing follows the directions.' }]);
  assert.deepEqual(endKinds(read.rows), ['tee-straight', null]);
});

test('a corner corrected to an elbow under a branch: no tee, so the branch starts anew and is said to be open', () => {
  const main = route('Main', [[0, 0], [5, 0], [5, 5]], { bends: { 'Main.1': '90' } });
  const doc = file(page(main, route('Off', [[5, 0], [9, 0]])));
  assert.deepEqual(lines(doc), ['Main E 5.00 Elbow 90 - Start', 'Main S 5.00 - - .', 'Off E 4.00 - - Start']);
  assert.deepEqual(messages(doc), ['Off has an end left open.']);
});

test('a hand-placed tee over an automatic one keeps the branch route; without a direction it uses the automatic one', () => {
  const main = route('Main', [[0, 0], [10, 0]], { markers: [tee('Main', 0, 0.4)] });
  assert.deepEqual(lines(file(page(main, route('Up', [[4, 0], [4, -3]])))), ['Main E 4.00 Tee N Start', 'Main E 6.00 - - .', 'Up N 3.00 - - 1']);
  const chosen = route('Main', [[0, 0], [10, 0]], { markers: [tee('Main', 0, 0.4, 'right')] });
  assert.equal(lines(file(page(chosen)))[0], 'Main E 4.00 Tee S Start');
});

test('a building drawn askew still gives N and E', () => {
  // Turned 20 degrees clockwise on the page: "up" now leans right. By hand: N is (sin 20, -cos 20), E is (cos 20, sin 20).
  const s = Math.sin((20 * Math.PI) / 180);
  const c = Math.cos((20 * Math.PI) / 180);
  const r = route('A', [[0, 0], [10 * s, -10 * c], [10 * s + 6 * c, -10 * c + 6 * s], [16 * s + 6 * c, -16 * c + 6 * s]]);
  assert.deepEqual(pipeRows(file(page(r))).rows.map((x) => x.direction), ['N', 'E', 'N']);
  // By 30 degrees the nearest turn of the sheet is -15, so what was N reads NE.
  const s3 = Math.sin(Math.PI / 6);
  const c3 = Math.cos(Math.PI / 6);
  assert.deepEqual(pipeRows(file(page(route('B', [[0, 0], [10 * s3, -10 * c3]])))).rows.map((x) => x.direction), ['NE']);
});

test('a route without a scale has blank lengths and is named; many names are cut short', () => {
  const none = (n, y) => route(n, [[0, y], [3, y]], { scaleId: null });
  assert.equal(pipeRows(file(page(none('Route 3', 0)))).rows[0].length, null);
  assert.deepEqual(messages(file(page(none('Route 3', 0)))), ['Route 3 has no scale, so its lengths are blank.']);
  assert.deepEqual(messages(file(page(none('A', 0), none('B', 2)))), ['A and B have no scale, so their lengths are blank.']);
  assert.deepEqual(messages(file(page(none('A', 0), none('B', 2), none('C', 4), none('D', 6)))), ['A, B and 2 more have no scale, so their lengths are blank.']);
});

test('the size typed for a run is in its row', () => {
  let r = route('A', [[0, 0], [5, 0], [5, 5]]);
  r = setRunSize(r, { from: 0, to: 5 * M }, 100);
  assert.deepEqual(pipeRows(file(page(r))).rows.map((x) => x.dn), [100, null]);
});

// ------------------------------------------------------------------ generated pages

let seed = 5;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const ri = (n) => Math.floor(rnd() * n);
const pick = (list) => list[ri(list.length)];
const STEPS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** A walk on a coarse grid from `from`, turning by 0, 45 or 90 degrees. */
function walk(from) {
  const out = [from];
  let d = ri(8);
  for (let i = 0, n = 1 + ri(4); i < n; i++) {
    d = (d + pick([0, 1, 2, 6, 7])) % 8;
    const len = 2 * (1 + ri(3));
    const [x, y] = out.at(-1);
    out.push([x + STEPS[d][0] * len, y + STEPS[d][1] * len]);
  }
  return out;
}

/** A place on an earlier route: a corner, an end or the middle of a piece. */
function placeOn(coords) {
  const i = ri(coords.length);
  if (rnd() < 0.5 || i === coords.length - 1) return coords[i];
  return [(coords[i][0] + coords[i + 1][0]) / 2, (coords[i][1] + coords[i + 1][1]) / 2];
}

function randomPage(name) {
  const all = [];
  const count = 2 + ri(5);
  for (let k = 0; k < count; k++) {
    const kind = rnd();
    let coords;
    if (all.length && kind < 0.6) coords = walk(placeOn(pick(all)));
    else coords = walk([2 * ri(10), 2 * ri(10)]);
    if (all.length > 1 && rnd() < 0.15) coords = [...coords, placeOn(pick(all))];
    if (rnd() < 0.12) coords = [...coords, coords[0]]; // a loop
    if (rnd() < 0.5) coords = [...coords].reverse();
    all.push(coords);
  }
  const skew = rnd() < 0.5 ? 0 : (rnd() * 44 - 22) * (Math.PI / 180);
  const turned = ([x, y]) => [x * Math.cos(skew) - y * Math.sin(skew), x * Math.sin(skew) + y * Math.cos(skew)];
  const routes = all.map((coords, k) => {
    const r = route(`${name}-${k}`, coords.map(turned), { scaleId: pick(['s1', 's1', 's1', 's2', null]) });
    for (let i = 1; i < coords.length - 1; i++) if (rnd() < 0.08) r.bends[`${r.name}.${i}`] = pick(['none', '45', '90']);
    while (rnd() < 0.25) r.markers.push({ ...tee(r.name, ri(coords.length - 1), pick([0, 0.5, 1]), pick([undefined, 'left', 'right', 'ahead', 'behind'])), id: `m${k}-${r.markers.length}` });
    return r;
  });
  return page(...routes);
}

/** The counts of list rows, by route name. */
function countsByRoute(rows) {
  const out = new Map();
  const names = { 90: 'count90', 45: 'count45', 'tee-straight': 'teesStraight', 'tee-branch': 'teesBranch' };
  endKinds(rows).forEach((kind, i) => {
    const sum = out.get(rows[i].route) ?? { count90: 0, count45: 0, teesStraight: 0, teesBranch: 0, metres: 0, rows: 0 };
    out.set(rows[i].route, sum);
    if (kind) sum[names[kind]] += 1;
    sum.metres += rows[i].length ?? 0;
    sum.rows += 1;
  });
  return out;
}

test('generated files: counts by route and in total equal the app\u2019s, lengths match, and the list reads back the same', () => {
  const seen = { loops: 0, shared: 0, replaced: 0, circles: 0, zero: 0, explicit: 0, marked: 0 };
  for (let n = 0; n < 1500; n++) {
    const doc = file(randomPage('a'), randomPage('b'));
    const { rows } = pipeRows(doc);
    const by = countsByRoute(rows);
    const total = { count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 };
    for (const p of Object.values(doc.pages)) {
      for (const r of p.routes) {
        const app = routeSummary(p, r);
        const list = by.get(r.name);
        for (const key of Object.keys(total)) {
          assert.equal(list[key], app[key], `page ${n}, ${r.name}, ${key}: ${JSON.stringify(p.routes)}`);
          total[key] += list[key];
        }
        // Without a scale only the rows with no pipe have a length (0).
        assert.ok(Math.abs(list.metres - (app.metres ?? 0)) < 1e-6, `page ${n}, ${r.name}: ${list.metres} m, ${app.metres} m`);
        const fit = routeFittings(p, r);
        const joined = fit.tees.flatMap((t) => t.branches.map((b) => b.routeId));
        seen.replaced += fit.tees.filter((t) => t.replaces).length;
        seen.loops += isLoop(r.points) ? 1 : 0;
        seen.circles += p.routes.some((o) => o !== r && joined.includes(o.id) && routeFittings(p, o).tees.some((t) => t.branches.some((b) => b.routeId === r.id))) ? 1 : 0;
      }
    }
    const app = projectTotals({ documents: [doc] });
    for (const key of Object.keys(total)) assert.equal(total[key], app[key], `page ${n}, ${key}`);

    const text = writePipeList(rows);
    const back = readPipeList(text);
    assert.deepEqual(back.errors, [], `page ${n}:\n${text}`);
    assert.equal(writePipeList(back.rows), text, `page ${n}`);
    assert.deepEqual(endKinds(back.rows), endKinds(rows));
    const read = back.rows.reduce((sum, r) => sum + (r.length ?? 0), 0);
    assert.ok(Math.abs(read - (app.metres ?? 0)) <= 0.005 * rows.length + 1e-9, `page ${n}: ${read} m, ${app.metres} m`);
    seen.shared += rows.filter((r, i) => typeof r.from === 'number' && rows.findIndex((o) => o.from === r.from) !== i).length;
    seen.marked += back.marks.length;
    seen.zero += rows.filter((r) => r.length === 0).length;
    seen.explicit += rows.filter((r) => r.end.startsWith('Tee (')).length;
  }
  for (const [what, times] of Object.entries(seen)) assert.ok(times > 20, `only ${times} ${what} generated`);
});

test('some of the routes: the counts stay, a From at a route left out is Start, and a tee is written out where needed', () => {
  const main = route('Main', [[0, 10], [0, 4], [6, 4]]);
  const spur = route('Spur', [[3, 8], [3, 4]]);
  const doc = file(page(main, spur));
  const only = (...ids) => pipeRows(doc, { only: new Set(ids) });
  assert.deepEqual(only('Main', 'Spur'), pipeRows(doc));
  // The tee of the branch stays on the main; that it is straight is what a plain Tee says without the branch too.
  assert.deepEqual(only('Main').rows.map((r) => [r.end, r.branch]), [['Elbow 90', ''], ['Tee', 'S'], ['', '']]);
  assert.deepEqual(endKinds(only('Main').rows), endKinds(pipeRows(doc).rows).slice(0, 3));
  assert.deepEqual(only('Spur').rows.map((r) => [r.route, r.from]), [['Spur', 'Start']]);

  // A route that ends on two branches: without them the plain word would read as a straight tee.
  const ends = file(page(route('Trunk', [[0, 0], [4, 0]]), route('Left', [[4, 0], [4, -3]]), route('Right', [[4, 0], [4, 3]])));
  const full = pipeRows(ends).rows;
  const alone = pipeRows(ends, { only: new Set([full[0].route]) }).rows;
  assert.deepEqual(endKinds(alone), [endKinds(full)[0]]);
});

test('some of the routes: routes of one name are told apart by id, and messages are about those asked for', () => {
  const twin = (id, y) => ({ ...route(id, [[0, y], [2, y]]), name: 'Twin', scaleId: null });
  const doc = file(page(twin('a', 0), twin('b', 5), route('C', [[0, 9], [1, 9]]), route('D', [[1, 9], [1, 11]])));
  const one = pipeRows(doc, { only: new Set(['b']) });
  assert.equal(one.rows.length, 1);
  assert.deepEqual(one.messages, ['Twin has no scale, so its lengths are blank.']);
  assert.deepEqual(pipeRows(doc, { only: new Set(['C']) }).messages, []);
  assert.deepEqual(pipeRows(doc, { only: new Set(['C', 'D']) }).messages, ['C and D meet end to end. Merge them to make one pipe.']);
});

test('generated files: the workbook loads as the CSV did, and its summary adds up to the app\u2019s totals', async () => {
  const words = ['count90', 'count45', 'teesStraight', 'teesBranch'];
  let unscaled = 0;
  for (let n = 0; n < 300; n++) {
    const doc = file(randomPage('a'), randomPage('b'));
    const { rows } = pipeRows(doc);
    const { sheets } = await readXlsx(await writeXlsx(measureWorkbook(rows)));
    assert.deepEqual(sheets.map((s) => s.name), ['Pipe list', 'Summary']);
    assert.deepEqual(readWorkbookList(sheets), readPipeList(writePipeList(rows)), `page ${n}`);

    const app = projectTotals({ documents: [doc] });
    const summary = sheets[1].rows;
    assert.match(summary[0][0], /^Made from the pipe list when it was downloaded\./);
    const totals = summary.filter((r) => r[0] === 'Total');
    assert.equal(totals.length, 2);
    for (const total of totals) {
      // Two grouping columns, then distance, bends, tees, 90, 45, straight, branch.
      assert.deepEqual(total.slice(5, 9).map(Number), words.map((key) => app[key]), `page ${n}`);
      assert.deepEqual([Number(total[3]), Number(total[4])], [app.count90 + app.count45, app.teesStraight + app.teesBranch]);
      assert.ok(Math.abs(Number(total[2] || 0) - (app.metres ?? 0)) <= 0.005 + 1e-9, `page ${n}: ${total[2]}, ${app.metres}`);
    }
    // A line for every route, in the order of the list.
    const from = summary.findIndex((r) => r[0] === 'By route') + 2;
    const byRoute = summary.slice(from, summary.findIndex((r, i) => i > from && r[0] === 'Total'));
    assert.deepEqual(byRoute.map((r) => r[0]), rows.filter((r) => r.from !== '').map((r) => r.route));
    unscaled += byRoute.filter((r) => r[9] === 'Some lengths are not known').length;
  }
  assert.ok(unscaled > 20, `${unscaled}`);
});
