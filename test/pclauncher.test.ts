// The PC was stuck on 1.63.0 from November (2026-12-30): the installed updater and the installed launcher (Samara.exe)
// both look for file names from before Samara had its own repo, and releases from 1.64.0 on carried neither. The
// installed ones cannot be changed from here, so every release must carry what they look for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LAUNCHER_FILES, missingFor } from '../src/pcupdate.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const OLD = ['A', 'ANG'].join('');

test('this Samara has every file the PC launcher looks for', () => {
  assert.deepEqual([...LAUNCHER_FILES], ['src/main.ts', 'src/samara.ts']);
  assert.deepEqual(missingFor(ROOT), []);
});

test('a really packed release carries them', { skip: process.platform === 'win32' }, () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'pclr-'));
  const newest: string = JSON.parse(readFileSync(path.join(ROOT, 'releases.json'), 'utf8')).versions.at(-1).semver;
  const key = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const r = spawnSync(process.execPath, ['--no-warnings', 'tools/release/samara-release.mjs', newest, out], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, SAMARA_RELEASE_KEY: key } });
  assert.equal(r.status, 0, r.stderr);
  const inside = spawnSync('tar', ['-tzf', path.join(out, 'samara-bundle.tgz')], { encoding: 'utf8' }).stdout.split('\n').map((f) => f.replace(/^\.\//, ''));
  for (const f of LAUNCHER_FILES) assert.ok(inside.includes(f), f);
});

// The real files run by plain Node, with stand-ins for what they start: which one runs, and nothing else.
function starts(file: string, env: Record<string, string>, companion = true): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pcl-')), home = path.join(dir, 'home');
  mkdirSync(path.join(dir, 'src')); mkdirSync(path.join(home, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}'); writeFileSync(path.join(home, 'package.json'), '{"type":"module"}');
  for (const f of [file, 'dirs.ts']) cpSync(path.join(ROOT, 'src', f), path.join(dir, 'src', f));
  writeFileSync(path.join(dir, 'src', 'start.ts'), "console.log('SAMARA');");
  if (companion) writeFileSync(path.join(home, 'src', 'main.ts'), "console.log('COMPANION');");
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/SHELL_HOME|SAMARA_APART/.test(k)));
  const r = spawnSync(process.execPath, ['--no-warnings', path.join('src', file)], { cwd: dir, encoding: 'utf8', env: { ...clean, [OLD + '_SHELL_HOME']: home, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test('samara.ts starts Samara', () => assert.equal(starts('samara.ts', { [OLD + '_SAMARA_APART']: '1' }), 'SAMARA'));
test('main.ts starts the companion\'s own windows when Samara runs apart, from the companion\'s folder', () => {
  assert.equal(starts('main.ts', { [OLD + '_SAMARA_APART']: '1' }), 'COMPANION');
});
test('main.ts starts nothing when Samara runs apart and the companion\'s windows are gone: never a second Samara', () => {
  assert.equal(starts('main.ts', { [OLD + '_SAMARA_APART']: '1' }, false), '');
});
test('main.ts is Samara when the launcher runs one program for both', () => {
  assert.equal(starts('main.ts', { [OLD + '_SAMARA_APART']: '0' }), 'SAMARA');
});
