import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDoc, createRoute } from '../../js/core/model.js';
import { match } from '../../js/core/project.js';
import {
  changeNotes, contentText, describeDoc, droppedPages, formatBytes, pageList,
} from '../../js/ui/save-text.js';

const A4 = { width: 595, height: 842 };
const A3 = { width: 842, height: 1191 };
const mk = (name, fp, sizes) => createDoc({ name, byteLength: 1_500_000, fingerprint: fp.repeat(64), pageSizes: sizes });
const route = () => createRoute({ name: 'r', color: '#000', points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 5, y: 5 }] });

test('contentText counts routes and quick measures', () => {
  const d = mk('a.pdf', 'a', [A4, A4]);
  assert.equal(contentText(d), 'no measurements');
  d.pages[0].routes.push(route());
  assert.equal(contentText(d), '1 route');
  d.pages[1].routes.push(route(), route());
  d.pages[1].measures.push({ id: 'q', scaleId: null, a: { x: 0, y: 0 }, b: { x: 1, y: 1 } });
  assert.equal(contentText(d), '3 routes, 1 quick measure');
  assert.equal(describeDoc(d), '3 routes, 1 quick measure, 2 pages, 1.5 MB');
});

test('formatBytes and pageList', () => {
  assert.equal(formatBytes(12), '12 bytes');
  assert.equal(formatBytes(48_200), '48 KB');
  assert.equal(formatBytes(4_250_000), '4.3 MB');
  assert.equal(pageList([1]), 'page 2');
  assert.equal(pageList([1, 2]), 'pages 2 and 3');
  assert.equal(pageList([1, 2, 4]), 'pages 2, 3 and 5');
});

test('changeNotes explains page count, dropped pages and size changes', () => {
  const saved = mk('P.pdf', 'a', [A4, A4, A4, A4]);
  saved.pages[3].routes.push(route());
  const open = mk('P.pdf', 'b', [A4, A3]);
  const [entry] = match([saved], [open]);
  assert.deepEqual(droppedPages(entry), [3]);
  const notes = changeNotes(entry);
  assert.match(notes[0], /2 pages now; it had 4 when saved/);
  assert.match(notes[1], /page 4 have no page to go on/);
  assert.match(notes[2], /Page 2 is a different size now \(A4 before, A3 now\)/);
  assert.equal(notes.length, 3);
  assert.deepEqual(changeNotes({ open: null }), []);
});

test('many resized pages are summarised', () => {
  const saved = mk('P.pdf', 'a', Array(6).fill(A4));
  const open = mk('P.pdf', 'b', Array(6).fill(A3));
  const notes = changeNotes(match([saved], [open])[0]);
  assert.equal(notes.length, 4);
  assert.match(notes[3], /3 more pages are a different size too/);
});

test('formatWhen reads in plain words and copes with bad input', async () => {
  const { formatWhen } = await import('../../js/ui/save-text.js');
  assert.match(formatWhen('2026-12-16T10:30:00Z'), /^1[56] Dec 2026, \d\d:\d\d$/);
  assert.equal(formatWhen('nonsense'), '');
  assert.equal(formatWhen(null), '');
});
