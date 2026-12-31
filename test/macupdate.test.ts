import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { macUpdateScript } from '../src/macupdate.ts';

const ok = { bundle: "/Users/x/Library/Application Support/Samara/browser/github/samara-1.0.0.tgz", version: '1.0.0', commit: 'a'.repeat(40) };

test('only a release makes a script', () => {
  assert.throws(() => macUpdateScript({ ...ok, version: '1.0' }));
  assert.throws(() => macUpdateScript({ ...ok, version: '1.0.0; rm -rf ~' }));
  assert.throws(() => macUpdateScript({ ...ok, commit: 'abc' }));
  assert.throws(() => macUpdateScript({ ...ok, bundle: '/tmp/x.sh' }));
});

test('the script is valid bash, and a path with spaces or a quote stays one word', () => {
  const s = macUpdateScript({ ...ok, bundle: "/tmp/it's here/samara-1.0.0.tgz" });
  const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'mu-')), 'u.sh');
  writeFileSync(f, s);
  execFileSync('bash', ['-n', f]);
  assert.match(s, /BUNDLE='\/tmp\/it'\\''s here\/samara-1\.0\.0\.tgz'/);
  assert.match(s, /"status":"trial"/);
});

test('a phase it does not know does nothing', () => {
  const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'mu-')), 'u.sh');
  writeFileSync(f, macUpdateScript(ok));
  let code = 0; try { execFileSync('bash', [f, 'post'], { stdio: 'ignore' }); } catch (e) { code = (e as { status: number }).status; }
  assert.equal(code, 2);
});

// Oct 29 on his Mac: `open -a` said -600 while the old Samara was still closing, and Samara never came back.
test('when macOS will not open Samara, its own program is started instead, and the script goes on', () => {
  const s = macUpdateScript(ok);
  const fn = s.slice(s.indexOf('running() {'), s.indexOf('# Deletes an old copy'));
  const d = mkdtempSync(path.join(os.tmpdir(), 'mu-'));
  const app = path.join(d, 'Samara.app'), mark = path.join(d, 'started');
  execFileSync('mkdir', ['-p', path.join(app, 'Contents/MacOS')]);
  writeFileSync(path.join(app, 'Contents/MacOS/Electron'), `#!/bin/bash\ntouch '${mark}'\n`, { mode: 0o755 });
  const out = execFileSync('bash', ['-c', `open() { return 1; }; sleep() { :; }; APP='${app}'\n${fn}\nrunning() { [ -f '${mark}' ]; }\nlaunch; echo after`]).toString();
  assert.match(out, /after/);
  for (let i = 0; i < 50 && !existsSync(mark); i++) execFileSync('bash', ['-c', 'command sleep 0.1']);
  assert.ok(existsSync(mark), 'the program itself was started');
});

test('the old Samara is closed for sure before its insides move, and every reopen goes through launch', () => {
  const s = macUpdateScript(ok);
  assert.ok(s.indexOf('pkill -KILL') < s.indexOf('exchange "$APP/Contents"'));
  assert.equal(s.match(/^\s*open -a "\$APP"\s*$/gm), null);
  assert.doesNotMatch(s, /trap 'open -a/);
});

// Oct 30 on his Mac: the new Samara took ~50 s to appear under load, the check at 40 s saw nothing and put it back.
test('a slow start is kept; only a start that dies, or none at all in four minutes, goes back', () => {
  const s = macUpdateScript(ok);
  const watch = s.slice(s.indexOf('seen=0'), s.lastIndexOf('exit 0'));
  const run = (alive: string) => {
    const d = mkdtempSync(path.join(os.tmpdir(), 'mu-'));
    execFileSync('mkdir', ['-p', path.join(d, 'RB/Samara.app/Contents'), path.join(d, 'APP/Contents'), path.join(d, 'BR')]);
    writeFileSync(path.join(d, 'BR/installed.json'), '{"status":"trial"}');
    // alive: one letter per check, y = running, n = not; the check after the last letter repeats it.
    const out = execFileSync('bash', ['-c', `n=0; sleep() { n=$((n+1)); }; running() { c='${alive}'; i=$(( n <= \${#c} ? n : \${#c} )); [ "\${c:i-1:1}" = y ]; }
      launch() { echo launched; }; go_back() { :; }; BR='${d}/BR'; RB='${d}/RB'; APP='${d}/APP'; VERSION=1.0.0
      ${watch}
      echo kept`]).toString();
    return out.includes('putting the old one back') ? 'back' : 'kept';
  };
  assert.equal(run('nny'), 'kept', 'appeared at the third look (~60 s): kept');
  assert.equal(run('nnyyn'), 'back', 'started, then died before it was good: back');
  assert.equal(run('n'), 'back', 'never started in four minutes: back');
});

// Oct 30 on his Mac: macOS refused to delete an old staged copy, prepare stopped half way, and a near-empty copy was left
// marked as the new version. The old copy is moved aside (to the Trash) and the mark goes first.
test('an old staged copy is deleted (or set aside when macOS refuses), never half-deleted and left marked ready', () => {
  const s = macUpdateScript(ok);
  const prep = s.slice(s.indexOf('if [ "$PHASE" = "prepare" ]'), s.indexOf('# swap'));
  assert.ok(prep.indexOf('rm -f "$STAGE/version"') < prep.indexOf('retire "$STAGE" staged'), 'the ready mark goes before anything else');
  assert.match(prep, /retire "\$STAGE" staged/);
  // the swap and the way back only delete through retire (which sets a refused copy aside), never with a bare rm
  const swap = s.slice(s.indexOf('# swap'));
  assert.doesNotMatch(swap, /rm -rf "\$(RB|APP|STAGE)/);
  assert.match(prep, /could not be moved out of the way/);
  assert.doesNotMatch(prep, /^\s*rm -rf "\$STAGE"; mkdir/m);
});

test('a good install that is not running is opened again, never left closed', () => {
  const s = macUpdateScript(ok);
  const watch = s.slice(s.indexOf('seen=0'), s.lastIndexOf('exit 0'));
  const d = mkdtempSync(path.join(os.tmpdir(), 'mu-'));
  execFileSync('mkdir', ['-p', path.join(d, 'BR'), path.join(d, 'RB/Samara.app/Contents'), path.join(d, 'APP/Contents')]);
  writeFileSync(path.join(d, 'BR/installed.json'), '{"status":"good"}');
  const out = execFileSync('bash', ['-c', `${/^good_now\(\).*$/m.exec(macUpdateScript(ok))![0]}; clear_old() { :; }; sleep() { :; }; running() { return 1; }; launch() { echo launched; }; BR='${d}/BR'; RB='${d}/RB'; APP='${d}/APP'; VERSION=1.0.0
    ${watch}
    echo end`]).toString();
  assert.match(out, /launched/);
  assert.doesNotMatch(out, /putting the old one back/);
});

// 2026-11-20: old copies of Samara are deleted, never sent to the Trash (41 of ~343 MB had piled up there).
test('no step of the script moves anything to the Trash', () => {
  for (const s of [macUpdateScript(ok), macUpdateScript({ ...ok, stage: 'staged-next' }), macUpdateScript({ ...ok, engine: { app: '/e/Electron.app', version: '44.9.3' } })]) {
    assert.doesNotMatch(s, /\.Trash/);
    assert.doesNotMatch(s, /\baside\b/);
  }
});

/** Runs the script's retire/clear_old for real in bash, with a pretend home; `refuse` makes rm fail (macOS App Management). */
const retireRun = (what: string, refuse = false) => {
  const s = macUpdateScript(ok);
  const fn = s.slice(s.indexOf('OLD="$BR/old"'), s.indexOf('[ "$PHASE" = "swap" ]'));
  const home = mkdtempSync(path.join(os.tmpdir(), 'mu-home-')), br = path.join(home, 'br');
  const copy = path.join(br, 'staged', 'Samara.app', 'Contents');
  mkdirSync(copy, { recursive: true }); writeFileSync(path.join(copy, 'Info.plist'), 'x'); writeFileSync(path.join(br, 'installed.json'), '{"status":"good"}');
  const out = execFileSync('bash', ['-c', `set -e; HOME='${home}'; BR='${br}'; PHASE=prepare\n${refuse ? 'rm() { return 1; }\n' : ''}${fn}\n${what}\necho done`]).toString();
  return { home, br, out };
};

test('an old staged copy is deleted for good, and the Trash is never touched', () => {
  const { home, br, out } = retireRun('retire "$BR/staged" staged; clear_old');
  assert.match(out, /done/);
  assert.ok(!existsSync(path.join(br, 'staged')), 'the old copy is gone');
  assert.ok(!existsSync(path.join(br, 'old')));
  assert.ok(!existsSync(path.join(home, '.Trash')), 'nothing went to the Trash');
});

test('when macOS refuses the delete, the copy waits in browser/old (never the Trash) and the script goes on', () => {
  const { home, br, out } = retireRun('retire "$BR/staged" staged', true);
  assert.match(out, /waits in .*\/old/);
  assert.match(out, /done/, 'set -e did not stop the script');
  assert.ok(!existsSync(path.join(br, 'staged')), 'out of the way, so the new copy can be made');
  assert.equal(readdirSync(path.join(br, 'old')).length, 1);
  assert.ok(!existsSync(path.join(home, '.Trash')));
});

test('the next update deletes what waited in browser/old', () => {
  const { br } = retireRun('retire "$BR/staged" staged', true);
  execFileSync('bash', ['-c', `BR='${br}'; PHASE=prepare\n${(() => { const s = macUpdateScript(ok); return s.slice(s.indexOf('OLD="$BR/old"'), s.indexOf('[ "$PHASE" = "swap" ]')); })()}\nclear_old`]);
  assert.ok(!existsSync(path.join(br, 'old')));
});

// Phase 1 (2026-11-24): signing fails closed. A copy that cannot be signed or verified is never swapped in.
test('a failed sign or verify stops the update before the copy is marked ready', () => {
  const s = macUpdateScript(ok);
  assert.doesNotMatch(s, /codesign[^\n]*\|\| true/, 'no signing step may swallow its failure');
  const signAt = s.indexOf('sign_app "$NEWAPP" ||'), verifyAt = s.indexOf('codesign --verify --deep "$NEWAPP" >/dev/null 2>&1 ||'), readyAt = s.indexOf('> "$STAGE/version"');
  assert.ok(signAt > 0 && verifyAt > signAt && readyAt > verifyAt, 'sign, then verify, then (only then) marked ready');
  // Run the two steps with a codesign that always refuses: the script ends with an error and never reaches "Ready".
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mu-sign-'));
  mkdirSync(path.join(dir, 'bin'));
  writeFileSync(path.join(dir, 'bin', 'codesign'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const fn = s.slice(s.indexOf('sign_app() {'), s.indexOf('\n', s.indexOf('sign_app() {')));
  const steps = s.slice(signAt, s.indexOf('\n', verifyAt));
  let code = 0, out = '';
  try { out = execFileSync('bash', ['-c', `set -e\nNEWAPP='${dir}/Samara.app'\n${fn}\n${steps}\necho Ready`], { env: { ...process.env, PATH: `${path.join(dir, 'bin')}:${process.env.PATH}` }, encoding: 'utf8' }); }
  catch (e) { code = (e as { status: number }).status; out = String((e as { stdout?: string }).stdout ?? ''); }
  assert.equal(code, 1);
  assert.match(out, /could not be signed; this Samara stays/);
  assert.doesNotMatch(out, /Ready/);
});
