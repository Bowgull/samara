import { test } from 'node:test';
import assert from 'node:assert/strict';
import { macShort } from '../src/memshort.ts';

test('the pressure level alone still counts', () => {
  assert.equal(macShort('2\ntotal = 4096.00M  used = 0.00M  free = 4096.00M  (encrypted)\n'), true);
  assert.equal(macShort('4\n'), true);
});

test('heavy swap counts even when the level reads normal (the 8 GB MacBook, 2026-11-30)', () => {
  assert.equal(macShort('1\ntotal = 4096.00M  used = 3076.50M  free = 1019.50M  (encrypted)\n'), true);
  assert.equal(macShort('1\ntotal = 4.00G  used = 2.00G  free = 2.00G\n'), true);
});

test('light swap and a normal level is fine', () => {
  assert.equal(macShort('1\ntotal = 2048.00M  used = 512.25M  free = 1535.75M  (encrypted)\n'), false);
  assert.equal(macShort('1\ntotal = 0.00M  used = 0.00M  free = 0.00M\n'), false);
});

test('an unreadable answer counts as fine', () => {
  assert.equal(macShort(''), false);
  assert.equal(macShort('garbage'), false);
});
