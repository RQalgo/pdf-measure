import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, validateFields } from '../../js/ui/dialogs.js';

test('parseNumber reads what people type', () => {
  assert.equal(parseNumber('12.5'), 12.5);
  assert.equal(parseNumber(' 12.5 '), 12.5);
  assert.equal(parseNumber('-3'), -3);
  assert.equal(parseNumber('.5'), 0.5);
  assert.equal(parseNumber('5600'), 5600);
  for (const bad of ['', 'abc', '1e5', '1.2.3', '12 mm', '--1', '0x10', 'Infinity', '12,5', '5,6', '1,23,456', '5,60', '1,2345', ',5', '5,600,', '1,234,5', '0,500', '00,500']) {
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

test('a comma is a thousands separator only in exact groups of three digits', () => {
  assert.equal(parseNumber('5,600'), 5600);
  assert.equal(parseNumber('1,234.5'), 1234.5);
  assert.equal(parseNumber('72,725'), 72725);
  assert.equal(parseNumber('-1,000,000'), -1000000);
});

test('a comma that is not a thousands separator is refused with a hint, never guessed', () => {
  const f = [{ name: 'n', label: 'Length', type: 'number' }];
  for (const text of ['12,5', '5,6', '1,23']) {
    assert.equal(validateFields(f, { n: text }).errors.n, 'Use a point for decimals, for example 12.5.', text);
  }
  assert.deepEqual(validateFields(f, { n: '5,600' }), { values: { n: 5600 }, errors: {} });
  assert.match(validateFields(f, { n: 'abc' }).errors.n, /^Enter a number/);
});

test('a password is taken exactly as typed, spaces included', () => {
  const fields = [{ name: 'password', label: 'Password', type: 'password' }];
  assert.deepEqual(validateFields(fields, { password: '  two words ' }).values, { password: '  two words ' });
  assert.match(validateFields(fields, { password: '' }).errors.password, /Enter a value/);
});
