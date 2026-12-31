// The update engine's install paths (2026-10-30): the Mac's one staged Samara (code, engine, or both), the PC's two
// sources, castLabs' signing and its Terminal sign-in, and the sealed engine releases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { macUpdateScript } from '../src/macupdate.ts';
import { MacEngine, MacPaths, MacSamara, MacStage, retireCopy, type RunScript } from '../src/macsource.ts';
import { Evs, macSigninScript, pcSigninCommand, readSigning, readVerify, type Run } from '../src/evs.ts';
import { behindMs, behindWords, checkEngineManifest, latestEngine } from '../src/enginerelease.ts';
import { engineGroups, pcEngine, pcSamara } from '../src/pcsource.ts';
import { UpdateEngine } from '../src/updateengine.ts';
import { readFuses, SENTINEL } from '../src/fusewire.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUB = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const seal = (o: object) => { const text = JSON.stringify(o, null, 1); return { text, sig: sign(null, Buffer.from(text), privateKey).toString('base64') }; };
const ZIP = Buffer.from('pretend engine zip');
const engineManifest = (v = '44.9.3', extra: object = {}) => ({ v: 1, app: 'engine', version: v, castlabs: `v${v}+wvcus`, chrome: '152.0.7977.167', published: '2026-10-22T21:31:20Z', at: '2026-10-30T09:17:00Z',
  assets: [{ platform: 'darwin-x64', file: `castlabs-${v}-darwin-x64.zip`, sha256: createHash('sha256').update(ZIP).digest('hex'), bytes: ZIP.length }], ...extra });
const res = (body: string | Buffer, ok = true) => ({ ok, status: ok ? 200 : 404, text: async () => String(body),
  body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(Buffer.from(body))); c.close(); } }) });

// ---------------------------------------------------------------- the Mac's script
const base = { bundle: '/x/samara-1.24.0.tgz', version: '1.24.0', commit: 'a'.repeat(40) };
const bashOk = (s: string) => { const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'ip-')), 'u.sh'); writeFileSync(f, s); execFileSync('bash', ['-n', f]); return f; };

test('Mac script: code only, engine only, or both; anything else is refused', () => {
  const engine = { app: "/Users/x/Library/Application Support/Samara/browser/engines/castlabs-44.9.3/Electron.app", version: '44.9.3' };
  const code = macUpdateScript(base), eng = macUpdateScript({ ...base, bundle: '', commit: 'b'.repeat(12), engine }), both = macUpdateScript({ ...base, engine });
  for (const s of [code, eng, both]) bashOk(s);
  assert.match(code, /VERSION='1\.24\.0'; BUNDLE='\/x\/samara-1\.24\.0\.tgz'; ENGINE=''/);
  assert.match(eng, /VERSION='1\.24\.0\+44\.9\.3'; BUNDLE=''; ENGINE='\/Users\/x\/Library\/Application Support/);
  assert.match(both, /"engine":"44\.9\.3"/);
  assert.throws(() => macUpdateScript({ ...base, bundle: '' }), 'no code and no engine is nothing to do');
  assert.throws(() => macUpdateScript({ ...base, engine: { app: '/tmp/evil.sh', version: '44.9.3' } }));
  assert.throws(() => macUpdateScript({ ...base, engine: { ...engine, version: '44.9.3; rm -rf ~' } }));
});

test('Mac script: an engine not signed for video is never put in; the video signature comes before the Mac\'s own', () => {
  const s = macUpdateScript({ ...base, engine: { app: '/e/Electron.app', version: '44.9.3' } });
  assert.match(s, /Electron Framework\.sig" \] \|\| \{ echo "The new engine is not signed for video\."; exit 1; \}/);
  assert.ok(s.indexOf('Electron Framework.sig') < s.indexOf('sign_app "$NEWAPP"'));
  // A failed trial puts the engine on its own list, the code on its own.
  assert.match(s, /\[ -n "\$EV" \] && echo "\$EV" >> "\$BR\/failed-engines\.txt"/);
});

// Runs the Mac script for real: a Mac only (GitHub's Windows machine has no codesign; 2026-10-30, the release gate).
test('Mac script with an engine: the stage refuses to build when the engine is not signed (run for real)', { skip: process.platform !== 'darwin' && 'the Mac script runs on a Mac' }, () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'ip-home-'));
  const app = path.join(home, 'castlabs', 'Electron.app'); mkdirSync(app, { recursive: true });
  const f = bashOk(macUpdateScript({ ...base, bundle: '', where: { dir: path.join(home, 'new'), name: 'Test', id: 'a.b' }, engine: { app, version: '44.9.3' } }));
  let out = ''; try { execFileSync('bash', [f, 'prepare'], { env: { ...process.env, HOME: home }, stdio: 'pipe' }); } catch (e) { out = String((e as { stdout: Buffer }).stdout); }
  assert.match(out, /not signed for video/);
});

// ---------------------------------------------------------------- the Mac's stage
const macHome = () => {
  const l = mkdtempSync(path.join(os.tmpdir(), 'ip-l-')); const p = new MacPaths(l);
  mkdirSync(p.br, { recursive: true });
  writeFileSync(p.installed, JSON.stringify({ version: '1.23.0', commit: 'c'.repeat(12), status: 'good' }));
  return p;
};
/** A pretend prepare: writes staged/version the way the script does. */
const fakeRun = (p: MacPaths, calls: string[], code = 0): RunScript => async (script, phase) => {
  calls.push(phase);
  if (phase === 'prepare' && code === 0) {
    const text = readFileSync(script, 'utf8'), v = /VERSION='([^']+)'/.exec(text)![1]!, slot = /STAGE="\$BR\/(staged(?:-next)?)"/.exec(text)![1]!;
    mkdirSync(path.join(p.br, slot, 'Samara.app'), { recursive: true }); writeFileSync(path.join(p.br, slot, 'version'), v);
  }
  return code;
};

test('Mac stage: one build holds whatever is ready; a change rebuilds; swap only once ready', async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  assert.deepEqual(await st.swap(), { ok: false, why: 'The update is not ready yet. It will show up again when it is.' });
  st.engine = { version: '44.9.3', app: '/e/Electron.app' };
  await st.build();
  assert.equal(st.key(), '1.23.0+44.9.3', 'engine only: on the Samara he runs');
  assert.ok(st.ready());
  st.samara = { m: { version: '1.24.0', commit: 'd'.repeat(40), notes: [], at: '' } as never, bundle: '/x/samara-1.24.0.tgz' };
  assert.ok(st.ready(), 'sheet 114: the ready one stays ready while the new piece is made');
  await st.build();
  assert.equal(st.key(), '1.24.0+44.9.3'); assert.ok(st.ready()); assert.equal(st.readySamara?.m.version, '1.24.0');
  writeFileSync(p.script, '#!/bin/bash\necho changed');
  assert.ok(!st.ready(), 'a script changed after it was built is never run');
  await st.build(); assert.ok(!st.ready(), 'and not rebuilt over silently either (same key)');
  assert.deepEqual(calls, ['prepare', 'prepare']);
});

test('Sheet 114, Mac: a newer release keeps the ready one on the key, is made behind it, then takes its place', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  let release: (() => void) | null = null;
  const run = fakeRun(p, calls);
  // The build behind waits until the test lets it finish, so what the key shows meanwhile can be looked at.
  const slow: RunScript = async (script, phase, log) => { if (phase === 'prepare' && script.endsWith('update-next.sh')) await new Promise<void>((r) => { release = r; }); return run(script, phase, log); };
  const st = new MacStage(p, { run: slow, log: () => {}, changed: () => {} });
  const rel = (v: string) => ({ m: { version: v, name: 'Gojo', commit: 'd'.repeat(40), notes: [`what ${v} brings`], at: '2026-10-31T10:00:00Z' } as never, bundle: `/x/samara-${v}.tgz` });
  const samara = new MacSamara(p, st, { fetch: (async () => res('', false)) as never, log: () => {}, changed: () => {} });
  st.samara = rel('1.27.0'); await st.build();
  assert.equal(samara.ready()?.version, '1.27.0'); assert.equal(samara.ready()?.coming, undefined);
  // 1.27.1 comes out: the key stays on 1.27.0 and says 1.27.1 is getting ready behind it.
  st.samara = rel('1.27.1'); const building = st.build();
  for (let i = 0; i < 100 && !release; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(st.ready(), 'the key never goes away');
  assert.deepEqual(samara.ready()?.coming, { next: '1.27.1', now: '1.27.0' });
  assert.equal(samara.ready()?.version, '1.27.0', 'Restart now still puts in 1.27.0');
  assert.match(readFileSync(p.script, 'utf8'), /VERSION='1\.27\.0'/, 'the script Restart now runs is still the ready one');
  const card = new UpdateEngine({ sources: [samara], moment: () => ({ now: new Date(), idleSeconds: 0, inCall: false, inGame: false }), overnight: () => false, changed: () => {}, restart: () => {} }).card();
  assert.deepEqual(card?.coming, { next: '1.27.1', now: '1.27.0' });
  release!(); await building;
  // Ready: 1.27.1 takes the key, made in staged-next and moved to staged; the old staged copy is deleted (never the Trash).
  assert.equal(samara.ready()?.version, '1.27.1'); assert.equal(samara.ready()?.coming, undefined);
  assert.match(readFileSync(p.script, 'utf8'), /VERSION='1\.27\.1'/); assert.match(readFileSync(p.script, 'utf8'), /STAGE="\$BR\/staged"/);
  assert.equal(readFileSync(p.staged, 'utf8'), '1.27.1');
  assert.ok(!existsSync(path.join(p.br, 'staged-next'))); assert.ok(!existsSync(path.join(p.br, 'old')), 'deleted, not set aside');
});

test('Sheet 114, Mac: Restart now while the newer one is made puts in the ready one, and nothing moves under it', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  let release: (() => void) | null = null;
  const run = fakeRun(p, calls);
  const slow: RunScript = async (script, phase, log) => { if (phase === 'prepare' && script.endsWith('update-next.sh')) await new Promise<void>((r) => { release = r; }); return run(script, phase, log); };
  const st = new MacStage(p, { run: slow, log: () => {}, changed: () => {} });
  const rel = (v: string) => ({ m: { version: v, commit: 'd'.repeat(40), notes: [], at: '' } as never, bundle: `/x/samara-${v}.tgz` });
  st.samara = rel('1.27.0'); await st.build();
  st.samara = rel('1.27.1'); const building = st.build();
  for (let i = 0; i < 100 && !release; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await st.swap(), { ok: true });
  release!(); await building;
  assert.equal(readFileSync(p.staged, 'utf8'), '1.27.0', 'the staged copy being put in is left alone');
  assert.match(readFileSync(p.script, 'utf8'), /VERSION='1\.27\.0'/);
  assert.ok(!existsSync(path.join(p.br, 'old')));
});

test('Sheet 114, Mac: skipping the one on the key keeps the newer one coming', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const samara = new MacSamara(p, st, { fetch: (async () => res('', false)) as never, log: () => {}, changed: () => {} });
  st.samara = { m: { version: '1.27.0', commit: 'd'.repeat(40), notes: [], at: '' } as never, bundle: '/x/a.tgz' }; await st.build();
  st.samara = { m: { version: '1.27.1', commit: 'e'.repeat(40), notes: [], at: '' } as never, bundle: '/x/b.tgz' };
  samara.skip();
  assert.ok(samara.lists.blocked('1.27.0') && !samara.lists.blocked('1.27.1'));
  for (let i = 0; i < 100 && samara.ready()?.version !== '1.27.1'; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(samara.ready()?.version, '1.27.1');
});

test('Sheet 114, PC: the ready one stays on the key while a newer one is made in its own folder', () => {
  const su = { ready: { version: '1.27.0', name: 'Gojo', commit: 'a'.repeat(40), notes: ['x'], since: 1 }, getting: '1.27.1', canBack: () => false, current: () => '1.26.0' } as never;
  const s = pcSamara(su);
  assert.equal(s.ready()?.version, '1.27.0'); assert.deepEqual(s.ready()?.coming, { next: '1.27.1', now: '1.27.0' });
  (su as { getting: string }).getting = '';
  assert.equal(s.ready()?.coming, undefined);
  const eu = { signin: null, signinFor: null, ready: { version: '44.9.3', since: 1 }, getting: '44.10.0', behind: '', canBack: () => false } as never;
  assert.deepEqual(pcEngine(eu, { browserOpen: () => false }).ready()?.coming, { next: 'engine 44.10.0', now: 'engine 44.9.3' });
});

test('Mac stage: a failed build is not ready; a hand install (no release number) waits', async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls, 1), log: () => {}, changed: () => {} });
  st.engine = { version: '44.9.3', app: '/e/Electron.app' };
  await st.build(); assert.ok(!st.ready());
  writeFileSync(p.installed, JSON.stringify({ version: 'manual-01b3', commit: '', status: 'good' }));
  const logs: string[] = [];
  const st2 = new MacStage(p, { run: fakeRun(p, calls), log: (s) => logs.push(s), changed: () => {} });
  st2.engine = { version: '44.9.3', app: '/e/Electron.app' };
  await st2.build();
  assert.ok(!st2.ready() && /waits for the next Samara release/.test(logs.join()));
});

test('Mac engine: a sealed engine is downloaded, unpacked, signed for video, then staged; Restart now swaps once', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const m = seal(engineManifest());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'samara-v1.23.1' }, { tag_name: 'engine-v44.9.3' }, { tag_name: 'engine-v44.7.0' }]))
    : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : url.includes('chromiumdash') ? res(JSON.stringify([{ version: '153.0.1.1', time: Date.now() - 42 * 86_400_000 }])) : res('', false);
  let signed = 0;
  const evs = { verify: async () => false, sign: async () => { signed++; return 'ok'; }, loginStamp: () => 0, openSignin: async () => true, watchSignin: () => () => {} } as unknown as Evs;
  const unzip = async (_zip: string, into: string) => { mkdirSync(path.join(into, 'Electron.app'), { recursive: true }); return true; };
  const e = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip, have: () => '44.5.1', chrome: () => '150.0.1.1', pub: PUB, checkEngine: async () => true });
  await e.check('test');
  // Until the background signing and staging land (a fixed 20 ms was too short on GitHub's machines, 2026-10-30), 3 s at most.
  for (let i = 0; i < 150 && !(signed >= 1 && e.ready()); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(signed, 1);
  const o = e.ready()!;
  assert.equal(o.version, '44.9.3'); assert.equal(o.title, "Samara's engine 44.9.3");
  assert.equal(o.behind, "Your engine today is 6 weeks behind Chrome's security fixes. This one is 6 weeks behind.");
  assert.deepEqual(o.groups[0]!.items.map((i) => i.text), ["Chrome's newest security fixes.", 'Netflix and Prime keep playing in your tabs.']);
  const samara = new MacSamara(p, st, { fetch: fetch as never, log: () => {}, changed: () => {}, pub: PUB });
  const restarts: string[][] = [];
  const ue = new UpdateEngine({ sources: [samara, e], moment: () => ({ now: new Date(), idleSeconds: 0, inCall: false, inGame: false }), overnight: () => false, changed: () => {}, restart: (w) => restarts.push(w.sources) });
  assert.deepEqual(await ue.go(), { ok: true });
  assert.deepEqual(calls.filter((c) => c === 'swap'), ['swap'], 'one swap for one staged Samara');
});

test('Mac engine: when castLabs wants a sign-in, the key asks; Terminal opens; once he is in, it signs and stages', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const m = seal(engineManifest());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }])) : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : res('', false);
  let answer: 'signin' | 'ok' = 'signin', opened = 0, stopped = 0, watcher: ((ok: boolean) => void) | null = null;
  const kinds: string[] = [];
  const evs = { verify: async () => false, sign: async () => answer, loginStamp: () => 0, openSignin: async (k = 'signin') => { opened++; kinds.push(k); return true; }, watchSignin: (_s: number, done: (ok: boolean) => void) => { watcher = done; return () => { stopped++; }; } } as unknown as Evs;
  const unzip = async (_z: string, into: string) => { mkdirSync(path.join(into, 'Electron.app'), { recursive: true }); return true; };
  const e = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip, have: () => '44.5.1', pub: PUB, checkEngine: async () => true });
  await e.check('test');
  assert.equal(e.ready()?.signin, 'ask');
  const ue = new UpdateEngine({ sources: [e], moment: () => ({ now: new Date(), idleSeconds: 0, inCall: false, inGame: false }), overnight: () => true, changed: () => {}, restart: () => {} });
  assert.deepEqual(await ue.go(), { ok: false, why: 'Sign in to castLabs first, so the new engine plays video.' });
  assert.ok(await ue.signin()); assert.equal(opened, 1); assert.equal(e.ready()?.signin, 'waiting');
  // 2026-11-25 (stuck on "Signing in..." with Terminal closed, password forgotten): while it waits, Terminal opens
  // again, or castLabs' own password reset; each replaces the wait before it.
  assert.ok(await ue.signin()); assert.equal(opened, 2); assert.equal(stopped, 1, 'the first wait is stopped');
  assert.ok(await ue.signin('reset')); assert.deepEqual(kinds, ['signin', 'signin', 'reset']); assert.equal(stopped, 2);
  assert.equal(e.ready()?.signin, 'waiting');
  answer = 'ok'; watcher!(true);
  // 2026-11-25 ("I signed in but nothing happens"): the card says castLabs is signing until the engine is ready.
  assert.equal(e.ready()?.signin, 'signing');
  for (let i = 0; i < 150 && !(e.ready()?.signin === undefined && st.ready()); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(e.ready()?.signin, undefined); assert.ok(st.ready(), 'signed and staged');
});

test('Mac engine: castLabs sign-in is asked once, and a sign-in done outside Samara carries on by itself (Phase 2)', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const m = seal(engineManifest());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }])) : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : res('', false);
  let answer: 'signin' | 'ok' = 'signin', signs = 0, watches = 0, changed = 0, quiet: ((ok: boolean) => void) | null = null;
  const evs = { verify: async () => false, sign: async () => { signs++; return answer; }, loginStamp: () => 0, openSignin: async () => true, watchSignin: (_s: number, done: (ok: boolean) => void) => { watches++; quiet = done; return () => {}; } } as unknown as Evs;
  const unzip = async (_z: string, into: string) => { mkdirSync(path.join(into, 'Electron.app'), { recursive: true }); return true; };
  const e = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => { changed++; }, evs, unzip, have: () => '44.5.1', pub: PUB, checkEngine: async () => true });
  await e.check('test'); await e.check('again'); await e.check('and again');
  assert.equal(e.ready()?.signin, 'ask');
  assert.equal(signs, 1, 'not signed again while he has not signed in');
  assert.equal(watches, 1, 'one quiet watch');
  assert.equal(changed, 1, 'told once');
  answer = 'ok'; quiet!(true);
  for (let i = 0; i < 150 && !st.ready(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(e.ready()?.signin, undefined); assert.ok(st.ready(), 'signed and staged without his click');
});

test('Mac engine: a security engine that passed its safety check goes in tonight; back doors that fail it go back as shipped (Phase 2)', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const m = seal(engineManifest());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }]))
    : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : url.includes('chromiumdash') ? res(JSON.stringify([{ version: '151.0.1.1', time: Date.now() - 9 * 86_400_000 }])) : res('', false);
  const wires: string[] = [];
  const fw = (into: string) => path.join(into, 'Electron.app', 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework');
  let dir = '';
  const unzip = async (_z: string, into: string) => { dir = into; mkdirSync(path.dirname(fw(into)), { recursive: true }); writeFileSync(fw(into), Buffer.concat([Buffer.from('\xcf\xfa'), Buffer.from(SENTINEL), Buffer.from([1, 4, 0x31, 0x30, 0x31, 0x31])])); return true; };
  const evs = { verify: async () => false, sign: async () => { wires.push(readFuses(fw(dir))); return 'ok'; }, loginStamp: () => 0, openSignin: async () => true, watchSignin: () => () => {} } as unknown as Evs;
  const checked: string[] = [];
  const checkEngine = async () => { checked.push(readFuses(fw(dir))); return checked.length > 1; };
  const e = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip, have: () => '44.5.1', chrome: () => '150.0.1.1', pub: PUB, checkEngine });
  await e.check('test');
  for (let i = 0; i < 150 && !st.ready(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(wires, ['0000', '1011'], 'closed first, then as castLabs shipped it');
  assert.deepEqual(checked, ['0000', '1011'], 'checked each way');
  assert.equal(JSON.parse(readFileSync(path.join(p.br, 'engines', 'switch-order.json'), 'utf8')).stockOnly, 44, 'learned for the major');
  const o = e.ready()!;
  assert.equal(o.security, true); assert.equal(o.tonight, true, 'passed here, so it goes in tonight');
});

test('Mac engine: an engine that fails its safety check as shipped is not staged, and a new major never goes in by itself', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  for (const [have, pass] of [['44.5.1', false], ['43.9.0', true]] as const) {
    const p = macHome(), calls: string[] = [];
    const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
    const m = seal(engineManifest());
    const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }]))
      : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : url.includes('chromiumdash') ? res(JSON.stringify([{ version: '151.0.1.1', time: Date.now() - 9 * 86_400_000 }])) : res('', false);
    let signs = 0;
    const evs = { verify: async () => false, sign: async () => { signs++; return 'ok'; }, loginStamp: () => 0, openSignin: async () => true, watchSignin: () => () => {} } as unknown as Evs;
    const unzip = async (_z: string, into: string) => { mkdirSync(path.join(into, 'Electron.app'), { recursive: true }); return true; };
    let checks = 0;
    const e = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip, have: () => have, chrome: () => '150.0.1.1', pub: PUB, checkEngine: async () => { checks++; return pass; } });
    await e.check('test');
    for (let i = 0; i < 50 && !st.ready(); i++) await new Promise((r) => setTimeout(r, 20));
    if (!pass) {
      assert.equal(st.ready(), false, 'not staged'); assert.equal(e.ready(), null); assert.equal(checks, 1, 'no switches to close here, so checked once');
      await e.check('again'); assert.equal(checks, 1, 'not checked again today'); assert.equal(signs, 1, 'nor signed again');
      const e2 = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip, have: () => have, chrome: () => '150.0.1.1', pub: PUB, checkEngine: async () => { checks++; return pass; } });
      await e2.check('after a restart'); assert.equal(checks, 1, 'nor after a restart the same day');
    } else {
      const o = e.ready()!;
      assert.equal(o.security, true); assert.equal(o.tonight, undefined, 'a new major waits for his click');
    }
  }
});

// ---------------------------------------------------------------- castLabs' tool
test('castLabs: its answers are read as signed, sign in, refused (switches) or failed', () => {
  assert.equal(readSigning(0, 'Signed'), 'ok');
  assert.equal(readSigning(1, 'ValidityError: Binary signature denied'), 'denied');
  assert.equal(readSigning(1, 'Authentication failed: token expired'), 'signin');
  assert.equal(readSigning(1, 'EOFError: EOF when reading a line'), 'signin', 'it asked for a password and got none');
  assert.equal(readSigning(1, 'No such file'), 'failed');
});

test('castLabs\' check: only a real signature counts, never the development one every engine arrives with', () => {
  assert.equal(readVerify(0, 'Verifying: x/Electron.app\n - Signature is valid: streaming, 1356 days left'), true);
  assert.equal(readVerify(1, 'Verifying: x/Electron.app\nValidityError: Certificate is valid for development only'), false);
  assert.equal(readVerify(0, 'Certificate is valid for development only'), false);
  assert.equal(readVerify(1, 'FileNotFoundError: No matching executable found'), false);
});

test('Mac engine: castLabs\' development signature is not taken for signed; a real one is not signed again', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  for (const real of [false, true]) {
    const p = macHome(), calls: string[] = [];
    const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
    const m = seal(engineManifest());
    const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }])) : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : res('', false);
    let signed = 0;
    const evs = { verify: async () => real, sign: async () => { signed++; return 'ok'; }, loginStamp: () => 0 } as unknown as Evs;
    // castLabs' engine as it arrives: the framework signature file is there (the development one).
    const unzip = async (_z: string, into: string) => { const r = path.join(into, 'Electron.app', 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Resources'); mkdirSync(r, { recursive: true }); writeFileSync(path.join(r, 'Electron Framework.sig'), 'dev'); return true; };
    const e = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip, have: () => '44.5.1', pub: PUB, checkEngine: async () => true, app: () => null });
    await e.check('test');
    for (let i = 0; i < 150 && !st.ready(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(signed, real ? 0 : 1);
    assert.ok(st.ready());
  }
});

test('Mac engine: his Samara with only the development signature is offered the same engine again, signed for video', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [], logs: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const m = seal(engineManifest());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }])) : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : res('', false);
  const app = path.join(p.listener, 'Samara.app'), fw = path.join(app, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Resources');
  mkdirSync(fw, { recursive: true }); writeFileSync(path.join(fw, 'Electron Framework.sig'), 'dev');
  const checked: string[] = []; let signed = 0;
  const evs = { verify: async (d: string) => { checked.push(d); return false; }, sign: async () => { signed++; return 'ok'; }, loginStamp: () => 0 } as unknown as Evs;
  const unzip = async (_z: string, into: string) => { mkdirSync(path.join(into, 'Electron.app'), { recursive: true }); return true; };
  const e = new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: (s) => logs.push(s), changed: () => {}, evs, unzip, have: () => '44.9.3', pub: PUB, checkEngine: async () => true, app: () => app });
  await e.check('test');
  for (let i = 0; i < 150 && !e.ready(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(e.ready()?.title, "Samara's engine 44.9.3, signed for video");
  assert.equal(signed, 1);
  // castLabs' tool was pointed at a folder holding a link to his Samara (it reads a folder, never the app itself).
  assert.equal(realpathSync(path.join(checked[0]!, 'Samara.app')), realpathSync(app));
  assert.ok(logs.some((l) => /development signature/.test(l)));
  // Not his Samara (a test or code-folder run): nothing is checked and the same engine is not offered.
  const e2 = new MacEngine(p, new MacStage(p, { run: fakeRun(p, []), log: () => {}, changed: () => {} }), { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip, have: () => '44.9.3', pub: PUB, checkEngine: async () => true, app: () => null });
  checked.length = 0; await e2.check('test');
  assert.equal(checked.length, 0); assert.equal(e2.ready(), null);
});

test('castLabs sign-in: the Terminal file types only the command, the password is never in it', () => {
  const py = "/Users/x/Library/Application Support/Samara/evs/bin/python3";
  const s = macSigninScript(py);
  assert.match(s, /^#!\/bin\/bash/);
  assert.ok(s.includes(`'${py}' '-m' 'castlabs_evs.account' 'reauth'`));
  bashOk(s);
  assert.equal(pcSigninCommand("C:\\Users\\o'b\\evs\\python.exe").includes("& 'C:\\Users\\o''b\\evs\\python.exe' -m castlabs_evs.account reauth"), true);
  // A forgotten password (2026-11-25): castLabs' own reset, typed the same way; still no password in it.
  const r = macSigninScript(py, 'reset');
  assert.ok(r.includes(`'${py}' '-m' 'castlabs_evs.account' 'reset'`) && !r.includes('reauth'));
  assert.match(r, /emails you a code/);
  bashOk(r);
  const pr = pcSigninCommand('C:\\evs\\python.exe', 'reset');
  assert.ok(pr.includes("-m castlabs_evs.account reset;") && !pr.includes('reauth'), pr);
});

test('castLabs\' tool is installed once, then signs; on the PC Terminal falls back to PowerShell', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ip-evs-'));
  const runs: string[] = []; let installed = false;
  const run: Run = async (cmd, args) => { runs.push([path.basename(cmd), ...args.slice(0, 4)].join(' ')); if (args.includes('import castlabs_evs')) return { code: installed ? 0 : 1, text: '' }; if (args.includes('pip')) installed = true; return { code: 0, text: args.includes('verify-pkg') ? ' - Signature is valid: streaming, 1356 days left' : '' }; };
  const opens: string[] = [];
  const wtArgs: string[][] = [];
  const evs = new Evs({ dir, platform: 'win32', run, open: async (cmd, args) => { opens.push(cmd); if (cmd === 'wt.exe') wtArgs.push(args); return cmd !== 'wt.exe'; }, log: () => {} });
  mkdirSync(path.join(dir, 'Scripts'), { recursive: true }); writeFileSync(path.join(dir, 'Scripts', 'python.exe'), '');
  assert.equal(await evs.sign('C:\\engines\\castlabs-44.9.3'), 'ok');
  assert.ok(runs.some((r) => r.startsWith('python -m venv')) && runs.some((r) => r.includes('pip install')));
  const signAt = runs.findIndex((r) => r.includes('-m castlabs_evs.vmp -n sign-pkg'));
  assert.ok(signAt >= 0, 'never stops to ask for a password');
  assert.ok(runs.at(-1)!.includes('-m castlabs_evs.vmp -n verify-pkg') && runs.length - 1 > signAt, 'castLabs\' own check after signing');
  assert.ok(await evs.openSignin());
  assert.deepEqual(opens, ['wt.exe', 'powershell.exe']);
  // 2026-11-18: Windows Terminal splits its command line at every bare ";" (new tab); each one is passed as "\;".
  const cmd = wtArgs[0]!.at(-1)!;
  assert.ok(cmd.includes(';'), 'the sign-in has more than one step');
  assert.ok(!/(^|[^\\]);/.test(cmd), cmd);
});

test('castLabs sign-in is noticed by its own file changing, never by reading it', async (t) => {
  const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'ip-cfg-')), 'config.json'); writeFileSync(f, '{}');
  const evs = new Evs({ loginFile: f, log: () => {} });
  // watchSignin's timer is unref'd on purpose (it must never keep Samara open); this keeps the test itself alive.
  const hold = setInterval(() => {}, 1000);
  t.after(() => clearInterval(hold));
  const since = evs.loginStamp();
  const got = await new Promise<boolean>((res) => { evs.watchSignin(since, res, 2000, 20); setTimeout(() => { const t = new Date(Date.now() + 5000); utimesSync(f, t, t); }, 60); });
  assert.equal(got, true);
  assert.equal(await new Promise<boolean>((res) => evs.watchSignin(evs.loginStamp(), res, 100, 20)), false, 'gives up after a while');
});

// ---------------------------------------------------------------- engine releases
test('an engine release is used only with his seal, and only as castLabs named it', () => {
  const ok = seal(engineManifest());
  assert.equal(checkEngineManifest(ok.text, ok.sig, PUB)?.version, '44.9.3');
  assert.equal(checkEngineManifest(ok.text + ' ', ok.sig, PUB), null);
  for (const bad of [{ app: 'samara' }, { castlabs: 'v44.9.4+wvcus' }, { chrome: '152' }, { assets: [{ platform: 'darwin-x64', file: '../evil.zip', sha256: '0'.repeat(64), bytes: 1 }] }, { assets: [{ platform: 'linux', file: 'castlabs-44.9.3-linux.zip', sha256: '0'.repeat(64), bytes: 1 }] }]) {
    const s = seal(engineManifest('44.9.3', bad));
    assert.equal(checkEngineManifest(s.text, s.sig, PUB), null, JSON.stringify(bad));
  }
});

test('the newest sealed engine newer than this one, with a download for this machine', async () => {
  const m = seal(engineManifest('44.9.3'));
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'samara-v1.24.0' }, { tag_name: 'engine-v44.9.3' }, { tag_name: 'engine-v45.0.0', prerelease: true }])) : url.endsWith('engine.json') ? res(m.text) : res(m.sig);
  assert.equal((await latestEngine(fetch as never, '44.5.1', 'darwin-x64', undefined, PUB))?.m.version, '44.9.3');
  assert.equal(await latestEngine(fetch as never, '44.9.3', 'darwin-x64', undefined, PUB), null, 'already on it');
  assert.equal(await latestEngine(fetch as never, '44.5.1', 'win32-x64', undefined, PUB), null, 'nothing for this machine');
});

test('behind Chrome: since the first Chrome release newer than the engine\'s Chromium', () => {
  const now = Date.UTC(2026, 9, 30), day = 86_400_000;
  const list = [{ version: '152.0.7977.167', time: now - 60 * day }, { version: '152.0.7977.200', time: now - 42 * day }, { version: '153.0.1.1', time: now - 2 * day }];
  assert.equal(behindWords(behindMs('152.0.7977.167', list, now)), '6 weeks');
  assert.equal(behindWords(behindMs('152.0.7977.200', list, now)), '2 days');
  assert.equal(behindMs('153.0.1.1', list, now), 0);
  assert.equal(behindWords(0), 'less than a day');
});

// ---------------------------------------------------------------- the PC
test('PC engine: video wins, so no tick boxes; sign-in shows on the key; Restart now goes through the engine', async () => {
  assert.equal(engineGroups('44.9.3', Date.now(), 'PC')[0]!.items.some((i) => i.key), false);
  const calls: string[] = [];
  const eu = { signin: null as null | 'ask', signinFor: null as null | { version: string; since: number }, ready: { version: '44.9.3', since: 1 } as null | { version: string; since: number }, behind: 'x', canBack: () => false,
    restartNow: async (_b: boolean, _c: unknown, night?: { title: string }) => { calls.push('restart ' + (night?.title ?? '-')); return { ok: true }; }, openSignin: async () => { calls.push('signin'); return true; }, check: async () => {}, file() {}, skip() {}, goBack: () => false, checkNow: async () => {} };
  const src = pcEngine(eu as never, { browserOpen: () => true });
  assert.equal(src.ready()?.behind, 'x');
  const ue = new UpdateEngine({ sources: [src], moment: () => ({ now: new Date(2026, 9, 30, 3), idleSeconds: 3600, inCall: false, inGame: false }), overnight: () => true, changed: () => {}, beforeGo: (w) => { src.overnight = w.overnight ? { title: w.title, lines: w.lines } : null; }, restart: () => calls.push('exit') });
  await ue.tick();
  assert.deepEqual(calls, ["restart Samara's engine 44.9.3", 'exit']);
  eu.ready = null; eu.signin = 'ask'; eu.signinFor = { version: '44.9.3', since: 1 };
  assert.equal(src.ready()?.signin, 'ask');
  assert.ok(await ue.signin()); assert.equal(calls.at(-1), 'signin');
});

// 2026-10-30 on his Mac: the old Samara, quitting for the update, marked the new 1.25.1 good before it had ever started,
// so the script stopped watching and nothing reopened Samara. Only the Samara that IS the trial may call it good.
test('Mac: only the Samara that is the trial marks it good, never the one it replaces', () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const old = new MacSamara(p, st, { fetch: (async () => res('', false)) as never, log: () => {}, changed: () => {}, pub: PUB });   // started as 1.23.0, good
  writeFileSync(p.installed, JSON.stringify({ version: '1.25.1', commit: 'e'.repeat(12), status: 'trial' }));   // the script put 1.25.1 in
  const trying = path.join(p.br, 'trying'); writeFileSync(trying, '');
  old.markGood();
  assert.equal(JSON.parse(readFileSync(p.installed, 'utf8')).status, 'trial', 'the old one does not vouch for the new one');
  assert.ok(existsSync(trying), 'and nothing may be deleted yet');
  const fresh = new MacSamara(p, st, { fetch: (async () => res('', false)) as never, log: () => {}, changed: () => {}, pub: PUB });   // 1.25.1 starts
  fresh.markGood();
  assert.equal(JSON.parse(readFileSync(p.installed, 'utf8')).status, 'good');
  assert.ok(!existsSync(trying)); writeFileSync(trying, ''); fresh.markGood(); assert.ok(!existsSync(trying), 'also after a power cut before the list was written');
});

// 2026-11-20: an old copy is deleted, never sent to the Trash.
test('retireCopy deletes the old copy and leaves nothing beside it', () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'ip-r-')), dir = path.join(d, 'staged', 'Samara.app', 'Contents');
  mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'Info.plist'), 'x');
  assert.equal(retireCopy(path.join(d, 'staged'), path.join(d, 'old'), 'staged'), '');
  assert.deepEqual(readdirSync(d), []);
});

// Phase 4 (canary, Codex review): a release the Mac already staged is taken off the key when the PC turns it back.
test('Mac: a staged release comes off the key when the PC says it was turned back, and waits its day otherwise', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), calls: string[] = [];
  const st = new MacStage(p, { run: fakeRun(p, calls), log: () => {}, changed: () => {} });
  const BUNDLE = Buffer.from('pretend bundle');
  const man = (at: string) => seal({ v: 1, app: 'samara', version: '1.31.0', commit: 'f'.repeat(40), at, notes: ['x'], bundle: { file: 'samara-bundle.tgz', sha256: createHash('sha256').update(BUNDLE).digest('hex'), bytes: BUNDLE.length } });
  let m = man(new Date().toISOString());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify({ tag_name: 'samara-v1.31.0' })) : url.endsWith('manifest.json') ? res(m.text) : url.endsWith('manifest.sig') ? res(m.sig) : url.endsWith('.tgz') ? res(BUNDLE) : res('', false);
  let peer: 'good' | 'bad' | null = null;
  const s = new MacSamara(p, st, { fetch: fetch as never, log: () => {}, changed: () => {}, pub: PUB, peer: () => peer });
  await s.check('test');
  assert.equal(st.samara, null, 'released just now: the Mac waits for the PC');
  m = man(new Date(Date.now() - 25 * 3_600_000).toISOString());
  await new Promise((r) => setTimeout(r, 1100));
  (s as unknown as { at: number }).at = 0;
  await s.check('a day later');
  for (let i = 0; i < 100 && !st.ready(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(s.ready()?.version, '1.31.0', 'a day later, staged');
  peer = 'bad';
  (s as unknown as { at: number; tried: Set<string> }).at = 0;
  await s.check('the PC turned it back');
  assert.equal(s.ready(), null, 'off the key');
  assert.ok(s.lists.blocked('1.31.0'));
});

test('Mac engine: the engine he has, still without the lock, is offered again and comes locked; a locked Samara is left alone', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), m = seal(engineManifest());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }])) : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : res('', false);
  const wire = (app: string) => path.join(app, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework');
  const engine = (app: string) => { mkdirSync(path.join(path.dirname(wire(app)), 'Resources'), { recursive: true }); writeFileSync(path.join(path.dirname(wire(app)), 'Resources', 'Electron Framework.sig'), 's'); writeFileSync(wire(app), Buffer.concat([Buffer.from(SENTINEL), Buffer.from([1, 9]), Buffer.from('101100011')])); };
  const app = path.join(p.listener, 'Samara.app'); engine(app);
  const evs = { verify: async () => true, sign: async () => 'ok', loginStamp: () => 0 } as unknown as Evs;
  const make = () => { const st = new MacStage(p, { run: fakeRun(p, []), log: () => {}, changed: () => {} }); return { st, e: new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip: async (_z: string, into: string) => { engine(path.join(into, 'Electron.app')); return true; }, have: () => '44.9.3', pub: PUB, checkEngine: async () => true, app: () => app }) }; };
  const a = make(); await a.e.check('test');
  for (let i = 0; i < 150 && !a.e.ready(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(a.e.ready()?.title, "Samara's engine 44.9.3, with your logins locked");
  assert.equal(a.st.engine?.locked, true);
  mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true }); writeFileSync(path.join(app, 'Contents', 'Resources', 'app.asar'), '');
  const b = make(); await b.e.check('test'); assert.equal(b.st.engine, null);
});

test('Mac engine: an older engine is never offered in place of his; a build that failed is tried again; the engine he goes back from is not offered', { skip: process.platform === 'win32' && 'Mac paths: the Mac script is built for a Mac' }, async () => {
  const p = macHome(), m = seal(engineManifest());
  const fetch = async (url: string) => url.includes('api.github.com') ? res(JSON.stringify([{ tag_name: 'engine-v44.9.3' }])) : url.endsWith('engine.json') ? res(m.text) : url.endsWith('engine.sig') ? res(m.sig) : url.endsWith('.zip') ? res(ZIP) : res('', false);
  const wire = (app: string) => path.join(app, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework');
  const engine = (app: string) => { mkdirSync(path.join(path.dirname(wire(app)), 'Resources'), { recursive: true }); writeFileSync(path.join(path.dirname(wire(app)), 'Resources', 'Electron Framework.sig'), 's'); writeFileSync(wire(app), Buffer.concat([Buffer.from(SENTINEL), Buffer.from([1, 9]), Buffer.from('101100011')])); };
  const app = path.join(p.listener, 'Samara.app'); engine(app);
  const evs = { verify: async () => true, sign: async () => 'ok', loginStamp: () => 0 } as unknown as Evs;
  let fails = 1, runs = 0; const good = fakeRun(p, []);
  const run: typeof good = async (...a) => { runs++; return fails-- > 0 ? 1 : good(...a); };
  const make = (have: string) => { const st = new MacStage(p, { run, log: () => {}, changed: () => {} }); return { st, e: new MacEngine(p, st, { plat: () => 'darwin-x64', fetch: fetch as never, log: () => {}, changed: () => {}, evs, unzip: async (_z: string, into: string) => { engine(path.join(into, 'Electron.app')); return true; }, have: () => have, pub: PUB, checkEngine: async () => true, app: () => app }) }; };
  const newerHis = make('44.9.4'); await newerHis.e.check('test'); assert.equal(newerHis.st.engine, null); assert.equal(runs, 0);
  const a = make('44.9.3'); await a.e.check('test'); await a.st.whenBuilt(); assert.equal(a.e.ready(), null, 'the first build failed');
  await a.e.check('test'); await a.st.whenBuilt(); assert.equal(a.e.ready()?.version, '44.9.3'); assert.equal(runs, 2);
  a.e.file(); const b = make('44.9.3'); await b.e.check('test'); assert.equal(b.st.engine, null, 'put away');
});
