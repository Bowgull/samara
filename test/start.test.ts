// The front door: one "main" for both machines (2026-11-29, his Mac ran the PC's Samara from 1.64.0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('package.json starts the front door, never one machine\'s Samara', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.main, 'src/start.ts');
});

test('the front door sends the Mac to mac.ts and everything else to pc.ts', () => {
  const src = readFileSync('src/start.ts', 'utf8');
  assert.match(src, /process\.platform === 'darwin'\) await import\('\.\/mac\.ts'\)/);
  assert.match(src, /else await import\('\.\/pc\.ts'\)/);
});
