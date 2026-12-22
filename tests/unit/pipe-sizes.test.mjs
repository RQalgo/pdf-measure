// Guessing the size of each stretch from the lines and labels of a made-up page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessSizes } from '../../js/core/pipe-sizes.js';
import { evidence, INK, label, line, PIPE, stretched } from './size-helpers.mjs';

const sizes = (ev, routes, opts) => Object.fromEntries([...guessSizes(ev, routes, opts)].map(([id, list]) => [id, list.map((s) => s && `${s.dn} ${s.how}`)]));

/** A main of two sizes with line weights: 100 (2.6 wide) then 50 (1.4 wide). */
const main = [line(0, 100, 300, 100, 2.6), line(300, 100, 600, 100, 1.4)];
const mainLabels = [label(100, 150, 93), label(50, 450, 93)];
const along = stretched('main', [[0, 100], [300, 100], [600, 100]]);

test('single lines: each stretch takes the label standing beside it', () => {
  assert.deepEqual(sizes(evidence(main, mainLabels), [along]), { main: ['100 label', '50 label'] });
});

test('pipes drawn as two walls: the width is the distance between them', () => {
  const walls = [line(0, 96, 600, 96, 0.5), line(0, 104, 600, 104, 0.5), line(0, 298, 600, 298, 0.5), line(0, 302, 600, 302, 0.5)];
  const ev = evidence(walls, [label(150, 100, 89), label(80, 100, 291)]);
  const out = sizes(ev, [stretched('wide', [[0, 100], [600, 100]]), stretched('narrow', [[0, 300], [600, 300]])], { n: 50 });
  assert.deepEqual(out, { wide: ['150 label'], narrow: ['80 label'] });
});

test('two parallel pipes with a label between them: each label goes to one pipe', () => {
  const lines = [line(0, 100, 600, 100, 2), line(0, 118, 600, 118, 1)];
  const ev = evidence(lines, [label(80, 150, 93), label(32, 150, 111)]);
  const out = sizes(ev, [stretched('a', [[0, 100], [600, 100]]), stretched('b', [[0, 118], [600, 118]])]);
  assert.deepEqual(out, { a: ['80 label'], b: ['32 label'] });
});

test('a leader line takes a label to a pipe far from it', () => {
  const lines = [line(0, 200, 600, 200, 1.6), line(300, 120, 270, 120, 0.25, INK), line(270, 120, 240, 200, 0.25, INK)];
  assert.deepEqual(sizes(evidence(lines, [label(65, 316, 120)]), [stretched('r', [[0, 200], [600, 200]])]), { r: ['65 label'] });
});

test('one line weight everywhere: sizes carry on until the next label', () => {
  const lines = [line(0, 100, 900, 100, 1)];
  const ev = evidence(lines, [label(100, 450, 93), label(50, 750, 93)]);
  const out = sizes(ev, [stretched('r', [[0, 100], [300, 100], [600, 100], [900, 100]])]);
  assert.deepEqual(out, { r: ['100 guess', '100 label', '50 label'] }, 'before the first label the next known size is used');
});

test('straight through a tee the main size carries on, and an unlabelled branch goes by its width', () => {
  const lines = [...main, line(300, 100, 300, 400, 1.4)];
  const branch = stretched('branch', [[300, 100], [300, 400]]);
  const through = stretched('main', [[0, 100], [150, 100], [300, 100]]);
  const out = sizes(evidence(lines, [label(100, 75, 93), label(50, 450, 93)]), [through, branch]);
  assert.deepEqual(out.main, ['100 label', '100 guess']);
  assert.deepEqual(out.branch, ['50 guess']);
});

test('a size set by the user wins over the label, and carries on', () => {
  const route = stretched('r', [[0, 100], [300, 100], [600, 100]], [200]);
  assert.deepEqual(sizes(evidence(main, mainLabels), [route]), { r: ['200 user', '50 label'] });
  const carried = stretched('r', [[0, 100], [300, 100], [600, 100]], [200]);
  assert.deepEqual(sizes(evidence([line(0, 100, 600, 100, 1)]), [carried]), { r: ['200 user', '200 guess'] });
});

test('one width for every pipe never overrides a carried size', () => {
  // Both pipes are 1 wide and labelled differently: the width says nothing, so the unlabelled end keeps the size before it.
  const lines = [line(0, 100, 900, 100, 1), line(0, 300, 900, 300, 1)];
  const ev = evidence(lines, [label(150, 150, 93), label(25, 150, 293)]);
  const out = sizes(ev, [stretched('r', [[0, 100], [300, 100], [900, 100]])]);
  assert.deepEqual(out, { r: ['150 label', '150 guess'] });
});

test('nothing to go by gives no size', () => {
  assert.deepEqual(sizes(evidence([line(0, 100, 600, 100, 1, PIPE)]), [along]), { main: [null, null] });
  assert.deepEqual(sizes(evidence([]), [along]), { main: [null, null] });
});

test('labels of two sizes near one pipe: the one the pipe is drawn as wide as wins, still as a guess', () => {
  // 200 is 8 between walls and 150 is 6; most, not all, labels at each width agree
  const pair = (y, w, x2 = 600) => [line(0, y - w / 2, x2, y - w / 2, 0.3), line(0, y + w / 2, x2, y + w / 2, 0.3)];
  const lines = [...pair(100, 8), ...pair(300, 8), ...pair(500, 8), ...pair(700, 8), ...pair(900, 6), ...pair(1100, 6)];
  const labels = [label(150, 450, 90), label(200, 100, 82), label(200, 300, 290), label(200, 300, 490), label(150, 300, 690), label(150, 300, 890), label(150, 300, 1090)];
  const routes = [100, 300, 500, 700, 900, 1100].map((y) => stretched(`r${y}`, [[0, y], [600, y]]));
  const out = guessSizes(evidence(lines, labels), routes, { n: 72 });
  assert.equal(out.get('r100')[0].dn, 200);
  assert.equal(out.get('r100')[0].how, 'guess');
});

test('a width seen at one or two places only is not taken for a pipe', () => {
  const lines = [line(0, 100, 600, 100, 2.6), line(600, 100, 660, 100, 1)];
  const ev = evidence(lines, [label(100, 150, 93), label(32, 630, 93)]);
  // a stretch far off the drawn pipes except where it crosses near the thin one
  const out = guessSizes(ev, [stretched('main', [[0, 100], [600, 100]]), stretched('off', [[600, 100], [600, 100.5], [3000, 101]])]);
  assert.notEqual(out.get('off')[1]?.why, 'Drawn as wide as DN 32 pipes');
});

test('two single-line pipes side by side keep their own labels, whatever the gap, the scale or the line weight', () => {
  for (const gap of [4, 8, 12]) {
    for (const [n, weight] of [[null, 1], [null, 2], [50, 1], [100, 1]]) {
      const lines = [line(0, 100, 600, 100, weight), line(0, 100 + gap, 600, 100 + gap, 1), line(0, 500, 600, 500, 1)];
      const ev = evidence(lines, [label(80, 300, 93), label(32, 300, 107 + gap), label(200, 300, 480)]);
      const out = sizes(ev, [stretched('a', [[0, 100], [600, 100]]), stretched('b', [[0, 100 + gap], [600, 100 + gap]])], { n });
      assert.deepEqual(out, { a: ['80 label'], b: ['32 label'] }, `gap ${gap}, 1:${n}, weight ${weight}`);
    }
  }
});

test('a label much nearer to a pipe of another colour is not claimed as read for this one, traced or not', () => {
  const OTHER = 0xcc0000;
  const ev = evidence([line(0, 100, 600, 100, 2), line(0, 77, 600, 77, 2, OTHER)], [label(100, 300, 93)]);
  assert.equal(guessSizes(ev, [stretched('far', [[0, 77], [600, 77]])]).get('far')[0].how, 'guess');
  assert.equal(guessSizes(ev, [stretched('near', [[0, 100], [600, 100]])]).get('near')[0].how, 'label');
});

test('a detail at another scale is compared by real width, not by width on paper', () => {
  const walls = (y, w) => [line(0, y - w / 2, 600, y - w / 2, 0.3), line(0, y + w / 2, 600, y + w / 2, 0.3)];
  // at 1:100 a 50 is 1.7 wide and a 250 is 8.5; the last pipe is a 50 drawn at 1:20
  const ev = evidence([...walls(100, 1.7), ...walls(300, 8.5), ...walls(600, 8.5)], [label(50, 300, 92), label(250, 300, 288)]);
  const routes = [stretched('s', [[0, 100], [600, 100]]), stretched('l', [[0, 300], [600, 300]]), { ...stretched('detail', [[0, 600], [600, 600]]), n: 20 }];
  assert.equal(guessSizes(ev, routes, { n: 100 }).get('detail')[0].dn, 50);
});

/** A leader from the end of a label at (x, y) to a tip, with an arrowhead there. */
const pointing = (dn, x, y, tx, ty, service = null) => {
  const dir = ty > y ? 1 : -1;
  const b = ty - 6 * dir;
  const ink = (...at) => line(...at, 0.3, INK);
  return {
    label: { ...label(dn, x, y), service },
    lines: [ink(x + 16, y, tx, y), ink(tx, y, tx, ty), ink(tx, ty, tx - 1, b), ink(tx - 1, b, tx + 1, b), ink(tx + 1, b, tx, ty)],
  };
};
const walls = (y, w, colour, x2 = 900) => [line(0, y - w / 2, x2, y - w / 2, 0.3, colour), line(0, y + w / 2, x2, y + w / 2, 0.3, colour)];
const page = (pipes, notes) => evidence([...pipes, ...notes.flatMap((p) => p.lines)], notes.map((p) => p.label));

test('a label with a leader goes to the pipe it points at, not to the one it is printed beside', () => {
  const [RED, BLUE] = [0xcc2200, 0x0022cc];
  const ev = page([...walls(100, 5, RED), ...walls(200, 3, BLUE)], [pointing(150, 100, 190, 300, 100), pointing(50, 500, 110, 700, 200), pointing(150, 700, 60, 800, 100)]);
  const both = sizes(ev, [stretched('red', [[0, 100], [900, 100]]), stretched('blue', [[0, 200], [900, 200]])]);
  assert.deepEqual(both, { red: ['150 label'], blue: ['50 label'] });
  assert.deepEqual(sizes(ev, [stretched('red', [[0, 100], [900, 100]])]), { red: ['150 label'] }, 'whatever else is traced');
});

test('labels on pipes that are not traced teach the drawn widths, and a label further along counts', () => {
  const ev = page([...walls(100, 5), ...walls(200, 5), ...walls(300, 2)], [pointing(150, 100, 60, 200, 100), pointing(50, 100, 260, 200, 300), pointing(50, 400, 260, 500, 300)]);
  const out = guessSizes(ev, [stretched('other', [[0, 200], [900, 200]]), stretched('part', [[600, 300], [900, 300]])]);
  assert.deepEqual([out.get('other')[0].dn, out.get('other')[0].how], [150, 'guess']);
  assert.equal(out.get('part')[0].dn, 50);
  assert.match(out.get('part')[0].why, /further along/);
});

test('where two pipes cross under a tip, the service named in the label picks the colour', () => {
  const [RED, BLUE] = [0xcc2200, 0x0022cc];
  const pipes = [...walls(100, 5, RED), ...walls(104, 5, BLUE), ...walls(300, 5, RED), ...walls(400, 5, BLUE)];
  const notes = [pointing(80, 100, 60, 200, 102, 'SUP'), pointing(100, 400, 140, 500, 102, 'RET'), pointing(80, 100, 260, 200, 300, 'SUP'), pointing(80, 300, 260, 400, 300, 'SUP'),
    pointing(100, 100, 360, 200, 400, 'RET'), pointing(100, 300, 360, 400, 400, 'RET')];
  assert.deepEqual(sizes(page(pipes, notes), [stretched('red', [[0, 100], [900, 100]]), stretched('blue', [[0, 104], [900, 104]])]), { red: ['80 label'], blue: ['100 label'] });
});

test('insulation around a pipe is not taken for its wall', () => {
  const insulated = (y, w) => [...walls(y, w), ...walls(y, w + 2)];
  const ev = page([...insulated(100, 3.2), ...insulated(108, 3.2), ...insulated(300, 1.2)], [pointing(150, 100, 60, 200, 100), pointing(50, 100, 260, 200, 300)]);
  const out = sizes(ev, [stretched('a', [[0, 100], [900, 100]]), stretched('beside', [[0, 108], [900, 108]]), stretched('small', [[300, 300], [900, 300]])], { n: 150 });
  assert.equal(out.a[0], '150 label');
  assert.match(out.beside[0], /^150/);
  assert.match(out.small[0], /^50/);
});

test('a width that fits two sizes takes the one next to it on the route', () => {
  const v = (x, y1, y2, w) => [line(x - w / 2, y1, x - w / 2, y2, 0.3), line(x + w / 2, y1, x + w / 2, y2, 0.3)];
  const pipes = [...walls(100, 0.72, PIPE, 300), ...v(300, 100, 300, 0.72), ...walls(500, 0.72), ...walls(600, 0.72), ...walls(700, 3.24)];
  const notes = [pointing(32, 100, 60, 200, 100), pointing(25, 100, 460, 200, 500), pointing(25, 100, 560, 200, 600), pointing(32, 400, 560, 500, 600), pointing(150, 100, 660, 200, 700)];
  assert.deepEqual(sizes(page(pipes, notes), [stretched('r', [[0, 100], [300, 100], [300, 300]])], { n: 150 }).r[1].split(' ')[0], '32');
});

test('a leader at the very end of a pipe finds the pipe, not the short lines across its end', () => {
  const v = [line(299, 100, 299, 400, 0.3), line(301, 100, 301, 400, 0.3)];
  const across = [98, 100, 102].map((y) => line(296, y, 304, y, 0.3));
  const ev = page([...v, ...across, ...walls(600, 5)], [pointing(50, 100, 40, 300, 100), pointing(150, 100, 560, 200, 600)]);
  assert.deepEqual(sizes(ev, [stretched('r', [[300, 100], [300, 400]])]), { r: ['50 label'] });
});
