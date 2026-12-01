// Google TV's remote service against the pretend TV (test/faketv.ts), never his real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KEY, RemoteLink, ensureCert, remote, startPairing, opensslBin } from '../src/tvremote.ts';
import { FakeTv } from './faketv.ts';

const fresh = () => ensureCert(mkdtempSync(path.join(os.tmpdir(), 'tvr-')));

test('linking: the code on the TV links Samara, and a wrong one is caught before it is sent', async () => {
  const tv = await new FakeTv().start();
  try {
    const me = fresh(), t = { host: '127.0.0.1', pairPort: tv.pairPort, port: tv.remotePort, ...me };
    const p = await startPairing(t);
    assert.match(tv.shownCode ?? '', /^[0-9A-F]{6}$/);
    const wrong = (tv.shownCode!.slice(0, 2) === '00' ? '01' : '00') + tv.shownCode!.slice(2);
    await assert.rejects(p.finish(wrong), /does not look right/);
    await p.finish(tv.shownCode!.toLowerCase());
    assert.equal(tv.isLinked(me.cert), true);
  } finally { tv.stop(); }
});

test('an unlinked Samara is turned away at the door', async () => {
  const tv = await new FakeTv().start();
  try {
    const t = { host: '127.0.0.1', pairPort: tv.pairPort, port: tv.remotePort, ...fresh() };
    await assert.rejects(remote(t, [{ link: 'https://www.youtube.com/watch?v=x' }]), /turned Samara away|did not answer/);
    assert.deepEqual(tv.links, []);
  } finally { tv.stop(); }
});

test('linked, it opens a link and presses keys, in order and on time', async () => {
  const tv = await new FakeTv().start();
  try {
    const t = { host: '127.0.0.1', pairPort: tv.pairPort, port: tv.remotePort, ...fresh() };
    const p = await startPairing(t); await p.finish(tv.shownCode!);
    const t0 = Date.now();
    await remote(t, [{ key: KEY.WAKEUP }, { key: KEY.HOME, at: 200 }, { link: 'https://www.netflix.com/title/80057281?source=30', at: 400 }, { key: KEY.PAUSE, at: 700 }]);
    assert.deepEqual(tv.keys, [KEY.WAKEUP, KEY.HOME, KEY.PAUSE]);
    assert.deepEqual(tv.links, ['https://www.netflix.com/title/80057281?source=30']);
    assert.ok(Date.now() - t0 >= 700);
  } finally { tv.stop(); }
});

test('a TV that is asleep is reported, never waited on forever', async () => {
  const tv = await new FakeTv().start();
  try {
    const t = { host: '127.0.0.1', pairPort: tv.pairPort, port: tv.remotePort, ...fresh() };
    const p = await startPairing(t); await p.finish(tv.shownCode!);
    tv.asleep = true;
    await assert.rejects(remote(t, [{ link: 'https://www.youtube.com/watch?v=x' }], 1500));
  } finally { tv.stop(); }
});

test('openssl: the Mac\'s own; on the PC, the one Git for Windows ships, else the PATH', () => {
  if (process.platform === 'win32') {
    const git = path.join('C:\\Program Files', 'Git', 'mingw64', 'bin', 'openssl.exe');
    assert.equal(opensslBin({ ProgramFiles: 'C:\\Program Files' }, (f) => f === git), git);
    assert.equal(opensslBin({}, () => false), 'openssl');
  } else {
    assert.equal(opensslBin({}, (f) => f === '/usr/bin/openssl'), '/usr/bin/openssl');
    assert.equal(opensslBin({}, () => false), 'openssl');
  }
});

// Sheet 125: the remote window's link stays open: keys pressed before it is ready go in order, the next ones at once.
test('the remote link: early keys wait and go in order, later keys go at once on the same link', async () => {
  const tv = await new FakeTv().start();
  try {
    const t = { host: '127.0.0.1', pairPort: tv.pairPort, port: tv.remotePort, ...fresh() };
    const p = await startPairing(t); await p.finish(tv.shownCode!);
    const l = new RemoteLink(t);
    l.key(KEY.UP); l.key(KEY.OK);
    const end = Date.now() + 4000; while (tv.keys.length < 2 && Date.now() < end) await new Promise((r) => setTimeout(r, 30));
    const t0 = Date.now();
    l.key(KEY.BACK);
    while (tv.keys.length < 3 && Date.now() < t0 + 2000) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(tv.keys, [KEY.UP, KEY.OK, KEY.BACK]);
    assert.ok(Date.now() - t0 < 300, 'a key on an open link goes at once');
    l.close();
  } finally { tv.stop(); }
});
test('the remote link: an unlinked Samara is told it was turned away', async () => {
  const tv = await new FakeTv().start();
  try {
    const l = new RemoteLink({ host: '127.0.0.1', port: tv.remotePort, ...fresh() });
    const why = await new Promise<string>((r) => { l.onFail = r; l.key(KEY.OK); setTimeout(() => r('no word'), 4000); });
    assert.match(why, /turned Samara away|reset|socket|ECONN|alert|certificate/i);
    l.close();
  } finally { tv.stop(); }
});
