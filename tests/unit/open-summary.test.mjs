import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alreadyOpenSummary, failureSummary, reasonFor } from '../../js/ui/open-summary.js';

test('one failure keeps its own sentence', () => {
  const message = '“notes.txt” is not a PDF file. Choose a file that ends in .pdf.';
  assert.equal(failureSummary([{ name: 'notes.txt', reason: reasonFor('not-pdf'), message }]), message);
});

test('several failures name every file with its reason', () => {
  const text = failureSummary([
    { name: 'a.docx', reason: reasonFor('not-pdf'), message: '' },
    { name: 'b.pdf', reason: reasonFor('damaged'), message: '' },
    { name: 'c.pdf', reason: reasonFor('password'), message: '' },
  ]);
  assert.equal(text.split('\n')[0], '3 files could not be opened:');
  assert.match(text, /“a\.docx”: not a PDF file/);
  assert.match(text, /“b\.pdf”: could not be read/);
  assert.match(text, /“c\.pdf”: password not entered/);
});

test('a long list of failures is cut after five names and says how many more', () => {
  const failures = Array.from({ length: 8 }, (_, i) => ({ name: `f${i}.pdf`, reason: reasonFor('empty'), message: '' }));
  const lines = failureSummary(failures).split('\n');
  assert.equal(lines.length, 1 + 5 + 1);
  assert.equal(lines.at(-1), 'and 3 more');
});

test('already-open wording for one file and for many', () => {
  assert.equal(alreadyOpenSummary([{ name: 'a.pdf', openAs: 'a.pdf' }]), '“a.pdf” is already open.');
  assert.equal(alreadyOpenSummary([{ name: 'copy.pdf', openAs: 'a.pdf' }]), '“copy.pdf” is already open as “a.pdf”.');
  assert.match(alreadyOpenSummary([{ name: 'a.pdf', openAs: 'a.pdf' }, { name: 'b.pdf', openAs: 'b.pdf' }]), /^2 files were already open: .a\.pdf., .b\.pdf.\.$/);
});
