// The locked Mac engine (maclock.ts): the sealed file, the switches, and above all that no way in or out of the lock loses his logins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, linkSync, unlinkSync, symlinkSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync, renameSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pack, unpack } from '../src/asar.ts';
import { SENTINEL, readFuses } from '../src/fusewire.ts';
import { nameHere, there } from '../src/dirs.ts';
import { OLD_LOGINS, dropOldLogins, keptLogins, everyLogin, mendIfCut, mendLogins as mendThese, moving, MOVED, replaced, early, overtaken, restOld, spare, watched, isLocked, PUT_BY } from '../src/maclock.ts';
import { MacEngine, MacPaths, MacSamara, MacStage, backScript, putScript } from '../src/macsource.ts';
import { macUpdateScript } from '../src/macupdate.ts';
import { DatabaseSync } from 'node:sqlite';
import { readable, relock } from '../src/relock.ts';
import type { Evs } from '../src/evs.ts';

const MAC = { skip: process.platform === 'win32' && 'a Mac script' };
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'lock-'));
const put = (f: string, s: string | Buffer) => { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, s, { mode: f.includes('/MacOS/') ? 0o755 : 0o644 }); };

test('asar: what goes in comes out; a changed byte is refused; npm\'s links are left out', () => {
  const d = tmp(), a = path.join(d, 'a');
  put(path.join(a, 'src', 'x.ts'), 'hello'); put(path.join(a, 'empty.txt'), ''); put(path.join(a, 'big.bin'), Buffer.alloc(5 * 1024 * 1024, 7)); put(path.join(a, 'node_modules', '.bin', 'tool'), 'x');
  const f = path.join(d, 'app.asar');
  assert.match(pack(a, f), /^[0-9a-f]{64}$/);
  unpack(f, path.join(d, 'b'));
  for (const n of ['src/x.ts', 'empty.txt', 'big.bin']) assert.deepEqual(readFileSync(path.join(d, 'b', n)), readFileSync(path.join(a, n)));
  assert.ok(!existsSync(path.join(d, 'b', 'node_modules', '.bin')));
  const all = readFileSync(f); all[all.length - 1] = 9; writeFileSync(f, all);
  assert.throws(() => unpack(f, path.join(d, 'c')), /changed since/);
});

// The real scripts, in a home of their own, with stand-ins for the Mac's own tools: a change, a failure, a way back.
/** As every version that can lead into the lock has it; one from before it is made by taking this out. */
const GUARD = 'export const spare = ';
const world = (oldSealed: boolean, newSealed: boolean) => {
  const home = tmp(), dir = path.join(home, 'L'), br = path.join(dir, 'browser'), bin = path.join(home, 'tools.sh'), data = path.join(home, 'Library', 'Application Support', 'Test'), app = path.join(home, 'Applications', 'Samara.app');
  const make = (at: string, who: string, sealed: boolean) => { put(path.join(at, 'Contents', 'MacOS', 'Electron'), who); mkdirSync(path.join(at, 'Contents', 'Resources'), { recursive: true }); put(path.join(at, 'Contents', 'Resources', sealed ? 'app.asar' : 'app/package.json'), ''); if (!sealed) put(path.join(at, 'Contents', 'Resources', 'app', 'src', 'maclock.ts'), GUARD); };
  make(app, 'old', oldSealed); make(path.join(br, 'staged', 'Samara.app'), 'new', newSealed); put(path.join(br, 'staged', 'version'), '2.0.0+45.5.0' + (newSealed ? '+locked' : '')); put(path.join(br, 'installed.json'), '{"version":"1.0.0"}');
  put(path.join(data, 'Cookies'), 'open main'); put(path.join(data, 'Partitions', 'samara', 'Cookies'), 'open tabs');
  // Shell functions, not programs: macOS checks every new program the first time it runs, which made this take minutes.
  const tools: Record<string, string> = {}, tool = (n: string, s: string) => { tools[n] = s; put(bin, Object.entries(tools).map(([k, v]) => `${k}() (\nIFS=' '\n${v}\n)\n`).join('')); };
  tool('osascript', 'exit 0'); tool('sleep', 'exit 0'); tool('open', `echo opened >> '${home}/opened'; touch '${home}/up'`); tool('pgrep', `[ -f '${home}/up' ]`); tool('pkill', 'exit 0'); tool('codesign', 'exit 0');
  const run = (script: string, ...a: string[]) => { const f = path.join(home, 's.sh'); writeFileSync(f, script.replace(/LSR=[^\n;]+/, 'LSR=true')); return spawnSync('bash', [f, ...a], { encoding: 'utf8', env: { ...process.env, HOME: home, BASH_ENV: bin }, timeout: 20_000 }); };
  const text = macUpdateScript({ version: '2.0.0', commit: 'a'.repeat(12), bundle: '', engine: { app: '/e/Electron.app', version: '45.5.0', locked: newSealed }, where: { dir, name: 'Test', id: 'a.b' } });
  return { home, dir, br, data, bin, tool, app, run, text, who: () => readFileSync(path.join(app, 'Contents', 'MacOS', 'Electron'), 'utf8'), login: () => [readFileSync(path.join(data, 'Cookies'), 'utf8'), readFileSync(path.join(data, 'Partitions', 'samara', 'Cookies'), 'utf8')],
    lockThem: () => { put(path.join(data, 'Cookies'), 'locked'); put(path.join(data, 'Partitions', 'samara', 'Cookies'), 'locked'); put(path.join(data, 'Cookies-journal'), 'locked journal'); },
    swap: () => run(text, 'swap'), back: () => run(backScript(dir, 'a.b', 'Test')) };
};
const OPEN = ['open main', 'open tabs'], SHUT = ['locked', 'locked'];

test('into the lock: the logins are kept aside first, and Go back returns them', MAC, () => {
  const w = world(false, true); w.tool('pgrep', `[ -f '${w.home}/up' ]`);
  const r = w.swap(); assert.equal(r.status, 0, r.stderr); assert.equal(w.who(), 'new');
  const kept = path.join(w.br, OLD_LOGINS);
  assert.equal(readFileSync(path.join(kept, 'Partitions', 'samara', 'Cookies'), 'utf8'), 'open tabs'); assert.equal(statSync(kept).mode & 0o777, 0o700, 'only he can read them');
  w.lockThem(); rmSync(path.join(w.home, 'up'));
  assert.equal(w.back().status, 0); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
  assert.ok(!existsSync(path.join(w.data, 'Cookies-journal')), 'the locked one\'s journal is not left beside the old login');
});
test('the new one never starts: the old one comes back by itself, and so do the logins', MAC, () => {
  const w = world(false, true); w.tool('open', `echo opened >> '${w.home}/opened'; [ -f '${w.home}/once' ] || echo locked > '${w.data}/Cookies'; touch '${w.home}/once'`);
  const r = w.swap(); assert.match(r.stdout, /putting the old one back/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
});
test('locked to locked leaves the logins alone, there and back', MAC, () => {
  const w = world(true, true); w.lockThem(); assert.equal(w.swap().status, 0); assert.equal(w.who(), 'new');
  assert.ok(!existsSync(path.join(w.br, OLD_LOGINS))); rmSync(path.join(w.home, 'up')); w.back(); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), SHUT);
});
test('logins that cannot be copied stop the update: the old Samara stays and opens again', MAC, () => {
  const w = world(false, true); w.tool('cp', 'case "$*" in *Cookies*) exit 1 ;; esac; exec /bin/cp "$@"');
  assert.notEqual(w.swap().status, 0); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
  assert.ok(!existsSync(path.join(w.br, OLD_LOGINS)), 'half a copy never counts as kept'); assert.ok(existsSync(path.join(w.home, 'opened')));
});
test('the one before cannot be put away: the new one is in all the same', MAC, () => {
  const w = world(false, true); w.tool('mv', 'case "$1" in */staged/*) exit 1 ;; esac; exec /bin/mv "$@"');
  const r = w.swap(); assert.equal(r.status, 0); assert.match(r.stdout, /could not be kept to go back to/); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), OPEN);
  assert.equal(readFileSync(path.join(w.br, 'staged', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 'utf8'), 'old', 'the one before is still on disk'); assert.ok(!existsSync(path.join(w.br, 'staged', 'version')), 'and not taken for a new one');
});
test('the one before could not be put away and the new one never starts: it still comes back', MAC, () => {
  const w = world(false, true); w.tool('mv', `case "$1" in */staged/*) [ -f '${w.home}/m' ] || { touch '${w.home}/m'; exit 1; } ;; esac; exec /bin/mv "$@"`); w.tool('open', 'exit 0');
  const r = w.swap(); assert.match(r.stdout, /it waits in/); assert.match(r.stdout, /putting the old one back/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
});
test('the kept logins go after a week, not before', () => {
  const br = tmp(), k = path.join(br, OLD_LOGINS); mkdirSync(k);
  assert.equal(dropOldLogins(br), false); assert.ok(existsSync(k));
  const old = new Date(Date.now() - 8 * 86_400_000); utimesSync(k, old, old);
  assert.equal(dropOldLogins(br), true); assert.ok(!existsSync(k)); assert.equal(dropOldLogins(br), false);
});
test('Go back is offered out of the lock only while the old logins are kept', () => {
  const p = new MacPaths(tmp()), app = path.join(tmp(), 'Samara.app'), o = { log: () => {}, changed: () => {} };
  mkdirSync(path.join(p.br, 'rollback', 'Samara.app'), { recursive: true });
  assert.equal(new MacSamara(p, new MacStage(p, o), { ...o, fetch: (async () => { throw new Error('no'); }) as never, app }).canBack(), false, 'an empty folder is nothing to go back to');
  mkdirSync(path.join(p.br, 'rollback', 'Samara.app', 'Contents'));
  const s = new MacSamara(p, new MacStage(p, o), { ...o, fetch: (async () => { throw new Error('no'); }) as never, app });
  assert.equal(s.canBack(), true, 'neither is locked');
  put(path.join(app, 'Contents', 'Resources', 'app.asar'), '');
  assert.equal(s.canBack(), false);
  mkdirSync(path.join(p.br, OLD_LOGINS)); assert.equal(s.canBack(), true);
});
test('both scripts are whole bash and handle the logins around every change', MAC, () => {
  const base = { version: '1.0.0', commit: 'a'.repeat(12), bundle: '/tmp/s.tgz', where: { dir: '/tmp/x', name: 'Test', id: 'a.b' } };
  const s = macUpdateScript({ ...base, engine: { app: '/e/Electron.app', version: '45.5.0', locked: true } });
  for (const t of [s, macUpdateScript(base), backScript('/tmp/x', 'a.b', 'Test')]) { const r = spawnSync('bash', ['-n'], { input: t, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); assert.match(t, /go_back \|\| r=/); }
  for (const x of [s, macUpdateScript(base), backScript('/tmp/x', 'a.b', 'Test')]) for (const v of new Set([...x.matchAll(/\$(WAS|LOCK|KEPT|DATA|KEEP|NOWL|LOGINS)\b/g)].map((m) => m[1]))) assert.match(x, new RegExp(`(^|[ ;{])${v}=`, 'm'), v + ' is set before it is read');
  assert.match(s, /LOCK=yes/); assert.match(macUpdateScript(base), /LOCK=no/);
});

const WIRE = '101100011';
const fakeEngine = (evs: (wire: string) => 'ok' | 'denied' | 'failed' | 'signin', hisLocked = false) => {
  const p = new MacPaths(tmp()), dir = path.join(p.br, 'engines', 'castlabs-45.5.0'), his = path.join(tmp(), 'Samara.app');
  const fw = path.join(dir, 'Electron.app', 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework');
  put(fw, Buffer.concat([Buffer.from(SENTINEL), Buffer.from([1, 9]), Buffer.from(WIRE)]));
  if (hisLocked) put(path.join(his, 'Contents', 'Resources', 'app.asar'), '');
  let last: MacEngine | null = null, signed = ''; const checks: string[] = [];
  const o = { log: () => {}, changed: () => {} }, st = new MacStage(p, { ...o, run: async () => 0 });
  const tool = { verify: async () => signed === readFuses(fw), sign: async () => { const r = evs(readFuses(fw)); if (r === 'ok') signed = readFuses(fw); return r; }, loginStamp: () => 0, watchSignin: () => () => {} } as unknown as Evs;
  const engine = (more: object = {}) => { const e = new MacEngine(p, st, { ...o, fetch: (async () => { throw new Error('no'); }) as never, evs: tool, app: () => his, checkEngine: async () => { checks.push(readFuses(fw)); return true; }, ...more });
    Object.assign(e as object, { pending: { m: { version: '45.5.0', published: '' }, dir } }); last = e; return e; };
  const make = () => (engine() as unknown as { sign(): Promise<void> }).sign();
  return { fw, st, checks, make, engine, asks: () => last?.ready()?.signin };
};
const castlabs = (w: string) => (w === WIRE || w === '010011011' ? 'ok' as const : 'denied' as const);
test('an engine is checked open, then locked and signed; after a restart it is ready without a second check', async () => {
  const x = fakeEngine(castlabs);
  await x.make();
  assert.deepEqual(x.checks, [WIRE]); assert.ok(isLocked(x.fw)); assert.equal(x.st.engine?.locked, true);
  const y = x.st; y.engine = null; await x.make();
  assert.deepEqual(x.checks, [WIRE]); assert.equal(y.key(), '+45.5.0+locked'); assert.ok(isLocked(x.fw));
});
test('castLabs refuses the lock: the engine goes in as it was, unless his logins are locked already', async () => {
  const no = (w: string) => (w === WIRE ? 'ok' as const : 'denied' as const);
  const open = fakeEngine(no); await open.make();
  assert.equal(readFuses(open.fw), WIRE); assert.ok(open.st.engine); assert.ok(!open.st.engine.locked);
  const shut = fakeEngine(no, true); await shut.make();
  assert.equal(shut.st.engine, null);
});

test('castLabs down, or his sign-in run out: an unlocked engine never slips in; he is asked, and it carries on after', async () => {
  for (const why of ['failed', 'signin'] as const) {
    let up = false;
    const x = fakeEngine((w) => (w === WIRE ? 'ok' : w === '010011011' ? (up ? 'ok' : why) : 'denied'));
    await x.make(); assert.equal(x.st.engine, null, why); assert.equal(x.asks(), why === 'signin' ? 'ask' : undefined);
    up = true; await x.make(); assert.ok(isLocked(x.fw)); assert.equal((x.st as MacStage).engine?.locked, true);
  }
});
test('the re-save covers readable logins only, exactly as they are, and never deletes one', async () => {
  const f = path.join(tmp(), 'Cookies'), db = new DatabaseSync(f);
  db.exec("CREATE TABLE cookies(host_key TEXT, name TEXT, path TEXT, value TEXT, is_persistent INT, top_frame_site_key TEXT)");
  for (const r of [['.a.com', 'sid', '/', 'v', 1, ''], ['b.com', 'gone', '/', 'v', 1, ''], ['.a.com', 'bad', '/', 'v', 1, ''], ['.a.com', 'locked', '/', '', 1, ''], ['.x.com', 'embed', '/', 'v', 1, 'https://a.com']]) db.prepare('INSERT INTO cookies VALUES (?,?,?,?,?,?)').run(...r as []);
  db.close();
  const rows = await readable(f);
  assert.deepEqual(rows.map((r) => r.name), ['sid', 'gone', 'bad']);
  assert.deepEqual(await readable(f + '-none'), []);
  const have = ['sid', 'bad'].map((name) => ({ domain: '.a.com', hostOnly: false, name, value: 'renewed', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: 9e9 }));
  const set: object[] = [];
  const r = await relock({ get: async (q: { name?: string }) => have.filter((c) => c.name === q.name), set: async (d: { name?: string }) => { if (d.name === 'bad') throw new Error('no'); set.push(d); }, flushStore: async () => {} } as never, rows);
  assert.deepEqual(r, { saved: 1, left: 1 });
  assert.deepEqual(set, [{ url: 'https://a.com/', name: 'sid', value: 'renewed', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: 9e9, domain: '.a.com' }]);
});
test('the engine he has already, without the lock: offered again locked, once; and not again when castLabs will not lock it', MAC, async () => {
  for (const refuses of [false, true]) {
    const x = fakeEngine(refuses ? (w) => (w === WIRE ? 'ok' : 'denied') : castlabs);
    const his = path.join(tmp(), 'Samara.app'), fw = path.join(his, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A');
    put(path.join(fw, 'Electron Framework'), Buffer.concat([Buffer.from(SENTINEL), Buffer.from([1, 9]), Buffer.from(WIRE)]));
    put(path.join(fw, 'Resources', 'Electron Framework.sig'), 'signed');
    const e = x.engine({ app: () => his, have: () => '45.5.0' }) as unknown as { unlocked(): boolean; lockIt: boolean; pending: unknown; sign(): Promise<void>; ready(): { title: string } | null; words(m: unknown): { title: string } };
    assert.equal(e.unlocked(), true);
    e.lockIt = true; await e.sign();
    if (refuses) { assert.equal(x.st.engine, null, 'nothing new to offer'); assert.equal(e.pending, null); assert.equal(e.unlocked(), false, 'not tried at every check'); }
    else { assert.equal(x.st.engine?.locked, true); assert.equal(e.words({ version: '45.5.0', published: '' }).title, "Samara's engine 45.5.0, with your logins locked"); }
    put(path.join(his, 'Contents', 'Resources', 'app.asar'), '');
    assert.equal(e.unlocked(), false, 'locked already');
  }
});

// Codex's second look (2026-12-30): every way going back could lose his logins.
const sum = (kept: string) => put(path.join(kept, 'sums'), spawnSync('bash', ['-c', `cd '${kept}' && shasum -a 256 $(find . -name 'Cookies*' | sort) </dev/null`], { encoding: 'utf8' }).stdout);
const lockedWorld = () => {   // as a finished move into the lock leaves it: the locked one in, the old one and his logins kept
  const w = world(true, true), old = path.join(w.br, 'rollback', 'Samara.app', 'Contents'), kept = path.join(w.br, OLD_LOGINS);
  put(path.join(w.app, 'Contents', 'MacOS', 'Electron'), 'new'); put(path.join(old, 'MacOS', 'Electron'), 'old'); put(path.join(old, 'Resources', 'app', 'package.json'), ''); put(path.join(old, 'Resources', 'app', 'src', 'maclock.ts'), GUARD);
  put(path.join(kept, 'whole'), w.data); put(path.join(kept, 'Cookies'), 'open main'); put(path.join(kept, 'Partitions', 'samara', 'Cookies'), 'open tabs'); sum(kept); put(path.join(w.home, 'opened'), ''); w.lockThem(); return w;
};
const mendLogins = (data: string, br: string) => mendThese(data, br, everyLogin(data)).back;
const strays = (w: ReturnType<typeof world>) => spawnSync('find', [w.data, '-name', '*.kept', '-o', '-name', '*.was'], { encoding: 'utf8' }).stdout.trim();
const stays = (w: ReturnType<typeof world>, why: RegExp) => {
  const r = w.back(); assert.notEqual(r.status, 0); assert.match(r.stdout, why); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT);
  assert.equal(readFileSync(path.join(w.data, 'Cookies-journal'), 'utf8'), 'locked journal'); assert.equal(strays(w), '');
  assert.equal(readFileSync(path.join(w.br, 'rollback', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 'utf8'), 'old', 'and he can still go back later');
};
const when = (pattern: string, tool: string) => `case "$*" in ${pattern}) exit 1 ;; esac; exec /bin/${tool} "$@"`;
test('Go back stays put, whole, when the kept logins are gone, will not copy, or any move fails', MAC, () => {
  const a = lockedWorld(); rmSync(path.join(a.br, OLD_LOGINS), { recursive: true }); stays(a, /could not be put back/);
  for (const [tool, pattern] of [['cp', '*samara/Cookies.kept'], ['mv', '*samara/Cookies.kept*'], ['ln', '*'], ['ln', '*samara/Cookies*']] as const) {
    const w = lockedWorld(); w.tool(tool, when(pattern, tool)); stays(w, /could not be put back/);
  }
});
test('a list of the logins that is not whole stops going back', MAC, () => {
  const w = lockedWorld(); w.tool('find', 'case "$*" in *MacOS*) exec /usr/bin/find "$@" ;; esac; /usr/bin/find "$@" | head -1; exit 1'); stays(w, /could not be put back/);
});
const noUndo = (s: string, only = '.') => { const a = 'exit(rename($was, $at) ? 0 : 1);'; assert.ok(s.includes(a)); return s.replace(a, () => `exit 1 if $was =~ m{${only}}; ` + a); };
test('the undo fails too: nothing is opened, nothing is deleted, and the next going back mends it', MAC, () => {
  const w = lockedWorld(); rmSync(path.join(w.home, 'opened')); w.tool('mv', when('*samara/Cookies.kept*|*.was\\ *', 'mv'));
  const r = w.run(noUndo(backScript(w.dir, 'a.b', 'Test'))); assert.notEqual(r.status, 0); assert.match(r.stdout, /Nothing was deleted/); assert.ok(!existsSync(path.join(w.home, 'opened')), 'not opened');
  const texts = spawnSync('find', [w.data, '-name', 'Cookies*', '-exec', 'cat', '{}', ';'], { encoding: 'utf8' }).stdout;
  assert.ok((texts.match(/locked(?! journal)/g)?.length ?? 0) >= 2, 'both locked logins are still there'); assert.equal(w.who(), 'new');
  w.tool('mv', 'exec /bin/mv "$@"'); assert.equal(w.back().status, 1, 'not before Samara has mended it'); assert.ok(mendIfCut(w.data, w.br)); assert.deepEqual(w.login(), SHUT); rmSync(path.join(w.home, 'up'), { force: true }); assert.equal(w.back().status, 0); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); assert.equal(strays(w), '');
});
test('a site\'s logins made since the lock do not stay for an engine that cannot read them', MAC, () => {
  const w = lockedWorld(), late = path.join(w.data, 'Partitions', 'late', 'Cookies'); put(late, 'locked');
  assert.equal(w.back().status, 0); assert.ok(!existsSync(late)); assert.deepEqual(w.login(), OPEN); assert.equal(strays(w), '');
});
test('the app itself will not change places: the logins go back to how they were', MAC, () => {
  const w = lockedWorld(), r = w.run(backScript(w.dir, 'a.b', 'Test').replace(/\/usr\/bin\/perl(?= -e '[^']*syscall)/, 'false')); assert.notEqual(r.status, 0);
  assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); assert.equal(readFileSync(path.join(w.data, 'Cookies-journal'), 'utf8'), 'locked journal'); assert.equal(strays(w), '');
  const u = world(false, true), q = u.run(u.text.replace(/\/usr\/bin\/perl/g, 'false'), 'swap'); assert.notEqual(q.status, 0); assert.equal(u.who(), 'old'); assert.deepEqual(u.login(), OPEN);
});
// Another going back, really at it: the note, and the Mac's own lock.
const atIt = (br: string) => { mkdirSync(br, { recursive: true }); const c = spawn('/usr/bin/perl', ['-e', 'open(my $f, ">>", "$ARGV[0]/moving.lock"); flock($f, 2); open(my $n, ">", "$ARGV[0]/moving"); print $n $$; close $n; sleep 40', br], { stdio: 'ignore' }); while (!existsSync(path.join(br, 'moving')) || !readFileSync(path.join(br, 'moving'), 'utf8')) spawnSync('sleep', ['0.02']); return c; };
const steps = (s: string) => s.replace(/^(step_out|gone)\(\) \{/gm, '$1() { step $1 "$@";');
test('the power goes at any step of going back: a whole Samara is there, never unlocked on locked logins, and trying again ends well', MAC, () => {
  const script = (w: ReturnType<typeof world>) => backScript(w.dir, 'a.b', 'Test');
  let cuts = 0;
  for (let n = 1; n < 40; n++) {
    // Every ln, mv, rm and exchange of the script is a step; the script is killed right before step n.
    const w = lockedWorld(), count = `STEP=0; step() { STEP=$((STEP+1)); [ $STEP -ne ${n} ] || kill -9 $$; }; ln() { step; /bin/ln "$@"; }; mv() { step; /bin/mv "$@"; }; rm() { step; /bin/rm "$@"; }; cp() { step; /bin/cp "$@"; }\n`;
    const r = w.run(count + steps(script(w)).replace('  /usr/bin/perl', '  step; /usr/bin/perl'));
    if (r.signal !== 'SIGKILL') { assert.equal(r.status, 0); assert.equal(w.who(), 'old'); break; }
    cuts++;
    if (w.who() === 'old') assert.deepEqual(w.login(), OPEN, `step ${n}: the old engine only on logins it can read`);
    else {
      // Tried again on a full disk: it stays, with every locked login he had. Then again with room.
      assert.ok(mendIfCut(w.data, w.br) >= 0); assert.deepEqual(w.login(), SHUT, `step ${n}: mended as Samara starts`); assert.equal(strays(w), '');
      put(path.join(w.data, 'Cookies'), 'locked'); put(path.join(w.data, 'Partitions', 'later', 'Cookies'), 'locked later');
      const full = w.run('cp() { return 1; }\n' + script(w)); assert.equal(full.status, 1); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT, `step ${n}: his own logins are back`); assert.equal(readFileSync(path.join(w.data, 'Partitions', 'later', 'Cookies'), 'utf8'), 'locked later', 'and what he signed in to since'); rmSync(path.join(w.home, 'up'), { force: true });
      const again = w.back(); assert.equal(again.status, 0, `step ${n}: ${again.stdout}${again.stderr}`); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); }
  }
  assert.ok(cuts >= 10, `only ${cuts} steps`);
});
test('the change was made but its answer was lost: what is there decides, never a guess', MAC, () => {
  const w = lockedWorld(), lost = (s: string) => 'lost() { /usr/bin/perl "$@"; return 1; }\n' + s.replace(/\/usr\/bin\/perl(?= -e '[^']*syscall)/, 'lost');
  assert.equal(w.run(lost(backScript(w.dir, 'a.b', 'Test'))).status, 0); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); assert.equal(strays(w), '');
});
test('a Samara that cannot be read is neither locked nor open: nothing changes', MAC, () => {
  const w = lockedWorld(); w.tool('ls', `case "$*" in *Applications*) exit 1 ;; esac; exec /bin/ls "$@"`); stays(w, /stays as it is/);
  const u = world(false, true); u.tool('ls', 'exit 1'); assert.notEqual(u.swap().status, 0); assert.equal(u.who(), 'old'); assert.deepEqual(u.login(), OPEN);
});
test('a Samara started while going back changes the logins closes again; a script cut short does not keep it closed', MAC, () => {
  const w = lockedWorld(); w.tool('ln', `[ -f '${w.data}/moving' ] && touch '${w.home}/said'; exec /bin/ln "$@"`); assert.equal(w.back().status, 0);
  assert.ok(existsSync(path.join(w.home, 'said'))); assert.ok(!existsSync(path.join(w.data, 'moving')));
  const f = path.join(w.data, 'moving'), held = () => false, free = () => true; assert.equal(moving(w.data, held), false, 'no note');
  for (const what of ['4321', '', String(process.pid)]) { put(f, what); assert.equal(moving(w.data, held), true); assert.equal(moving(w.data, free), false); assert.equal(moving(w.data), false, 'left behind: nobody holds the lock'); }
  rmSync(f); mkdirSync(f); assert.equal(moving(w.data), false, 'left behind and not to be read: Samara opens'); assert.equal(moving(w.data, held), true);
});
const putBy = (br: string, f = 'Cookies') => readdirSync(path.join(br, PUT_BY)).map((d) => path.join(br, PUT_BY, d)).map((d) => readFileSync(path.join(d, existsSync(path.join(d, 'before-lock')) ? 'before-lock' : '', f), 'utf8'));
test('going back never deletes a login: each time, the ones it takes out of use are kept a week', MAC, () => {
  const w = lockedWorld(), by = path.join(w.br, PUT_BY); assert.equal(w.back().status, 0);
  assert.deepEqual(putBy(w.br), ['locked']); assert.deepEqual(putBy(w.br, 'Partitions/samara/Cookies'), ['locked']); assert.equal(statSync(by).mode & 0o777, 0o700);
  const first = path.join(by, readdirSync(by)[0]!), again = () => rmSync(path.join(w.home, 'up'), { force: true });
  again(); assert.equal(w.back().status, 0); assert.equal(w.who(), 'new'); put(path.join(w.data, 'Cookies'), 'locked again'); again(); assert.equal(w.back().status, 0);
  assert.deepEqual(putBy(w.br).sort(), ['locked', 'locked again', 'open main'], 'the second time does not cost him the first');
  dropOldLogins(w.br); assert.equal(readdirSync(by).length, 3); const old = new Date(Date.now() - 8 * 86_400_000); utimesSync(first, old, old); dropOldLogins(w.br); assert.deepEqual(putBy(w.br).sort(), ['locked again', 'open main']);
});
test('a Samara whose place was taken while it started closes', () => {
  const f = path.join(tmp(), 'app.asar'); assert.equal(replaced(f), true); put(f, ''); assert.equal(replaced(f), false);
  const m = readFileSync(new URL('../src/macbrowser.ts', import.meta.url), 'utf8'), at = (s: string) => { const i = m.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('if (spare(') > 0 && at('if (spare(') < at('app.requestSingleInstanceLock'), 'a spare copy leaves before anything');
  assert.ok(at('moving(app.') < at('replaced(app.') && at('moving(app.') < at('early(app.') && at('early(app.') < at('overtaken(app.') && at('overtaken(app.') < at('app.whenReady') && at('replaced(app.') < at('mendIfCut(app.') && at('mendIfCut(app.') < at('app.whenReady'), 'the note first, then its place, then the logins, all before anything opens');
  assert.ok(at('await relock(') < at('await samaraBase('), 'saved again before any page can open');
});
test('the re-save stops when it is told to, and what is left stays as it was', async () => {
  let n = 0; const set: string[] = [], rows = ['a', 'b', 'c'].map((name) => ({ host_key: 'x.com', name, path: '/' }));
  const r = await relock({ get: async (q: { name?: string }) => [{ name: q.name, value: 'v', domain: 'x.com', path: '/', hostOnly: true, expirationDate: 9e9 }], set: async (d: { name?: string }) => { set.push(d.name!); n++; }, flushStore: async () => {} } as never, rows, () => n >= 1);
  assert.deepEqual(set, ['a']); assert.deepEqual(r, { saved: 1, left: 2 });
});
test('the new one crashed after he signed in somewhere: that login is kept too', MAC, () => {
  const w = world(false, true); w.tool('open', `[ -f '${w.home}/once' ] || echo 'signed in' > '${w.data}/Cookies'; touch '${w.home}/once'`);
  w.swap(); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); assert.deepEqual(putBy(w.br), ['signed in\n']);
});
test('a login list that fails never costs a login', MAC, () => {
  const u = world(false, true); put(path.join(u.data, 'Cookies.was'), 'ancient'); u.tool('find', 'case "$*" in *Cookies.was*) exit 1 ;; esac; exec /usr/bin/find "$@"');
  assert.notEqual(u.swap().status, 0); assert.equal(u.who(), 'old'); assert.deepEqual(u.login(), OPEN);
});
test('the Mac cannot say whether Samara is open: it counts as open, and nothing moves', MAC, () => { const w = lockedWorld(); w.tool('pgrep', 'exit 3'); stays(w, /did not close/); const u = world(false, true); u.tool('pgrep', 'exit 3'); assert.notEqual(u.swap().status, 0); assert.equal(u.who(), 'old'); });
test('two goings back never meet: the second leaves the first one\'s note and logins alone', MAC, () => {
  const w = lockedWorld(), note = path.join(w.data, 'moving');
  const first = atIt(w.data);
  try { const r = w.back(); assert.equal(r.status, 1); assert.match(r.stdout, /under way/); assert.equal(readFileSync(note, 'utf8'), String(first.pid)); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); assert.equal(strays(w), ''); } finally { first.kill('SIGKILL'); while (moving(w.data)) spawnSync('sleep', ['0.02']); }
  put(note, String(process.pid)); assert.equal(w.back().status, 0, 'a note whose number another program has now does not stop him'); assert.equal(w.who(), 'old'); assert.ok(!existsSync(note));
});
test('he went back himself while the watch looked on: the broken one is not put in again', MAC, () => {
  const w = world(false, true); w.tool('open', `[ -f '${w.home}/once' ] || { d='${w.br}/rollback/Samara.app/Contents'; /bin/mv '${w.app}/Contents' '${w.home}/x'; /bin/mv "$d" '${w.app}/Contents'; /bin/mv '${w.home}/x' "$d"; }; touch '${w.home}/once'`);
  const r = w.swap(); assert.match(r.stdout, /went back himself/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
});
test('a new profile with no logins yet: the old one still comes back when the new one never starts', MAC, () => {
  const w = world(false, true); rmSync(path.join(w.data, 'Cookies')); rmSync(path.join(w.data, 'Partitions'), { recursive: true });
  w.tool('open', `[ -f '${w.home}/once' ] || echo locked > '${w.data}/Cookies'; touch '${w.home}/once'`);
  const r = w.swap(); assert.match(r.stdout, /putting the old one back/); assert.equal(w.who(), 'old'); assert.ok(!existsSync(path.join(w.data, 'Cookies'))); assert.deepEqual(putBy(w.br), ['locked\n']);
});
test('a login file comes back before its journal, so being cut short twice loses neither', MAC, () => {
  const d = tmp(), f = (n: string) => path.join(d, n); put(f('Cookies.was'), 'locked'); put(f('Cookies-journal.was'), 'locked journal'); mkdirSync(f('Cookies'));
  put(f('nobr'), ''); assert.throws(() => mendLogins(d, f('nobr'))); assert.equal(readFileSync(f('Cookies-journal.was'), 'utf8'), 'locked journal', 'it waits for its login file');
  rmSync(f('Cookies'), { recursive: true }); assert.equal(mendLogins(d, path.join(d, 'br')), 2); assert.equal(readFileSync(f('Cookies'), 'utf8'), 'locked'); assert.equal(readFileSync(f('Cookies-journal'), 'utf8'), 'locked journal');
  const w = lockedWorld(); w.tool('stat', `[ ! -e '${w.data}/Cookies.was' ] || exit 1; exec /usr/bin/stat "$@"`); w.tool('mv', when('*Test/./Cookies.was\\ *', 'mv')); assert.match(w.run(noUndo(backScript(w.dir, 'a.b', 'Test'), 'Test/./Cookies.was')).stdout, /Nothing was deleted/);
  assert.equal(readFileSync(path.join(w.data, 'Cookies-journal.was'), 'utf8'), 'locked journal'); assert.ok(mendIfCut(w.data, w.br)); assert.deepEqual(w.login(), SHUT); assert.equal(readFileSync(path.join(w.data, 'Cookies-journal'), 'utf8'), 'locked journal');
});
test('a newer one half made when the new one dies is never taken for the one before', MAC, () => {
  const w = world(false, true); w.tool('open', `[ -f '${w.home}/once' ] || { d='${w.br}/staged/Samara.app/Contents'; mkdir -p "$d/MacOS" "$d/Resources/app"; echo half > "$d/MacOS/Electron"; touch "$d/Resources/app/package.json"; }; touch '${w.home}/once'`);
  const r = w.swap(); assert.match(r.stdout, /putting the old one back/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
  assert.equal(readFileSync(path.join(w.br, 'staged', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 'utf8'), 'half\n', 'left where it was');
});
test('no copy of Samara is deleted until the new one has proven itself; then the old ones go', MAC, () => {
  const w = world(false, true), rb = path.join(w.br, 'rollback', 'Samara.app', 'Contents', 'MacOS', 'Electron'), old = path.join(w.br, 'old'); put(rb, 'older');
  const all = () => spawnSync('find', [w.br, w.app, '-name', 'Electron', '-exec', 'cat', '{}', ';', '-exec', 'echo', ';'], { encoding: 'utf8' }).stdout.trim().split('\n').sort();
  w.swap(); assert.deepEqual(all(), ['new', 'old', 'older']); assert.ok(existsSync(path.join(w.br, 'trying')));
  put(path.join(w.home, 'b.tgz'), ''); const text = macUpdateScript({ version: '2.0.1', commit: 'a'.repeat(12), bundle: path.join(w.home, 'b.tgz'), where: { dir: w.dir, name: 'Test', id: 'a.b' } });
  put(path.join(w.br, 'staged', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 'waits'); w.run(text, 'prepare'); for (const x of ['new', 'old', 'older', 'waits']) assert.ok(all().includes(x), x + ' is still on disk');
  put(path.join(w.br, 'installed.json'), '{"status":"good"}'); w.run(text, 'prepare'); assert.ok(all().includes('waits'), 'both marks, not one'); rmSync(path.join(w.br, 'trying')); w.run(text, 'prepare'); assert.ok(!existsSync(old)); assert.ok(!all().includes('waits')); assert.equal(readFileSync(rb, 'utf8'), 'old', 'and the one to go back to stays');
});
test('the one before was moved on by a newer one being made: it is still found and comes back', MAC, () => {
  const w = world(false, true); w.tool('mv', `case "$1" in */staged/*) exit 1 ;; esac; exec /bin/mv "$@"`);
  w.tool('open', `[ -f '${w.home}/once' ] || { mkdir -p '${w.br}/old'; /bin/mv '${w.br}/staged' '${w.br}/old/staged x'; mkdir -p '${w.br}/staged/Samara.app/Contents/Resources/app'; }; touch '${w.home}/once'`);
  const r = w.swap(); assert.match(r.stdout, /putting the old one back/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
});
test('the watch went back while he waited on his own Go back: his does not undo it', MAC, () => {
  const w = lockedWorld(), d = path.join(w.br, 'rollback', 'Samara.app', 'Contents'); w.tool('osascript', `/bin/mv '${w.app}/Contents' '${w.home}/x'; /bin/mv '${d}' '${w.app}/Contents'; /bin/mv '${w.home}/x' '${d}'`);
  const r = w.back(); assert.match(r.stdout, /just done/); assert.equal(w.who(), 'old');
});
test('the watch moves nothing while he is going back himself', MAC, () => {
  const w = world(false, true), rb = path.join(w.br, 'rollback', 'Samara.app', 'Contents', 'MacOS', 'Electron'); put(rb, 'older');
  w.tool('mv', `case "$1" in */staged/*) [ -f '${w.home}/m' ] || { touch '${w.home}/m'; exit 1; } ;; */rollback/*) exit 1 ;; esac; exec /bin/mv "$@"`); const note = path.join(w.data, 'moving');
  w.tool('open', `[ -s '${note}' ] || { /usr/bin/perl -e 'open(my $f, ">>", "$ARGV[0]/moving.lock"); flock($f, 2); open(my $n, ">", "$ARGV[0]/moving"); print $n $$; close $n; sleep 40' '${w.data}' >/dev/null 2>&1 & while [ ! -s '${note}' ]; do /bin/sleep 0.02; done; }`);
  try { const r = w.swap(); assert.match(r.stdout, /went back himself/); } finally { process.kill(Number(readFileSync(note, 'utf8')), 'SIGKILL'); }
  assert.equal(readFileSync(rb, 'utf8'), 'older'); assert.equal(readFileSync(path.join(w.br, 'staged', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 'utf8'), 'old'); assert.equal(w.who(), 'new');
});
test('what cannot be read is never taken for proven', MAC, () => {
  for (const [how, spoil] of [['list', (w: ReturnType<typeof world>) => w.tool('ls', 'exit 1')], ['half a list', (w: ReturnType<typeof world>) => w.tool('ls', 'echo staged')], ['record', (w: ReturnType<typeof world>) => put(path.join(w.br, 'installed.json'), '{"stat')], ['record cut off after good', (w: ReturnType<typeof world>) => put(path.join(w.br, 'installed.json'), '{"status":"good"')], ['no record', (w: ReturnType<typeof world>) => rmSync(path.join(w.br, 'installed.json'))], ['read', (w: ReturnType<typeof world>) => w.tool('cat', 'case "$*" in *installed.json*) exit 1 ;; esac; exec /bin/cat "$@"')], ['nothing', () => {}]] as const) {
    const w = world(false, true), bundle = path.join(w.home, 'b.tgz'); put(bundle, ''); put(path.join(w.br, 'installed.json'), '{"status":"good"}'); spoil(w);
    w.run(macUpdateScript({ version: '2.0.1', commit: 'a'.repeat(12), bundle, where: { dir: w.dir, name: 'Test', id: 'a.b' } }), 'prepare');
    const left = spawnSync('find', [w.br, '-name', 'Electron', '-exec', 'cat', '{}', ';'], { encoding: 'utf8' }).stdout; assert.equal(left.includes('new'), how !== 'nothing', how);
  }
});
test('into the lock again within the week: the logins kept the first time stay, even when keeping the new ones fails', MAC, () => {
  for (const bad of [false, true]) {
    const w = world(false, true), kept = path.join(w.br, OLD_LOGINS); put(path.join(kept, 'whole'), 'yes\n'); put(path.join(kept, 'Cookies'), 'first time'); const day = new Date(Date.now() - 86_400_000); utimesSync(kept, day, day);
    if (bad) w.tool('mv', 'case "$1" in *.part-*) exit 1 ;; esac; exec /bin/mv "$@"');
    const r = w.swap(); assert.equal(r.status === 0, !bad); assert.equal(w.who(), bad ? 'old' : 'new'); assert.deepEqual(putBy(w.br), ['first time']);
    const by = path.join(w.br, PUT_BY); assert.ok(Date.now() - statSync(path.join(by, readdirSync(by)[0]!)).mtimeMs > 80_000_000, 'its week goes on from when it was made');
  }
});
test('a script that is still running is not written over', MAC, () => {
  const f = path.join(tmp(), 's.sh'); putScript(f, `echo one\nsleep 1\necho two\n`); const run = spawn('bash', [f]); let out = ''; run.stdout.on('data', (d) => { out += d; if (/one/.test(out) && !/two/.test(out)) putScript(f, '#'.repeat(20) + '\necho wrong\necho wrong\n'); });
  return new Promise<void>((done, bad) => run.on('close', () => { try { assert.equal(out, 'one\ntwo\n'); assert.equal(statSync(f).mode & 0o777, 0o700); done(); } catch (e) { bad(e as Error); } }));
});
test('a login file that cannot be looked at stops the mending before its journal goes', MAC, () => {
  const d = tmp(), f = (n: string) => path.join(d, n); put(f('Cookies-journal'), 'the only one'); put(f('Cookies.was'), 'locked'); symlinkSync('Cookies', f('Cookies'));   // a loop: looking at it fails, and not with "not there"
  assert.throws(() => mendLogins(d, path.join(d, 'br')), /ELOOP/); assert.equal(readFileSync(f('Cookies-journal'), 'utf8'), 'the only one'); assert.equal(readFileSync(f('Cookies.was'), 'utf8'), 'locked');
});
test('a kept journal is never beside a locked login file, wherever the power goes', MAC, () => {
  let cuts = 0;
  for (let n = 1; n < 40; n++) {
    const w = lockedWorld(), j = path.join(w.data, 'Cookies-journal'); rmSync(j); put(path.join(w.br, OLD_LOGINS, 'Cookies-journal'), 'kept journal'); sum(path.join(w.br, OLD_LOGINS));
    const r = w.run(`STEP=0; step() { STEP=$((STEP+1)); [ $STEP -ne ${n} ] || kill -9 $$; }; ln() { step; /bin/ln "$@"; }; mv() { step; /bin/mv "$@"; }; rm() { step; /bin/rm "$@"; }\n` + steps(backScript(w.dir, 'a.b', 'Test')));
    if (r.signal !== 'SIGKILL') { assert.equal(r.status, 0); assert.equal(readFileSync(j, 'utf8'), 'kept journal'); assert.deepEqual(w.login(), OPEN); break; }
    cuts++; if (readFileSync(path.join(w.data, 'Cookies'), 'utf8') === 'locked') assert.ok(!existsSync(j), `step ${n}`);
    if (w.who() === 'new') { mendIfCut(w.data, w.br); assert.deepEqual(w.login(), SHUT); assert.ok(!existsSync(j), `step ${n}, mended`); }
  }
  assert.ok(cuts >= 6, `only ${cuts} steps`);
});
test('where updates live inside the profile (a new Mac), the kept logins are never taken for his own', MAC, () => {
  const w = lockedWorld(), at = path.join(w.data, 'browser', OLD_LOGINS); put(path.join(at, 'Cookies'), 'kept'); put(path.join(at, 'Cookies.was'), 'x'); put(path.join(at, 'Cookies.kept'), 'y');
  put(path.join(w.data, MOVED), './Cookies\n'); mendIfCut(w.data, w.br); assert.equal(w.back().status, 0); assert.deepEqual(readdirSync(at).sort(), ['Cookies', 'Cookies.kept', 'Cookies.was']); assert.equal(readFileSync(path.join(at, 'Cookies'), 'utf8'), 'kept');
});
test('the scripts are about the profile this Samara has open, looked up once', () => {
  assert.equal(nameHere(() => 'First'), nameHere(() => 'Second'));
  for (const f of ['macbrowser', 'macsource', 'macupdate']) assert.doesNotMatch(readFileSync(new URL(`../src/${f}.ts`, import.meta.url), 'utf8'), /macAppName|macBundleId/, f);
});
test('sealed code around an engine that is not locked is never made ready', () => {
  const line = macUpdateScript({ version: '2.0.0', commit: 'a'.repeat(12), bundle: '', engine: { app: '/e/Electron.app', version: '45.5.0', locked: true }, where: { dir: '/tmp/x', name: 'Test', id: 'a.b' } }).split('\n').find((l) => l.includes('m.isLocked'))!; assert.ok(line);
  const code = /-e '([^']+)'/.exec(line)![1]!, dir = path.join(tmp(), 'with a space'), fw = path.join(dir, 'fw');
  const at = (wire: string) => { mkdirSync(dir, { recursive: true }); writeFileSync(fw, Buffer.concat([Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'), Buffer.from([1, wire.length]), Buffer.from(wire)])); return spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code, fileURLToPath(new URL('../src/maclock.ts', import.meta.url)), fw], { encoding: 'utf8' }).status; };
  assert.equal(at('010011011'), 0); assert.equal(at('101000001'), 1); rmSync(fw); assert.notEqual(spawnSync(process.execPath, ['--input-type=module', '-e', code, '/nowhere', fw]).status, 0);
});
test('two signings asked for at once go one after the other: the engine stays locked', async () => {
  let inside = 0, most = 0; const x = fakeEngine(castlabs), e = x.engine() as unknown as { sign(): Promise<void>; o: { evs: Evs } }, evs = e.o.evs as unknown as Record<'sign' | 'verify', () => Promise<unknown>>;
  for (const k of ['sign', 'verify'] as const) { const was = evs[k]; evs[k] = async () => { most = Math.max(most, ++inside); await new Promise((r) => setTimeout(r, 5)); const v = await was(); inside--; return v; }; }
  await Promise.all([e.sign(), e.sign()]);
  assert.equal(most, 1); assert.ok(isLocked(x.fw)); assert.equal(x.st.engine?.locked, true); assert.deepEqual(x.checks, [WIRE]);
});
test('logins kept from another profile are never put into this one', MAC, () => {
  const w = lockedWorld(); put(path.join(w.br, OLD_LOGINS, 'whole'), w.data + '2'); stays(w, /could not be put back/);
});
test('a rest of an earlier copy that will not go is never mixed into the new one', MAC, () => {
  const w = world(false, true); put(path.join(w.br, OLD_LOGINS + '.part', 'Cookies'), 'stale'); w.tool('rm', 'case "$*" in *.part) exit 1 ;; esac; exec /bin/rm "$@"');
  assert.equal(w.swap().status, 0); assert.equal(readFileSync(path.join(w.br, OLD_LOGINS, 'Cookies'), 'utf8'), 'open main'); assert.equal(readFileSync(path.join(w.br, OLD_LOGINS + '.part', 'Cookies'), 'utf8'), 'stale', 'left as it was');
});
test('a look that fails is never "not there": tried again, then Samara does not start', () => {
  const err = (code: string) => Object.assign(new Error(code), { code }); let n = 0;
  assert.equal(there('/x', () => { throw err('ENOENT'); }), false); assert.equal(there('/x', () => { if (++n < 3) throw err('EIO'); }), true); assert.equal(n, 3);
  assert.throws(() => there('/x', () => { throw err('EIO'); }), /EIO/); assert.equal(there('/a/x', (f) => { if (f === '/a/x') throw err('EIO'); }), true, 'an error in a folder that is fine: something is there');
  const d = readFileSync(new URL('../src/dirs.ts', import.meta.url), 'utf8'); for (const f of ['macAppName', 'macHome', 'macBundleId']) assert.match(d, new RegExp(`const ${f} = .*exists: Exists = there\\)`));
});
test('a script that died does not change the app any more', MAC, () => {
  const code = /\/usr\/bin\/perl -e '([^']*syscall[^']*)'/.exec(backScript('/tmp/x', 'a.b', 'Test'))![1]!, d = tmp(), a = path.join(d, 'a'), b = path.join(d, 'b'); put(path.join(a, 'x'), 'a'); put(path.join(b, 'x'), 'b');
  const go = (parent: number) => spawnSync('/usr/bin/perl', ['-e', code, a, b, String(parent)]).status;
  assert.equal(go(1), 1); assert.equal(readFileSync(path.join(a, 'x'), 'utf8'), 'a'); assert.equal(go(process.pid), 0); assert.equal(readFileSync(path.join(a, 'x'), 'utf8'), 'b');
});
test('new kept logins that land inside the earlier ones do not count as kept', MAC, () => {
  const w = world(false, true), kept = path.join(w.br, OLD_LOGINS); put(path.join(kept, 'Cookies'), 'first time');
  w.tool('mv', `case "$1" in */${OLD_LOGINS}) exit 0 ;; esac; exec /bin/mv "$@"`);   // as when the earlier ones were not seen
  assert.notEqual(w.swap().status, 0); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); assert.equal(readFileSync(path.join(kept, 'Cookies'), 'utf8'), 'first time');
});
test('no answer about an app is never taken for one: nothing moves', MAC, () => {
  const dead = (s: string) => s.replace(/^WAS=/m, 'state() { :; }\nWAS='), w = lockedWorld();
  const r = w.run(dead(backScript(w.dir, 'a.b', 'Test'))); assert.notEqual(r.status, 0); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT);
  const late = lockedWorld(), q = late.run(backScript(late.dir, 'a.b', 'Test').replace(/^go_back\(\) \{/m, 'go_back() { state() { [ "$1" = "$APP" ] || echo open; };')); assert.notEqual(q.status, 0); assert.equal(late.who(), 'new'); assert.deepEqual(late.login(), SHUT);
  const u = world(false, true); assert.notEqual(u.run(dead(u.text), 'swap').status, 0); assert.equal(u.who(), 'old'); assert.deepEqual(u.login(), OPEN);
});
test('a helper that outlives the script can never take the last copy of a login, whichever step it was', MAC, () => {
  let held = 0;
  for (let n = 1; n < 40; n++) {
    const w = lockedWorld(), late = path.join(w.data, 'Partitions', 'late', 'Cookies'); put(late, 'locked late'); put(late + '-journal', 'late journal');
    // Step n: the script dies, its helper is still to run. Samara mends the logins; then the helper does its work.
    const r = w.run(`STEP=0; step() { STEP=$((STEP+1)); [ $STEP -ne ${n} ] || { printf '%s\\n' "$@" > '${w.home}/left'; kill -9 $$; }; }; for t in ln mv rm; do eval "$t() { step $t \\"\\$@\\"; /bin/$t \\"\\$@\\"; }"; done\n` + steps(backScript(w.dir, 'a.b', 'Test')));
    if (r.signal !== 'SIGKILL') { assert.equal(r.status, 0); break; }
    if (w.who() !== 'new') continue;
    held++; mendIfCut(w.data, w.br); const [tool, ...a] = readFileSync(path.join(w.home, 'left'), 'utf8').trim().split('\n'); if (tool === 'step_out') assert.equal(spawnSync('/usr/bin/perl', ['-e', /^step_out\(\) \{ \/usr\/bin\/perl -e '([^']+)'/m.exec(backScript(w.dir, 'a.b', 'Test'))![1]!, ...a, '1']).status, 1); else spawnSync('/bin/' + tool, a);
    writeFileSync(late, 'newer login'); mendIfCut(w.data, w.br); assert.equal(readFileSync(late, 'utf8'), 'newer login', `step ${n}: ${tool}, made after the mending`); writeFileSync(late, 'locked late');
    assert.deepEqual(w.login(), SHUT, `step ${n}: ${tool} ${a.join(' ')}`); assert.equal(readFileSync(late, 'utf8'), 'locked late', `step ${n}: ${tool}`); assert.equal(readFileSync(late + '-journal', 'utf8'), 'late journal', `step ${n}: ${tool}`); assert.equal(readFileSync(path.join(w.data, 'Cookies-journal'), 'utf8'), 'locked journal', `step ${n}: ${tool}`);
  }
  assert.equal(held, 12, `${held} steps`);
});
// The app swap, held up between its own check and the change; then the script dies. `run` starts it, `helper` is what is left.
const freeze = async (w: ReturnType<typeof world>, script: string, ...args: string[]) => {
  const out = path.join(w.home, 'in'), f = path.join(w.home, 'late.sh'); writeFileSync(f, script.replace(/LSR=[^\n;]+/, 'LSR=true').replace('exit(syscall(488', () => `open(my $o, ">", "${out}"); print $o $$; close $o; sleep 60; exit(syscall(488`));
  const run = spawn('bash', [f, ...args], { stdio: 'ignore', env: { ...process.env, HOME: w.home, BASH_ENV: w.bin } });
  for (let i = 0; i < 200 && !(existsSync(out) && readFileSync(out, 'utf8')); i++) await new Promise((r) => setTimeout(r, 50));
  const helper = Number(readFileSync(out, 'utf8')), gone = new Promise((r) => run.on('exit', r)); run.kill('SIGKILL'); await gone; return helper;
};
test('the same for an update: with its helper still to change the app, nothing opens, goes back or is made ready there', MAC, async () => {
  const w = world(false, true), helper = await freeze(w, w.text, 'swap'); assert.ok(helper > 1);
  try {
    assert.equal(moving(w.data), true); put(path.join(w.br, 'rollback', 'Samara.app', 'Contents', 'x'), ''); assert.match(w.back().stdout, /under way/);
    const p = w.run(w.text, 'prepare'); assert.equal(p.status, 1); assert.match(p.stdout, /still in use by another update/);
    assert.equal(readFileSync(path.join(w.br, 'staged', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 'utf8'), 'new'); assert.match(w.swap().stdout, /being changed already/); assert.equal(w.who(), 'old');
  } finally { process.kill(helper, 'SIGKILL'); }
  for (let i = 0; i < 40 && moving(w.data); i++) await new Promise((r) => setTimeout(r, 25));
  rmSync(path.join(w.home, 'up'), { force: true }); assert.equal(w.swap().status, 0); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), OPEN);
});
test('a new one being made there that wakes up late never changes under an update: the update waits its turn', MAC, async () => {
  const w = world(false, true), out = path.join(w.home, 'in'), f = path.join(w.home, 'slow.sh'), bundle = path.join(w.home, 'b.tgz'); put(bundle, '');
  const make = macUpdateScript({ version: '2.0.1', commit: 'a'.repeat(12), bundle, where: { dir: w.dir, name: 'Test', id: 'a.b' } }), at = '  rm -f "$STAGE/version"\n  clear_old\n'; assert.ok(make.includes(at));
  writeFileSync(f, make.replace(at, () => `echo in > '${out}'; /bin/sleep 60\n` + at)); const run = spawn('bash', [f, 'prepare'], { stdio: 'ignore', detached: true, env: { ...process.env, HOME: w.home, BASH_ENV: w.bin } });
  for (let i = 0; i < 200 && !existsSync(out); i++) await new Promise((r) => setTimeout(r, 50));
  const gone = new Promise((r) => run.on('exit', r));
  try {
    const r = w.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /still being made ready/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
    assert.match(w.run(make, 'prepare').stdout, /still in use/); assert.equal(readFileSync(path.join(w.br, 'staged', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 'utf8'), 'new'); assert.equal(moving(w.data), false, 'Samara itself still opens');
  } finally { process.kill(-run.pid!, 'SIGKILL'); await gone; }
  rmSync(path.join(w.home, 'up'), { force: true }); assert.equal(w.swap().status, 0); assert.equal(w.who(), 'new');
});
test('another Samara was put in while an update waited: the update does not go over it', MAC, () => {
  const w = world(false, true); w.tool('osascript', `/bin/mv '${w.app}/Contents' '${w.home}/x'; /bin/cp -R '${w.home}/x' '${w.app}/Contents'; echo other > '${w.app}/Contents/MacOS/Electron'`);
  const r = w.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /put in meanwhile/); assert.equal(w.who(), 'other\n'); assert.deepEqual(w.login(), OPEN); assert.ok(!existsSync(path.join(w.data, 'moving')));
});
test('while any helper of a going back still runs, Samara does not open, even with the script itself dead', MAC, async () => {
  const w = lockedWorld(), out = path.join(w.home, 'in');
  // The app swap, held up between its own check and the change; the script dies meanwhile.
  const s = backScript(w.dir, 'a.b', 'Test').replace('exit(syscall(488', () => `open(my $o, ">", "${out}"); print $o $$; close $o; sleep 60; exit(syscall(488`);
  const f = path.join(w.home, 'late.sh'); writeFileSync(f, s); const run = spawn('bash', [f], { stdio: 'ignore', env: { ...process.env, HOME: w.home, BASH_ENV: w.bin } });
  for (let i = 0; i < 200 && !(existsSync(out) && readFileSync(out, 'utf8')); i++) await new Promise((r) => setTimeout(r, 50));
  const helper = Number(readFileSync(out, 'utf8')); assert.ok(helper > 1);
  try {
    assert.equal(moving(w.data), true); const gone = new Promise((r) => run.on('exit', r)); run.kill('SIGKILL'); await gone;
    assert.equal(moving(w.data), true, 'the script is dead, its helper is not'); const again = w.back(); assert.equal(again.status, 1); assert.match(again.stdout, /under way/);
  } finally { process.kill(helper, 'SIGKILL'); }
  for (let i = 0; i < 40 && moving(w.data); i++) await new Promise((r) => setTimeout(r, 25));
  assert.equal(moving(w.data), false); mendIfCut(w.data, w.br); assert.deepEqual(w.login(), SHUT); assert.equal(w.who(), 'new'); assert.equal(w.back().status, 0); assert.equal(w.who(), 'old');
});
test('the lock is let go before Samara is opened again', () => { const s = backScript('/tmp/x', 'a.b', 'Test'), g = /^go_back\(\) .*$/m.exec(s)![0]; assert.match(g, /let_go; return \$r; \}$/); assert.match(s, /^let_go\(\) .*exec 9>&-/m);
  const u = world(false, true).text; assert.match(u, /let_stage; let_go\nlaunch\n/); assert.match(u, /trap 'let_stage; let_go; launch' EXIT/); });
test('the mending keeps what it finds in a login file\'s place', MAC, () => {
  const w = lockedWorld(); rmSync(path.join(w.data, 'Cookies-journal')); put(path.join(w.data, 'Cookies.was'), 'older'); put(path.join(w.data, 'Cookies'), 'newer login'); mendLogins(w.data, w.br);
  assert.equal(readFileSync(path.join(w.data, 'Cookies'), 'utf8'), 'older'); assert.deepEqual(putBy(w.br), ['newer login']);
});
test('a step that was done but said it was not is undone like any other', MAC, () => {
  const done = (what: string) => `for t in mv ln; do eval "$t() { /bin/$t \\"\\$@\\" || return 1; local IFS=' '; case \\"\\$*\\" in ${what}) return 1 ;; esac; }"; done\n`;
  for (const what of ['*./Cookies-journal.kept*', '*./Cookies.kept*', '*samara/Cookies.kept*', '*./Cookies\\ *Cookies.was', 'step_out', 'step_out late']) {
    const w = lockedWorld(), j = path.join(w.data, 'Cookies-journal'), late = path.join(w.data, 'Partitions', 'late', 'Cookies'); put(late, 'locked late'); if (!what.startsWith('step_out')) rmSync(j); put(path.join(w.br, OLD_LOGINS, 'Cookies-journal'), 'kept journal');
    const s = backScript(w.dir, 'a.b', 'Test'), r = w.run(what.startsWith('step_out') ? s.replace(/^(step_out\(\) \{.*); \}$/m, (_, f: string) => `${f} || return 1; case "$1" in ${what === 'step_out' ? '*journal' : '*late*'}) return 1 ;; esac; }`) : done(what) + s);
    assert.equal(r.status, 1, what + r.stdout + r.stderr); assert.equal(w.who(), 'new', what); assert.deepEqual(w.login(), SHUT, what); assert.equal(readFileSync(late, 'utf8'), 'locked late', what); assert.equal(strays(w), '', what);
    if (what.startsWith('step_out')) assert.equal(readFileSync(j, 'utf8'), 'locked journal', what); else assert.ok(!existsSync(j), what + ': no kept journal beside a locked login');
  }
});
test('moving a journal aside fails: everything stays', MAC, () => {
  const w = lockedWorld(), r = w.run(backScript(w.dir, 'a.b', 'Test').replace(/^step_out\(\) \{/m, 'step_out() { return 1;')); assert.equal(r.status, 1); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); assert.equal(strays(w), ''); assert.equal(readFileSync(path.join(w.data, 'Cookies-journal'), 'utf8'), 'locked journal');
});
test('the change fails and the undo cannot look: it stops there, and no journal is lost in the mending', MAC, () => {
  const w = lockedWorld(), j = path.join(w.data, 'Cookies-journal');
  const s = backScript(w.dir, 'a.b', 'Test').replace(/\/usr\/bin\/perl(?= -e '[^']*syscall)/, 'false').replace('my @w = stat $was;', 'my @w = stat $was; if ($was =~ m{Test/./Cookies.was$}) { @w = (); $! = 5; }');
  const r = w.run(s); assert.equal(r.status, 1); assert.match(r.stdout, /Nothing was deleted/); assert.equal(readFileSync(j + '.was', 'utf8'), 'locked journal', 'it waits for its login file');
  mendIfCut(w.data, w.br); assert.deepEqual(w.login(), SHUT); assert.equal(readFileSync(j, 'utf8'), 'locked journal'); assert.equal(strays(w), '');
});
test('the mending puts a journal by, and never deletes one', MAC, () => {
  const w = lockedWorld(); put(path.join(w.data, 'Cookies.was'), 'mine'); mendLogins(w.data, w.br);
  assert.equal(readFileSync(path.join(w.data, 'Cookies'), 'utf8'), 'mine'); assert.ok(!existsSync(path.join(w.data, 'Cookies-journal'))); assert.deepEqual(putBy(w.br, 'Cookies-journal'), ['locked journal']);
});
test('a folder that has nothing to do with logins and cannot be read never keeps Samara closed, or stops going back', MAC, () => {
  const w = lockedWorld(), shut = path.join(w.data, 'Service Worker'); mkdirSync(shut); put(path.join(w.data, 'Network', 'Cookies.was'), 'net'); put(path.join(w.data, 'Partitions', 'samara', 'Deep', 'Cookies.was'), 'not one'); chmodSync(shut, 0o000);
  try { mendLogins(w.data, w.br); assert.equal(readFileSync(path.join(w.data, 'Network', 'Cookies'), 'utf8'), 'net'); assert.ok(existsSync(path.join(w.data, 'Partitions', 'samara', 'Deep', 'Cookies.was')));
    const r = w.back(); assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); assert.ok(!existsSync(path.join(w.data, 'Network', 'Cookies')), 'one made since the lock is found there too'); } finally { chmodSync(shut, 0o755); }
});
test('nothing was cut short: a folder of logins that cannot be read never keeps Samara closed', MAC, () => {
  const w = lockedWorld(), p = path.join(w.data, 'Partitions', 'unused'), mark = path.join(w.data, MOVED); mkdirSync(p, { recursive: true }); chmodSync(p, 0o000);
  try {
    assert.equal(mendIfCut(w.data, w.br), 0); assert.notEqual(w.back().status, 0); assert.ok(!existsSync(mark), 'stopped before anything was touched'); assert.deepEqual(w.login(), SHUT); assert.equal(mendIfCut(w.data, w.br), 0);
    put(mark, './Cookies\n'); assert.equal(mendIfCut(w.data, w.br), 0); assert.ok(!existsSync(mark), 'that folder had nothing to do with it');
  } finally { chmodSync(p, 0o755); }
  assert.equal(mendIfCut(w.data, w.br), 0); assert.ok(!existsSync(mark)); rmSync(path.join(w.home, 'up'), { force: true }); assert.equal(w.back().status, 0); assert.deepEqual(w.login(), OPEN); assert.ok(!existsSync(mark), 'gone back, nothing waits');
  const u = lockedWorld(); u.tool('sync', 'exit 1'); assert.notEqual(u.back().status, 0); assert.equal(u.who(), 'new'); assert.deepEqual(u.login(), SHUT); assert.equal(strays(u), '');
});
test('a folder of logins is shut while the kept ones are copied there: nothing had moved, so Samara opens', MAC, () => {
  const w = lockedWorld(), p = path.join(w.data, 'Partitions', 'samara');
  w.tool('cp', `case "$*" in *Partitions*.kept) /bin/chmod 000 '${p}' ;; esac; exec /bin/cp "$@"`);
  try { assert.notEqual(w.back().status, 0); assert.equal(w.who(), 'new'); assert.ok(!existsSync(path.join(w.data, MOVED))); assert.equal(mendIfCut(w.data, w.br), 0); } finally { chmodSync(p, 0o755); }
  assert.deepEqual(w.login(), SHUT);
  put(path.join(p, 'Cookies.kept'), 'half'); assert.equal(mendIfCut(w.data, w.br), 0); assert.equal(strays(w), '', 'a copy left behind is cleared at the next start');
});
test('a kept copy that can be neither moved nor deleted never keeps Samara closed', MAC, () => {
  const w = lockedWorld(), k = path.join(w.data, 'Cookies.kept'), free = () => spawnSync('/usr/bin/chflags', ['nouchg', k]);
  w.tool('sync', `/usr/bin/chflags uchg '${k}'`);
  try {
    assert.notEqual(w.back().status, 0); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); assert.ok(existsSync(k)); assert.ok(!existsSync(path.join(w.data, MOVED)), 'every login is back'); assert.equal(mendIfCut(w.data, w.br), 0);
    renameSync(path.join(w.data, 'Cookies'), path.join(w.data, 'Cookies.was')); put(path.join(w.data, MOVED), './Cookies\n./Cookies-journal\n'); assert.equal(mendIfCut(w.data, w.br), 1); assert.deepEqual(w.login(), SHUT); assert.ok(!existsSync(path.join(w.data, MOVED)));
  } finally { free(); }
  const mark = path.join(w.data, MOVED); put(mark, ''); spawnSync('/usr/bin/chflags', ['uchg', mark]); try { assert.equal(mendIfCut(w.data, w.br), 0, 'nor a record that cannot be deleted'); } finally { spawnSync('/usr/bin/chflags', ['nouchg', mark]); }
  mendIfCut(w.data, w.br); assert.equal(strays(w), ''); assert.ok(!existsSync(mark));
});
test('a folder of logins is shut after the note was written: the others come back, Samara opens, and that one later', MAC, () => {
  const w = lockedWorld(), p = path.join(w.data, 'Partitions', 'samara'), mark = path.join(w.data, MOVED); w.tool('sync', `/bin/chmod 000 '${p}'`);
  try {
    assert.notEqual(w.back().status, 0); assert.equal(w.who(), 'new'); assert.match(readFileSync(mark, 'utf8'), /Partitions\/samara\/Cookies\n/); assert.equal(readFileSync(path.join(w.data, 'Cookies'), 'utf8'), SHUT[0]);
    mendIfCut(w.data, w.br); assert.ok(existsSync(mark)); assert.equal(readFileSync(path.join(w.data, 'Cookies'), 'utf8'), SHUT[0]);
  } finally { chmodSync(p, 0o755); }
  mendIfCut(w.data, w.br); assert.deepEqual(w.login(), SHUT); assert.equal(strays(w), ''); assert.ok(!existsSync(mark));
});
test('a folder of logins can only be read any more: its journal waits, nothing can be changed there, and Samara opens', MAC, () => {
  const w = lockedWorld(), p = path.join(w.data, 'Partitions', 'samara'), mark = path.join(w.data, MOVED); put(path.join(p, 'Cookies-journal'), 'its journal');
  w.tool('ln', `case "$1" in *Partitions*) /bin/chmod 555 '${p}' ;; esac; exec /bin/ln "$@"`);
  try {
    assert.notEqual(w.back().status, 0); assert.equal(w.who(), 'new'); assert.ok(existsSync(path.join(p, 'Cookies-journal.was'))); assert.ok(existsSync(mark));
    mendIfCut(w.data, w.br); assert.ok(existsSync(mark)); assert.equal(readFileSync(path.join(w.data, 'Cookies'), 'utf8'), SHUT[0]);
    chmodSync(p, 0o755); put(path.join(p, 'Cookies-journal'), 'another'); chmodSync(p, 0o555); assert.throws(() => mendIfCut(w.data, w.br), /EACCES/, 'with a journal there it could be changed: closed');
  } finally { chmodSync(p, 0o755); }
  rmSync(path.join(p, 'Cookies-journal')); mendIfCut(w.data, w.br); assert.deepEqual(w.login(), SHUT); assert.equal(readFileSync(path.join(p, 'Cookies-journal'), 'utf8'), 'its journal'); assert.ok(!existsSync(mark));
});
test('SQLite itself: a login list in a folder nothing can be written in cannot be changed', MAC, () => {
  const d = path.join(tmp(), 'p'), c = path.join(d, 'Cookies'), sql = (q: string) => spawnSync('/usr/bin/sqlite3', [c, q], { encoding: 'utf8' }); mkdirSync(d); assert.equal(sql('create table t(v); insert into t values(1);').status, 0); const before = readFileSync(c);
  chmodSync(d, 0o555); try { for (const m of ['delete', 'truncate', 'persist', 'wal']) { assert.notEqual(sql(`pragma journal_mode=${m}; insert into t values(2);`).status, 0); assert.deepEqual(readFileSync(c), before); } } finally { chmodSync(d, 0o755); }
});
test('the folder of the updates is shut: nothing is under way, and Samara opens', MAC, () => {
  const w = lockedWorld(); chmodSync(w.br, 0o000);
  try { assert.equal(moving(w.data), false); assert.equal(mendIfCut(w.data, w.br), 0); assert.deepEqual(w.login(), SHUT); assert.notEqual(w.back().status, 0); } finally { chmodSync(w.br, 0o755); }
  assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT);
});
test('one that could not start never takes the place of the one that does, back or forward', MAC, () => {
  for (const hurt of ['its program is gone', 'a helper may not be run', 'the seal is broken']) {
    const w = lockedWorld(), old = path.join(w.br, 'rollback', 'Samara.app', 'Contents'), helper = path.join(old, 'Frameworks', 'H.app', 'Contents', 'MacOS', 'H'); put(helper, 'h');
    if (hurt === 'its program is gone') rmSync(path.join(old, 'MacOS', 'Electron')); else if (hurt === 'a helper may not be run') chmodSync(helper, 0o644); else w.tool('codesign', 'exit 1');
    const r = w.back(); assert.equal(r.status, 1, hurt); assert.match(r.stdout, /damaged and would not start/); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); assert.equal(strays(w), ''); assert.equal(moving(w.data), false); assert.ok(!existsSync(path.join(w.data, 'moving')));
  }
  // After an update too: he closed the new one himself in its first minute. The one before is damaged, so the new one stays and opens again.
  const v = world(false, true); v.tool('open', `echo opened >> '${v.home}/opened'; rm -f '${v.br}/rollback/Samara.app/Contents/MacOS/Electron'`); const a = v.swap();
  assert.match(a.stdout, /damaged and would not start/); assert.equal(v.who(), 'new'); assert.deepEqual(v.login(), OPEN); assert.match(a.stdout, /stays as it was/); assert.ok(readFileSync(path.join(v.home, 'opened'), 'utf8').split('\n').length > 6, 'opened again after that (each launch tries five times)'); assert.ok(!existsSync(path.join(v.data, 'moving'))); assert.equal(strays(v), '');
  const u = world(false, true); chmodSync(path.join(u.br, 'staged', 'Samara.app', 'Contents', 'MacOS', 'Electron'), 0o644); const r = u.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /would not start/); assert.equal(u.who(), 'old'); assert.deepEqual(u.login(), OPEN);
});
test('the new one cannot even be read after the change: the one before still comes back, with its own logins', MAC, () => {
  for (const [was, now] of [[true, true], [false, false], [false, true]] as const) {
    const w = world(was, now), res = path.join(w.app, 'Contents', 'Resources'), said = `${was} to ${now}`; w.tool('open', `[ -f '${w.home}/shut' ] || { touch '${w.home}/shut'; /bin/chmod 000 '${res}'; }`);
    const before = w.login(), r = w.swap(); assert.equal(w.who(), 'old', said + r.stdout); assert.deepEqual(w.login(), before, said); assert.equal(strays(w), ''); assert.match(r.stdout, /putting the old one back/);
    spawnSync('/bin/chmod', ['-R', 'u+rwX', w.home]);
  }
  // The same just before the change, after every other look: it does not go in.
  for (const now of [true, false]) {
    const w = world(false, now), res = path.join(w.br, 'staged', 'Samara.app', 'Contents', 'Resources'), text = w.text.replace('NOWIS="$(state "$STAGE', () => `/bin/chmod 000 '${res}'; NOWIS="$(state "$STAGE`); assert.notEqual(text, w.text);
    const before = w.login(), r = w.run(text, 'swap'); chmodSync(res, 0o755); assert.notEqual(r.status, 0); assert.match(r.stdout, /cannot be read/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), before); assert.ok(existsSync(path.join(w.home, 'opened'))); assert.equal(moving(w.data), false);
  }
  // Nobody knows what is there, and the one before is open: never put on logins that may be locked.
  const u = lockedWorld(); chmodSync(path.join(u.app, 'Contents', 'Resources'), 0o000); try { assert.notEqual(u.back().status, 0); assert.equal(u.who(), 'new'); assert.deepEqual(u.login(), SHUT); } finally { chmodSync(path.join(u.app, 'Contents', 'Resources'), 0o755); }
});
test('the one before is damaged while the logins are moved: the logins go back and this Samara stays', MAC, () => {
  const w = lockedWorld(), res = path.join(w.br, 'rollback', 'Samara.app', 'Contents', 'Resources'); w.tool('mv', `/bin/mv "$@"; r=$?; case "$*" in *.kept*) /bin/chmod 000 '${res}' ;; esac; exit $r`);
  const r = w.back(); chmodSync(res, 0o755); assert.equal(r.status, 1, r.stdout); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); assert.equal(strays(w), ''); assert.ok(!existsSync(path.join(w.data, MOVED))); assert.ok(existsSync(path.join(w.home, 'opened')));
});
test('a spare copy among the updates never opens; the one in its place, an engine and a test run do', () => {
  const d = tmp(), br = path.join(d, 'browser'), exe = (p: string) => path.join(p, 'Samara.app', 'Contents', 'MacOS', 'Electron');
  for (const n of ['staged', 'staged-next', 'rollback', 'old/previous', '..saved']) { put(exe(path.join(br, n)), ''); assert.equal(spare(exe(path.join(br, n)), br), true, n); }
  put(exe(path.join(d, 'Applications')), ''); assert.equal(spare(exe(path.join(d, 'Applications')), br), false); assert.equal(spare(path.join(br, 'engines', 'x', 'Electron'), br), false); assert.equal(spare(path.join(d, 'browser2', 'Electron'), br), false); assert.equal(spare(path.join(d, 'nowhere', 'Electron'), path.join(d, 'none')), false);
  symlinkSync(path.join(br, 'staged'), path.join(d, 'way')); assert.equal(spare(exe(path.join(d, 'way')), br), true, 'through a link too');
});
test('a login folder or file that only points elsewhere: no lock and no going back, rather than logins passed over', MAC, () => {
  for (const what of ['Partitions/samara', 'Partitions', 'Cookies', 'Partitions/samara/Cookies']) for (const w of [world(false, true), lockedWorld()]) {
    const f = path.join(w.data, what), far = path.join(w.home, 'far'), was = w.who(), before = w.login(); renameSync(f, far); symlinkSync(far, f);
    const r = was === 'old' ? w.swap() : w.back(); assert.notEqual(r.status, 0, what); assert.equal(w.who(), was, what); assert.deepEqual(w.login(), before, what); assert.equal(strays(w), '');
  }
  const ok = world(false, true); symlinkSync('x-1', path.join(ok.data, 'SingletonLock')); symlinkSync('y', path.join(ok.data, 'Partitions', 'samara', 'Other')); assert.equal(ok.swap().status, 0); assert.equal(ok.who(), 'new');
});
test('a version from before the guard rests while it waits, and going back wakes it; one that has the guard is left alone', MAC, () => {
  const w = lockedWorld(), c = path.join(w.br, 'rollback', 'Samara.app', 'Contents'), exe = path.join(c, 'MacOS', 'Electron'), runs = () => (statSync(exe).mode & 0o111) !== 0;
  put(path.join(c, 'Resources', 'app', 'src', 'maclock.ts'), readFileSync(new URL('../src/maclock.ts', import.meta.url))); assert.equal(restOld(w.br), false); assert.ok(runs());
  rmSync(path.join(c, 'Resources', 'app', 'src'), { recursive: true }); assert.equal(restOld(w.br), true); assert.ok(!runs()); assert.equal(restOld(w.br), false);
  // Never woken while the logins are locked, not even for a moment: a cut there would leave one that could open them.
  w.tool('chmod', `echo "$*" >> '${w.home}/modes'; exec /bin/chmod "$@"`); stays(w, /stays at rest/); assert.ok(!runs()); assert.ok(!existsSync(path.join(w.home, 'modes')) || !readFileSync(path.join(w.home, 'modes'), 'utf8').includes('755'));
  // From one that is open, it is.
  const res = path.join(w.app, 'Contents', 'Resources'); rmSync(path.join(res, 'app.asar')); put(path.join(res, 'app', 'package.json'), ''); rmSync(path.join(w.home, 'up'), { force: true });
  assert.equal(w.back().status, 0); assert.equal(w.who(), 'old'); assert.ok(statSync(path.join(w.app, 'Contents', 'MacOS', 'Electron')).mode & 0o111); assert.equal(restOld(path.join(w.home, 'none')), false);
});
test('no lock while an older version that is kept could still be opened; a going back that fails puts it to rest again', MAC, () => {
  const x = (f: string) => (statSync(f).mode & 0o111) !== 0, kept = (br: string, at: string) => { const e = path.join(br, at, 'Samara.app', 'Contents', 'MacOS', 'Electron'); put(e, 'older'); put(path.join(br, at, 'Samara.app', 'Contents', 'Resources', 'app', 'package.json'), ''); return e; };
  const w = world(false, true), a = kept(w.br, 'rollback'), b = kept(w.br, 'old/previous-1'); w.tool('chmod', 'case "$1" in a-x) exit 1 ;; esac; exec /bin/chmod "$@"');
  let r = w.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /could not be put to rest/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); assert.ok(x(a) && x(b));
  const v = world(false, true), c = kept(v.br, 'old/previous-1'); let seen = true; kept(v.br, 'rollback'); v.tool('osascript', 'exit 0'); v.tool('open', `[ -f '${v.home}/said' ] || { [ -x '${c}' ] && echo yes || echo no; } > '${v.home}/said'; touch '${v.home}/up'`);
  r = v.swap(); assert.equal(r.status, 0, r.stdout); assert.equal(v.who(), 'new'); seen = readFileSync(path.join(v.home, 'said'), 'utf8').trim() !== 'no'; assert.equal(seen, false, 'at rest before the locked one opens');
  const o = world(false, false), e = kept(o.br, 'old/previous-1'); o.tool('chmod', 'case "$1" in a-x) exit 1 ;; esac; exec /bin/chmod "$@"'); assert.equal(o.swap().status, 0, 'no lock, nothing to ask'); void e;
  // One of the two folders cannot be looked at: that is not the same as nothing in it.
  const z = world(false, true), y = kept(z.br, 'old/previous-1'), up = path.join(z.br, 'old'); chmodSync(up, 0o000);
  try { r = z.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /could not be put to rest/); assert.equal(z.who(), 'old'); assert.deepEqual(z.login(), OPEN); } finally { chmodSync(up, 0o755); } assert.ok(x(y));
  // Wherever it lies: made ready behind another and forgotten, a differently named one, a folder that is only a link.
  for (const at of ['staged-next', 'rollback/x', 'saved/a/b/c/d/e/f', 'Resources/x', 'saved/Contents/Resources', 'npm-cache']) { const k = world(false, true), g = kept(k.br, at); assert.equal(k.swap().status, 0, at); assert.equal(k.who(), 'new'); assert.ok(!x(g), at); }
  // As the older updates put them away: the app itself renamed, or only its insides.
  const q = world(false, true), app1 = path.join(q.br, 'old', 'previous 2026-12-29-120000-1'), in1 = path.join(q.br, 'old', 'failed 2026-12-29-120000-2'); kept(q.br, 'rollback');
  renameSync(path.join(q.br, 'rollback', 'Samara.app'), (mkdirSync(path.join(q.br, 'old')), app1)); kept(q.br, 'rollback'); renameSync(path.join(q.br, 'rollback', 'Samara.app', 'Contents'), in1);
  q.tool('osascript', 'exit 0'); q.tool('rm', 'case "$*" in *previous*|*failed*) exit 1 ;; esac; exec /bin/rm "$@"'); assert.equal(q.swap().status, 0); assert.equal(q.who(), 'new'); assert.ok(!x(path.join(app1, 'Contents', 'MacOS', 'Electron'))); assert.ok(!x(path.join(in1, 'MacOS', 'Electron')));
  // A place for copies that is a link: the guard would not know a copy there, so no lock. Any other way out of the folder: at rest, guard or not.
  for (const at of ['rollback', 'Rollback', 'old', 'staged-next', 'rollback/Samara.app']) { const p = world(false, true), far = path.join(p.home, 'far'); mkdirSync(far); mkdirSync(path.dirname(path.join(p.br, at)), { recursive: true }); symlinkSync(far, path.join(p.br, at));
    r = p.swap(); assert.notEqual(r.status, 0, at); assert.match(r.stdout, /could not be put to rest/); assert.equal(p.who(), 'old'); assert.deepEqual(p.login(), OPEN); }
  const m = world(false, true), out = kept(m.home, 'far'); put(path.join(m.home, 'far', 'Samara.app', 'Contents', 'Resources', 'app', 'src', 'maclock.ts'), GUARD); symlinkSync(path.join(m.home, 'far'), path.join(m.br, 'elsewhere'));
  const inEng = kept(m.br, 'engines/e'); put(path.join(m.br, 'engines', 'e', 'Samara.app', 'Contents', 'Resources', 'app', 'src', 'maclock.ts'), GUARD); assert.equal(m.swap().status, 0); assert.ok(!x(out)); assert.ok(!x(inEng), 'a whole Samara among the engines, where the guard does not look');
  // The link castLabs' check leaves to the one in its place: that one is never put to rest, guard or not. Engines stay as they are.
  const l = world(false, true), eng = path.join(l.br, 'engines', 'e', 'Electron.app', 'Contents', 'MacOS', 'Electron'), mine = path.join(l.app, 'Contents'); put(eng, ''); mkdirSync(path.join(l.br, 'vmp-check')); symlinkSync(l.app, path.join(l.br, 'vmp-check', 'Samara.app')); rmSync(path.join(mine, 'Resources', 'app', 'src'), { recursive: true });
  l.tool('cp', 'case "$*" in *samara/Cookies*) exit 1 ;; esac; exec /bin/cp "$@"'); assert.notEqual(l.swap().status, 0); assert.equal(l.who(), 'old'); assert.ok(x(path.join(mine, 'MacOS', 'Electron'))); assert.ok(x(eng));
  // The one that is ready cannot be read at the very moment that decides about the rest: nothing goes in.
  const n = world(false, true), h = kept(n.br, 'rollback'), ask = 'case "$(state "$STAGE/Samara.app")" in locked) NOWLOCK=yes'; assert.ok(n.text.includes(ask));
  r = n.run(n.text.replace(ask, () => 'case unknown in locked) NOWLOCK=yes'), 'swap'); assert.notEqual(r.status, 0); assert.match(r.stdout, /cannot be read/); assert.equal(n.who(), 'old'); assert.deepEqual(n.login(), OPEN); assert.ok(x(h));
  const u = lockedWorld(), old = path.join(u.br, 'rollback', 'Samara.app', 'Contents', 'MacOS', 'Electron'); rmSync(path.join(u.br, 'rollback', 'Samara.app', 'Contents', 'Resources', 'app', 'src'), { recursive: true }); u.tool('cp', 'case "$*" in *.kept*) exit 1 ;; esac; exec /bin/cp "$@"');
  assert.notEqual(u.back().status, 0); assert.equal(u.who(), 'new'); assert.deepEqual(u.login(), SHUT); assert.ok(!x(old), 'at rest again');
});
test('no lock while the update before is still watched over: that watch could put an open Samara back without the logins', MAC, async () => {
  const w = world(false, true), old = path.join(w.dir, 'update.sh'); writeFileSync(old, 'read x\n'); assert.equal(watched(w.dir), false);
  const c = spawn('/bin/bash', [old, 'swap'], { stdio: ['pipe', 'ignore', 'ignore'] }), done = new Promise((r) => c.on('exit', r)); await new Promise((r) => setTimeout(r, 300));
  try {
    assert.equal(watched(w.dir), true); assert.equal(watched(w.home), false, 'another folder is not this one');
    const r = w.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /still being looked after/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
    const o = world(false, false); writeFileSync(path.join(o.dir, 'update.sh'), ''); assert.equal(o.swap().status, 0, 'only into the lock');
  } finally { c.stdin.end('\n'); await done; }
  // A going back from before the lock, held up before it moved anything.
  const g = spawn('/bin/bash', ['-c', `APP="$HOME/Applications/Samara.app"; BR='${path.join(w.dir, 'browser')}'\nread x`], { stdio: ['pipe', 'ignore', 'ignore'] }), gone = new Promise((r) => g.on('exit', r)); await new Promise((r) => setTimeout(r, 300));
  try { assert.equal(watched(w.dir), true); } finally { g.stdin.end('\n'); await gone; }
  assert.equal(watched(w.dir), false); rmSync(path.join(w.home, 'up'), { force: true }); assert.equal(w.swap().status, 0); assert.equal(w.who(), 'new');
});
test('an open one that was still starting when the locked one came in closes again', () => {
  const app = path.join(tmp(), 'Resources', 'app'), no = (code: string) => (f: string) => { if (f.endsWith('.asar')) throw Object.assign(new Error('x'), { code }); return statSync(f); };
  assert.equal(overtaken(app), true, 'gone'); mkdirSync(app, { recursive: true }); assert.equal(overtaken(app), false); assert.equal(overtaken(app, no('EACCES')), true, 'nobody can say'); assert.equal(overtaken(app, no('ENOENT')), false);
  put(app + '.asar', ''); assert.equal(overtaken(app), true); rmSync(app, { recursive: true }); assert.equal(overtaken(app), true); put(app, 'a file'); rmSync(app + '.asar'); assert.equal(overtaken(app), true);
});
test('no note or record is ever written into what had its name before', MAC, () => {
  for (const link of [linkSync, symlinkSync]) {
    const w = lockedWorld(), c = path.join(w.data, 'Cookies'); link(c, path.join(w.data, MOVED)); w.tool('codesign', `[ -f '${w.home}/n' ] && exit 1; touch '${w.home}/n'`);
    assert.notEqual(w.back().status, 0); assert.deepEqual(w.login(), SHUT); assert.ok(!existsSync(path.join(w.data, MOVED)));
    const f = path.join(w.home, 'update.sh'); link(c, f + '.new'); link(c, f); putScript(f, 'text'); assert.deepEqual(w.login(), SHUT); assert.equal(readFileSync(f, 'utf8'), 'text'); assert.equal(statSync(f).mode & 0o777, 0o700);
  }
});
test('never into the lock from one that has no guard itself, by an update or by going back; nor past an older one', MAC, () => {
  const guard = (app: string) => path.join(app, 'Contents', 'Resources', 'app', 'src', 'maclock.ts'), w = world(false, true); rmSync(guard(w.app));
  const r = w.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /could not be put to rest/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN);
  for (const bare of [false, true]) {
    const v = lockedWorld(); assert.equal(v.back().status, 0); assert.equal(v.who(), 'old'); rmSync(path.join(v.home, 'up'), { force: true }); if (bare) rmSync(guard(v.app));
    const e = path.join(v.br, 'saved', 'Samara.app', 'Contents', 'MacOS', 'electron'); put(e, ''); put(path.join(v.br, 'saved', 'Samara.app', 'Contents', 'Resources', 'app', 'package.json'), '');
    const b = v.back(); assert.equal(b.status === 0, !bare, b.stdout); assert.equal(v.who(), bare ? 'old' : 'new'); if (!bare) assert.equal(statSync(e).mode & 0o111, 0);
  }
});
test('a Samara that began to start before the change was done closes; one started after it, by the script or by him, opens', MAC, () => {
  const w = world(false, true), at = path.join(w.data, 'moved-at'); assert.equal(early(w.data, Date.now(), w.app), false, 'never changed'); const before = Date.now() - 5;
  w.tool('open', `[ -f '${w.home}/when' ] || /usr/bin/perl -MTime::HiRes=time -e 'printf "%d", time*1000' > '${w.home}/when'; touch '${w.home}/up'`);
  assert.equal(w.swap().status, 0); assert.equal(early(w.data, before, w.app), true); assert.ok(statSync(at).mtimeMs <= Number(readFileSync(path.join(w.home, 'when'), 'utf8')) + 1); assert.equal(early(w.data, Date.now() + 1, w.app), false);
  assert.equal(early(w.data, statSync(at).mtimeMs - 90_000_000, w.app), false, 'a clock that was put back far'); assert.equal(early(w.data, 0, w.app, () => { throw Object.assign(new Error('x'), { code: 'EIO' }); }), true);
});
test('the script dies right after the app changed places: one that was starting before that closes, the next one opens', MAC, () => {
  const w = world(false, true), c = path.join(w.app, 'Contents'), swap = 'exchange "$APP/Contents" "$STAGE/Samara.app/Contents" ||'; assert.ok(w.text.includes(swap));
  const r = w.run(w.text.replace(swap, () => `/usr/bin/perl -MTime::HiRes=time,sleep -e 'printf "%d", time*1000; sleep 0.05' > '${w.home}/then'; exchange "$APP/Contents" "$STAGE/Samara.app/Contents" && kill -9 $$ ||`), 'swap'); assert.equal(r.signal, 'SIGKILL'); assert.equal(w.who(), 'new');
  assert.ok(existsSync(path.join(w.data, 'moving'))); assert.equal(moving(w.data), false); assert.equal(early(w.data, Number(readFileSync(path.join(w.home, 'then'), 'utf8')), c), true); assert.equal(early(w.data, Date.now() + 1, c), false); assert.equal(early(w.data, Date.now() + 1, path.join(w.home, 'nowhere')), true, 'nobody can say');
});
test('by hand: a kept login that was changed since is not put back', MAC, () => {
  for (const f of ['Cookies', 'Partitions/samara/Cookies', 'sums']) { const w = lockedWorld(); put(path.join(w.br, OLD_LOGINS, f), 'locked'); assert.notEqual(w.back().status, 0, f); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); assert.equal(strays(w), ''); }
});
test('no lock while an older version that was opened from the updates still runs', MAC, async () => {
  const w = world(false, true), exe = path.join(w.br, 'staged-next', 'Samara.app', 'Contents', 'MacOS', 'Electron'); mkdirSync(path.dirname(exe), { recursive: true }); mkdirSync(path.join(w.br, 'staged-next', 'Samara.app', 'Contents', 'Resources', 'app'), { recursive: true });
  spawnSync('/bin/cp', ['/bin/cat', exe]); spawnSync('/usr/bin/codesign', ['--force', '-s', '-', exe]);
  const c = spawn(exe, [], { stdio: ['pipe', 'ignore', 'ignore'] }), done = new Promise((r) => c.on('exit', r)); await new Promise((r) => setTimeout(r, 400)); assert.equal(c.exitCode, null);
  try { const r = w.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /could not be put to rest/); assert.equal(w.who(), 'old'); assert.deepEqual(w.login(), OPEN); } finally { c.stdin.end(); await done; }
  rmSync(path.join(w.home, 'up'), { force: true }); assert.equal(w.swap().status, 0); assert.equal(w.who(), 'new');
});
test('by hand: a kept login that is the one of now, a second name in capitals, a folder where the note goes', MAC, () => {
  const a = lockedWorld(), k = path.join(a.br, OLD_LOGINS, 'Cookies'); rmSync(k); linkSync(path.join(a.data, 'Cookies'), k); assert.notEqual(a.back().status, 0); assert.equal(a.who(), 'new'); assert.deepEqual(a.login(), SHUT);
  for (const n of ['Cookies.WAS', 'Cookies.KEPT', 'Cookies-journal.Was']) { const b = lockedWorld(), f = path.join(b.data, n); put(f, 'ancient'); assert.notEqual(b.back().status, 0, n); assert.equal(b.who(), 'new'); assert.deepEqual(b.login(), SHUT, n); assert.equal(readFileSync(f, 'utf8'), 'ancient'); }
  const c = lockedWorld(), d = path.join(c.data, 'moving', 'Cookies'); put(d, 'only one'); assert.notEqual(c.back().status, 0); assert.equal(readFileSync(d, 'utf8'), 'only one'); assert.equal(c.who(), 'new');
});
test('a half-made copy that is a second name of a login never takes the login along', MAC, () => {
  const w = lockedWorld(), c = path.join(w.data, 'Cookies'); linkSync(c, c + '.kept'); w.tool('codesign', `[ -f '${w.home}/n' ] && exit 1; touch '${w.home}/n'`);   // the second look at the app says no: everything goes back
  assert.notEqual(w.back().status, 0); assert.deepEqual(w.login(), SHUT); assert.equal(w.who(), 'new');
});
test('cleaning never goes through a link, and never takes what it did not put there', MAC, () => {
  const w = lockedWorld(), old = new Date(Date.now() - 8 * 86_400_000), by = path.join(w.br, PUT_BY); utimesSync(path.join(w.data, 'Cookies'), old, old); utimesSync(path.join(w.data, 'Partitions'), old, old);
  symlinkSync(w.data, by); dropOldLogins(w.br); assert.deepEqual(w.login(), SHUT); unlinkSync(by);
  for (const n of ['2026-12-01-101010-1', 'mended-2026-12-01', 'mine']) { mkdirSync(path.join(by, n), { recursive: true }); utimesSync(path.join(by, n), old, old); }
  dropOldLogins(w.br); assert.deepEqual(readdirSync(by), ['mine']);
  const u = world(false, true); put(path.join(u.data, 'Cookies.was'), 'x'); symlinkSync(u.home, path.join(u.br, PUT_BY)); assert.notEqual(u.swap().status, 0); assert.equal(u.who(), 'old'); assert.deepEqual(u.login(), OPEN);
});
test('a login folder or file in another case, or a look for them that fails: no list', MAC, () => {
  for (const [a, b] of [['Partitions', 'partitions'], ['Cookies', 'cookies'], ['Partitions/samara/Cookies', 'Partitions/samara/COOKIES']] as const) for (const w of [world(false, true), lockedWorld()]) {
    const was = w.who(); renameSync(path.join(w.data, a), path.join(w.data, b)); assert.notEqual((was === 'old' ? w.swap() : w.back()).status, 0, b); assert.equal(w.who(), was, b); assert.equal(strays(w), '');
  }
  for (const w of [world(false, true), lockedWorld()]) { const was = w.who(), before = w.login(); w.tool('find', 'case "$*" in *"-type l"*) exit 1 ;; esac; exec /usr/bin/find "$@"'); assert.notEqual((was === 'old' ? w.swap() : w.back()).status, 0); assert.equal(w.who(), was); assert.deepEqual(w.login(), before); }
});
test('a second name that cannot be deleted never keeps Samara closed, nor a note that cannot be read', MAC, () => {
  const w = lockedWorld(), mark = path.join(w.data, MOVED), c = path.join(w.data, 'Cookies'); w.tool('ln', `/bin/ln "$@"; /usr/bin/chflags uchg "$1"`);
  try { assert.notEqual(w.back().status, 0); assert.ok(existsSync(c + '.was'), 'it could not go'); assert.ok(!existsSync(mark)); assert.equal(w.who(), 'new'); assert.deepEqual(w.login(), SHUT); put(mark, './Cookies\n'); mendIfCut(w.data, w.br); assert.ok(!existsSync(mark)); assert.deepEqual(w.login(), SHUT); }
  finally { spawnSync('/usr/bin/chflags', ['-R', 'nouchg', w.data]); }
  mendIfCut(w.data, w.br); assert.equal(strays(w), '');
  renameSync(c, c + '.was'); put(mark, ''); chmodSync(mark, 0o000); assert.equal(mendIfCut(w.data, w.br), 1); assert.deepEqual(w.login(), SHUT); assert.ok(!existsSync(mark));
});
test('mending that cannot be sure says so, instead of letting Samara open', MAC, () => {
  const w = lockedWorld(), p = path.join(w.data, 'Partitions'); put(path.join(p, 'samara', 'Cookies.was'), 'mine'); chmodSync(p, 0o000);
  const mark = path.join(w.data, MOVED); put(mark, './Partitions/samara/Cookies\n');
  try { assert.equal(mendIfCut(w.data, w.br), 0, 'nobody can get in there, Samara neither: it opens'); assert.ok(existsSync(mark), 'and looks again next time'); } finally { chmodSync(p, 0o755); }
  assert.equal(mendIfCut(w.data, w.br), 1); assert.ok(!existsSync(mark)); assert.equal(readFileSync(path.join(p, 'samara', 'Cookies'), 'utf8'), 'mine'); assert.equal(mendLogins(path.join(w.home, 'nowhere'), w.br), 0);
});
test('a copy of the logins with nothing in it never empties his; no profile to be read, no lock', MAC, () => {
  const w = lockedWorld(); rmSync(path.join(w.br, OLD_LOGINS), { recursive: true }); mkdirSync(path.join(w.br, OLD_LOGINS)); stays(w, /could not be put back/);
  const u = world(false, true); rmSync(u.data, { recursive: true }); assert.notEqual(u.swap().status, 0); assert.equal(u.who(), 'old'); assert.ok(!existsSync(path.join(u.br, OLD_LOGINS)));
});
test('what an earlier going back left behind is never put back over newer logins', MAC, () => {
  const w = world(false, true); put(path.join(w.data, 'Cookies.was'), 'ancient'); assert.equal(w.swap().status, 0); assert.ok(!existsSync(path.join(w.data, 'Cookies.was')));
});
test('a kept copy that could only be half deleted is never taken for a whole one', () => {
  const br = tmp(), k = path.join(br, OLD_LOGINS), old = new Date(Date.now() - 8 * 86_400_000); put(path.join(k, 'Partitions', 'x', 'Cookies'), 'o'); put(path.join(k, 'Cookies'), 'o');
  utimesSync(k, old, old); chmodSync(path.join(k, 'Partitions', 'x'), 0o500);
  dropOldLogins(br); assert.equal(keptLogins(br), false); try { chmodSync(path.join(br, readdirSync(br).find((n) => n.includes('.part-'))!, 'Partitions', 'x'), 0o700); } catch { /* gone */ }
});
test('Samara opened again while its logins are copied: nothing is moved', MAC, () => {
  const w = world(false, true); w.tool('shasum', `/usr/bin/shasum "$@"; touch '${w.home}/up'`); const r = w.swap(); assert.match(r.stdout, /opened again/); assert.equal(w.who(), 'old');
});
test('Go back never touches a Samara that did not close', MAC, () => { const w = lockedWorld(); put(path.join(w.home, 'up'), ''); stays(w, /did not close/); });
test('the new one never starts and the logins will not go back: nothing is moved, and they stay kept', MAC, () => {
  const w = world(false, true);
  w.tool('open', `[ -f '${w.home}/once' ] || echo locked > '${w.data}/Cookies'; touch '${w.home}/once'`); w.tool('cp', 'case "$*" in *.kept) exit 1 ;; esac; exec /bin/cp "$@"');
  const r = w.swap(); assert.match(r.stdout, /it stays as it was/); assert.equal(w.who(), 'new');
  assert.equal(readFileSync(path.join(w.br, OLD_LOGINS, 'Cookies'), 'utf8'), 'open main');
});
test('an unlocked one never replaces a locked one; a half-made copy of the logins never stays', MAC, () => {
  const w = world(true, false); w.lockThem(); const r = w.swap(); assert.notEqual(r.status, 0); assert.match(r.stdout, /not locked/); assert.equal(w.who(), 'old');
  const b = world(false, true); b.tool('cp', 'case "$*" in *samara/Cookies*) exit 1 ;; esac; exec /bin/cp "$@"');
  assert.notEqual(b.swap().status, 0); assert.ok(!readdirSync(b.br).some((n) => n.includes('.part')));
  mkdirSync(path.join(b.br, OLD_LOGINS + '.part-a1B2c3')); put(path.join(b.br, OLD_LOGINS + '.part', 'Cookies'), 'his'); dropOldLogins(b.br); assert.deepEqual(readdirSync(b.br).filter((n) => n.includes('.part')), [OLD_LOGINS + '.part'], 'only what Samara made');
});
test('logins about to be deleted are not a way back', () => {
  const br = tmp(), k = path.join(br, OLD_LOGINS); assert.equal(keptLogins(br), false); mkdirSync(k); assert.equal(keptLogins(br), true);
  const old = new Date(Date.now() - 8 * 86_400_000); utimesSync(k, old, old); assert.equal(keptLogins(br), false);
});
