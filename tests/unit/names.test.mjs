import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayName, naturalCompare, pageSizeLabel, shortenName, tabLabels } from '../../js/ui/names.js';

const POINTS = (mm) => (mm * 72) / 25.4;

test('natural sort puts numbers in numeric order and ignores case', () => {
  const names = ['XX-12345 Level 2 Sheet 10.pdf', 'xx-12345 level 2 sheet 2.pdf', 'XX-12345 Level 2 Sheet 1.pdf', 'B1.pdf', 'A10.pdf', 'a9.pdf'];
  assert.deepEqual([...names].sort(naturalCompare), [
    'a9.pdf', 'A10.pdf', 'B1.pdf',
    'XX-12345 Level 2 Sheet 1.pdf', 'xx-12345 level 2 sheet 2.pdf', 'XX-12345 Level 2 Sheet 10.pdf',
  ]);
  assert.equal(naturalCompare('a.pdf', 'a.pdf'), 0);
  assert.notEqual(naturalCompare('a.pdf', 'A.pdf'), 0, 'names that differ only in case still have a stable order');
});

test('display name drops .pdf but never leaves nothing', () => {
  assert.equal(displayName('Plan 1.PDF'), 'Plan 1');
  assert.equal(displayName('.pdf'), '.pdf');
  assert.equal(displayName('notes.txt'), 'notes.txt');
});

test('shortening cuts the middle, keeps the end, and leaves short names alone', () => {
  assert.equal(shortenName('Plan 1', 26), 'Plan 1');
  const a = shortenName(displayName('XX-12345 Sample Level 2 Sheet 1.pdf'), 26);
  const b = shortenName(displayName('XX-12345 Sample Level 2 Sheet 2.pdf'), 26);
  assert.equal(a.length, 26);
  assert.match(a, /^XX-12345 S….*Sheet 1$/);
  assert.match(b, /Sheet 2$/);
  assert.notEqual(a, b);
  assert.equal(shortenName('x'.repeat(26), 26).length, 26);
  assert.equal(shortenName('x'.repeat(27), 26).length, 26);
});

test('shortening does not split a character made of two code units', () => {
  const out = shortenName('\u{1F4D0}'.repeat(40), 10);
  assert.equal(Array.from(out).length, 10);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(out));
});

test('page size labels name the sheet and the orientation', () => {
  assert.equal(pageSizeLabel(POINTS(420), POINTS(297)), 'A3 landscape');
  assert.equal(pageSizeLabel(POINTS(297), POINTS(420)), 'A3 portrait');
  assert.equal(pageSizeLabel(841.89, 595.28), 'A4 landscape');
  assert.equal(pageSizeLabel(POINTS(1189), POINTS(841)), 'A0 landscape');
  assert.equal(pageSizeLabel(POINTS(216), POINTS(279)), 'Letter portrait');
});

test('page size labels tolerate small errors and give millimetres for other sizes', () => {
  assert.equal(pageSizeLabel(POINTS(419), POINTS(298.5)), 'A3 landscape');
  assert.equal(pageSizeLabel(POINTS(1500), POINTS(900)), '1500 × 900 mm');
  assert.equal(pageSizeLabel(POINTS(300), POINTS(300)), '300 × 300 mm');
  assert.equal(pageSizeLabel(POINTS(210), POINTS(210)), '210 × 210 mm');
});

test('tab labels drop the start the names share, at a word boundary, and keep what tells them apart', () => {
  const names = [1, 2, 10, 25].map((n) => `XX-12345 Sample Level 2 Sheet ${n}.pdf`);
  assert.deepEqual(tabLabels(names), ['\u2026Level 2 Sheet 1', '\u2026Level 2 Sheet 2', '\u2026Level 2 Sheet 10', '\u2026Level 2 Sheet 25']);
  const mixed = ['XX-12345 Sample Level 2 Sheet 1.pdf', 'XX-12345 Sample Level 3 Sheet 1.pdf'];
  assert.deepEqual(tabLabels(mixed), ['\u2026Level 2 Sheet 1', '\u2026Level 3 Sheet 1']);
});

test('tab labels leave names alone when they share little, and cut long ones in the middle', () => {
  assert.deepEqual(tabLabels(['Ground floor.pdf', 'Roof.pdf']), ['Ground floor', 'Roof']);
  assert.deepEqual(tabLabels(['only one.pdf']), ['only one']);
  const unrelated = tabLabels(['A very long and detailed drawing name for the east wing.pdf', 'Another very long drawing name for the west wing.pdf'], 26);
  assert.ok(unrelated.every((l) => Array.from(l).length <= 26));
  assert.match(unrelated[0], /\u2026/);
  assert.match(unrelated[0], /wing$/);
});

test('tab labels never shrink a name to almost nothing', () => {
  const labels = tabLabels(['Project Alpha Sheet 1.pdf', 'Project Alpha Sheet 2.pdf']);
  assert.ok(labels.every((l) => l.length >= 10), labels.join(' | '));
  assert.notEqual(labels[0], labels[1]);
  assert.deepEqual(tabLabels(['Same.pdf', 'Same.pdf']), ['Same', 'Same']);
});

const noDuplicates = (labels) => assert.equal(new Set(labels).size, labels.length, labels.join(' | '));

test('names that differ only in a number near the start get different labels showing the number', () => {
  const labels = tabLabels(['Block A 12341 Level 2 Plumbing Layout Plan.pdf', 'Block A 12342 Level 2 Plumbing Layout Plan.pdf', 'Roof.pdf']);
  noDuplicates(labels);
  assert.match(labels[0], /12341/);
  assert.match(labels[1], /12342/);
  assert.ok(labels.every((l) => Array.from(l).length <= 26));
});

test('a number in the middle still shows when an unrelated file is open', () => {
  const labels = tabLabels(['Plan A Plumbing 101 Layout Plan Level 2 Rev C Final Issue.pdf', 'Plan A Plumbing 102 Layout Plan Level 2 Rev C Final Issue.pdf', 'Roof.pdf']);
  noDuplicates(labels);
  assert.match(labels[0], /101/);
  assert.match(labels[1], /102/);
  assert.equal(labels[2], 'Roof');
  assert.ok(labels.every((l) => Array.from(l).length <= 26));
});

test('labels of different files differ in many shapes of name set', () => {
  const sets = [
    [1, 2, 3].map((n) => `Drawing ${n}0 of a very long project name that goes on and on.pdf`),
    ['A very long project name that goes on and on 1.pdf', 'A very long project name that goes on and on 2.pdf', 'Short.pdf'],
    ['x'.repeat(40) + 'a.pdf', 'x'.repeat(40) + 'b.pdf', 'a' + 'x'.repeat(40) + '.pdf'],
    ['Level 1 Plan Plumbing Block A Phase 2 Rev A.pdf', 'Level 1 Plan Plumbing Block B Phase 2 Rev A.pdf', 'Level 1 Plan Plumbing Block A Phase 3 Rev A.pdf'],
    Array.from({ length: 25 }, (_, i) => `Block A ${12300 + i} Level 2 Plumbing Layout Plan.pdf`),
    [...Array.from({ length: 4 }, (_, i) => `Block A ${12300 + i} Level 2 Plumbing Layout Plan.pdf`), 'Roof.pdf'],
  ];
  for (const names of sets) {
    const labels = tabLabels(names);
    noDuplicates(labels);
    assert.ok(labels.every((l) => Array.from(l).length <= 26), labels.join(' | '));
  }
});

test('the same name twice stays the same label (nothing to tell them apart)', () => {
  assert.deepEqual(tabLabels(['Same.pdf', 'Same.pdf', 'Other.pdf']), ['Same', 'Same', 'Other']);
});
