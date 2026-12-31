// castLabs' signing tool on a machine whose Python went away (2026-12-30: every engine since 1 December went unsigned on
// the Mac, because the tool's folder pointed at a Homebrew Python that had been removed, and making it again failed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Evs, type Run } from '../src/evs.ts';

test('a tool folder whose Python is gone is made afresh (a real Python)', { skip: process.platform === 'win32' || !existsSync('/usr/bin/python3') }, async () => {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'evsi-')), 'evs');
  mkdirSync(path.join(dir, 'bin'), { recursive: true });
  for (const n of ['python', 'python3', 'python3.14']) symlinkSync('/nowhere/python3.14', path.join(dir, 'bin', n));
  writeFileSync(path.join(dir, 'pyvenv.cfg'), 'home = /nowhere\n');
  let pip = 0;
  const run: Run = async (cmd, args) => {
    if (args.includes('pip')) { pip++; return { code: 0, text: '' }; }   // no network in a test
    try { execFileSync(cmd, args, { stdio: 'pipe' }); return { code: 0, text: '' }; } catch (e) { return { code: 1, text: String(e) }; }
  };
  assert.equal(await new Evs({ dir, platform: 'darwin', run, log: () => {} }).ensure(), true);
  assert.equal(pip, 1);
  execFileSync(path.join(dir, 'bin', 'python3'), ['-c', 'print(1)']);
});

test('two asks at once install it once: a second one never wipes the folder under the first', async () => {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'evsi-')), 'evs');
  let venvs = 0;
  const run: Run = async (_c, args) => { if (args.includes('venv')) venvs++; await new Promise((r) => setTimeout(r, 20)); return { code: 0, text: '' }; };
  const a = new Evs({ dir, platform: 'darwin', run, log: () => {} }), b = new Evs({ dir, platform: 'darwin', run, log: () => {} });
  assert.deepEqual(await Promise.all([a.ensure(), b.ensure(), a.ensure()]), [true, true, true]);
  assert.equal(venvs, 1);
});

test('a tool that works is left alone', async () => {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'evsi-')), 'evs');
  mkdirSync(path.join(dir, 'bin'), { recursive: true }); writeFileSync(path.join(dir, 'bin', 'python3'), '');
  const ran: string[] = [];
  const run: Run = async (_c, args) => { ran.push(args.join(' ')); return { code: 0, text: '' }; };
  assert.equal(await new Evs({ dir, platform: 'darwin', run, log: () => {} }).ensure(), true);
  assert.deepEqual(ran, ['-c import castlabs_evs']);
});
