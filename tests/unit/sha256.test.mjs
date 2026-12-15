import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { sha256Hex, sha256Pure } from '../../js/core/sha256.js';

const ref = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('known vectors', () => {
  assert.equal(sha256Pure(new Uint8Array(0)), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Pure(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('pure version matches node:crypto at every padding boundary and on large input', () => {
  for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 1000, 100_003]) {
    const bytes = new Uint8Array(randomBytes(n));
    assert.equal(sha256Pure(bytes), ref(bytes), `length ${n}`);
  }
});

test('sha256Hex uses the platform implementation and falls back when it is missing', async () => {
  const bytes = new Uint8Array(randomBytes(5000));
  assert.equal(await sha256Hex(bytes), ref(bytes));
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  try {
    assert.equal(await sha256Hex(bytes), ref(bytes));
  } finally {
    Object.defineProperty(globalThis, 'crypto', original);
  }
});
