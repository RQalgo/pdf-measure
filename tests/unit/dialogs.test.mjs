import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, validateFields } from '../../js/ui/dialogs.js';

test('parseNumber reads what people type', () => {
  assert.equal(parseNumber('12.5'), 12.5);
  assert.equal(parseNumber(' 12,5 '), 12.5);
  assert.equal(parseNumber('-3'), -3);
  assert.equal(parseNumber('.5'), 0.5);
  assert.equal(parseNumber('8400'), 8400);
  for (const bad of ['', 'abc', '1e5', '1.2.3', '12 mm', '--1', '0x10', 'Infinity']) {
    assert.ok(Number.isNaN(parseNumber(bad)), bad);
  }
});

const fields = [
  { name: 'name', label: 'Name', type: 'text' },
  { name: 'n', label: 'Scale 1:', type: 'number', min: 1, max: 5000 },
  { name: 'kind', label: 'Kind', type: 'select', options: ['a', 'b'] },
  { name: 'note', label: 'Note', required: false },
];

test('valid input becomes typed values', () => {
  const { values, errors } = validateFields(fields, { name: '  Riser A ', n: '100', kind: 'b', note: '' });
  assert.deepEqual(errors, {});
  assert.deepEqual(values, { name: 'Riser A', n: 100, kind: 'b', note: '' });
});

test('required fields, numbers and ranges produce messages that say what to do', () => {
  const { errors } = validateFields(fields, { name: '', n: 'abc', kind: 'a' });
  assert.match(errors.name, /^Enter a value for name/);
  assert.match(errors.n, /Enter a number/);
  assert.equal(errors.note, undefined);
  assert.match(validateFields(fields, { name: 'x', n: '0.5', kind: 'a' }).errors.n, /at least 1/);
  assert.match(validateFields(fields, { name: 'x', n: '9999', kind: 'a' }).errors.n, /at most 5000/);
  assert.match(validateFields(fields, { name: 'x', n: '', kind: 'a' }).errors.n, /Enter a value/);
});

test('custom validators run on valid values and see all values', () => {
  const f = [
    { name: 'a', label: 'A', type: 'number' },
    { name: 'b', label: 'B', type: 'number', validate: (v, all) => (v <= all.a ? 'B must be greater than A.' : null) },
  ];
  assert.equal(validateFields(f, { a: '5', b: '3' }).errors.b, 'B must be greater than A.');
  assert.deepEqual(validateFields(f, { a: '5', b: '6' }).errors, {});
  assert.equal(validateFields(f, { a: '5', b: 'x' }).errors.b.startsWith('Enter a number'), true);
});

test('an empty optional number is null', () => {
  const { values, errors } = validateFields([{ name: 'n', label: 'N', type: 'number', required: false }], { n: '' });
  assert.deepEqual(errors, {});
  assert.equal(values.n, null);
});
