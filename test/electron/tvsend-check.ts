// Sheet 99 v3, Send to TV in one click, against the real browser and a PRETEND TV (test/faketv.ts)): the rule
// (2026-10-27) is "keep fixing this feature but not testing on my current TV", so nothing here looks for or talks to it.
//  1 the TV icon sits in the bar on a Netflix page, dim, ready to Send to TV
//  2 the first click asks for the TV's code, hanging from the icon; the pretend TV is showing one
//  3 a wrong code is caught and said, and nothing is sent
//  4 the right code links Samara; the TV wakes, goes Home, and opens the Netflix title link with source=30
//  5 playing: the icon is lit and the tab wears a TV; a tap shows what is playing, hung from the icon; Stop asks, and
//    TV home takes it Home (sheet 125)
//  6 linked, the next click goes straight through, no code; a second quick click sends nothing more (sheet 125)
//  7 a TV that does not wake: the notice says so, with Try again and Close
//  8 Settings > TV: the TV and its two switches, saved; Unlink means the next send asks for the code again
//  9 no right-click menu on the TV icon (sheet 125)
// Sheet 125: every ask is the TV's carved-wood notice hung from the TV icon (from: 'tv'), read from the notice queue.
// Run: TEST_CERT_DIR=<dir with test-key.pem, test-cert.pem> npx electron test/electron/tvsend-check.ts
import { app, BrowserWindow, screen } from 'electron';
import https from 'node:https';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeTv } from '../faketv.ts';
process.on('uncaughtException', (e) => console.log('HARNESS NOTE ' + String((e as Error)?.message ?? e).split('\n')[0]));
process.on('unhandledRejection', (e) => { console.log('HARNESS REJECTION ' + String((e as Error)?.stack ?? e).split('\n').slice(0, 3).join(' | ')); app.exit(2); });
setTimeout(() => { console.log('HARNESS TIMEOUT'); app.exit(3); }, 180_000).unref();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP www.netflix.com 127.0.0.1');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const HERE = path.dirname(fileURLToPath(import.meta.url));
app.setPath('userData', mkdtempSync(path.join(os.tmpdir(), 'tvs-ud-')));
app.on('window-all-closed', () => {});
const realShowInactive = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.show = function (this: BrowserWindow) { this.setOpacity(0); realShowInactive.call(this); };
BrowserWindow.prototype.focus = function () {};
// the TV tab window (sheet 125) never shows or goes full screen on the real screen during the test
BrowserWindow.prototype.showInactive = function (this: BrowserWindow) { this.setOpacity(0); realShowInactive.call(this); };
BrowserWindow.prototype.setSimpleFullScreen = function () {};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (fn: () => boolean | Promise<boolean>, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(100); } return fn(); };
let bad = 0;
const check = (w: string, ok: boolean, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${w}${d ? ' (' + d + ')' : ''}`); if (!ok) bad++; };

app.whenReady().then(async () => {
  (screen as any).getCursorScreenPoint = () => ({ x: -20000, y: 500 });
  const tv = await new FakeTv().start();
  const CERT = process.env.TEST_CERT_DIR!;
  const srv = https.createServer({ key: readFileSync(path.join(CERT, 'test-key.pem')), cert: readFileSync(path.join(CERT, 'test-cert.pem')) },
    (_q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<!doctype html><title>Stranger Things | Netflix</title><body style="background:#141414;color:#fff">Stranger Things</body>'); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  const { servePages } = await import('../../src/pageserver.ts');
  const { SamaraBrowser } = await import('../../src/browser.ts');
  const { wireBrowser } = await import('../../src/browseripc.ts');
  const pages = await servePages(path.join(HERE, '..', '..', 'pages'));
  const P = (f: string) => path.join(HERE, '..', '..', 'src', f);
  const state = mkdtempSync(path.join(os.tmpdir(), 'tvs-st-'));
  const b: any = new SamaraBrowser({ origin: pages.origin, preloadPath: P('samarapreload.cjs'), tabPreloadPath: P('tabpreload.cjs'), settingsPreloadPath: P('settingspreload.cjs'), thingsPreloadPath: P('thingspreload.cjs'), stateDir: state,
    tvAt: { host: '127.0.0.1', port: tv.remotePort, pairPort: tv.pairPort, name: 'Pretend TV' },
    tvScreen: () => ({ ...screen.getPrimaryDisplay(), id: 424242, internal: false, label: 'Pretend TV', bounds: { x: -6000, y: 0, width: 1920, height: 1080 }, workArea: { x: -6000, y: 0, width: 1920, height: 1080 } }) });
  wireBrowser(() => b);
  b.ses.setCertificateVerifyProc((_r: unknown, cb: (n: number) => void) => cb(0));
  b.open(`https://www.netflix.com:${port}/title/80057281`);
  await until(() => !!b.win);
  b.ses.setCertificateVerifyProc((_r: unknown, cb: (n: number) => void) => cb(0));
  b.win.setContentSize(1440, 860);
  const fw = b.win.webContents;
  const js = (s: string) => fw.executeJavaScript(s, true);
  await until(async () => (await js(`document.readyState === 'complete' && !!document.getElementById('tvkey')`)) === true, 15000);
  await wait(3500); b.sendTabs(); await wait(500);
  const icon = () => js(`(() => { const k = document.getElementById('tvkey'); return { shown: !k.hidden, idle: k.classList.contains('idle'), title: k.title, canvas: !!k.querySelector('canvas') }; })()`);
  const ask = async () => { const n = b.notices.current; return n ? { shown: true, from: n.from, q: n.title, m: n.err ?? n.rows?.map((r: any) => r.v).join(' ') ?? '', code: n.code === true, bad: n.kind === 'bad', yes: n.keys?.[0]?.label ?? '', no: n.keys?.[1]?.label ?? '' } : { shown: false, from: '', q: '', m: '', code: false, bad: false, yes: '', no: '' }; };
  const type = async (code: string) => { const n = b.notices.current; if (n) b.noticeAct(n.id, 'code', code); await wait(50); };

  // 1
  const i1 = await icon();
  check('1 the TV icon is in the bar on a Netflix page, dim, saying Send to TV', i1.shown && i1.idle && i1.title === 'Send to TV', JSON.stringify(i1));
  // 2
  await js(`document.getElementById('tvkey').click(); 1`);
  await until(async () => (await ask()).code === true, 12000);
  const a2 = await ask();
  if (process.env.SHOT) writeFileSync(process.env.SHOT + '-link.png', (await fw.capturePage()).toPNG());
  check('2 the first click asks for the code, the pretend TV showing one', a2.shown && a2.code && a2.from === 'tv' && /Link Samara/.test(a2.q) && /^[0-9A-F]{6}$/.test(tv.shownCode ?? ''), JSON.stringify(a2) + ' code ' + tv.shownCode);
  // 3
  const wrong = (tv.shownCode!.slice(0, 2) === '00' ? '01' : '00') + tv.shownCode!.slice(2);
  await type(wrong);
  await until(async () => /does not match/.test((await ask()).m), 6000);
  check('3 a wrong code is said, nothing sent', /does not match/.test((await ask()).m) && tv.links.length === 0, (await ask()).m);
  // 4
  await type(tv.shownCode!);
  if (process.env.SHOT) { await wait(1600); writeFileSync(process.env.SHOT + '-going.png', (await fw.capturePage()).toPNG()); }
  await until(() => tv.links.length > 0, 12000);
  check('4 the right code links; the TV wakes, goes Home, opens Netflix with source=30',
    JSON.stringify(tv.links) === JSON.stringify(['https://www.netflix.com/title/80057281?source=30']) && tv.keys[0] === 224 && tv.keys[1] === 3, `${JSON.stringify(tv.links)} ${JSON.stringify(tv.keys)}`);
  // 5
  await until(() => b.tv?.kind === 'app', 6000); await wait(400);
  const i5 = await icon();
  const mark = await js(`(() => { const m = document.querySelector('.tvmark'); return m ? m.title : ''; })()`);
  check('5 playing: the icon is lit, not dim, no notice, and the tab wears a TV', b.tv?.kind === 'app' && i5.shown && !i5.idle && !(await ask()).shown && mark === 'On Pretend TV', JSON.stringify(i5) + ' mark ' + mark);
  await js(`document.getElementById('tvkey').click(); 1`);
  await until(async () => (await ask()).shown, 4000);
  const a5 = await ask();
  check('5 a tap shows what is playing, hung from the TV icon', a5.from === 'tv' && /Playing on Pretend TV/.test(a5.q) && a5.yes === 'Bring it back' && a5.no === 'Stop', JSON.stringify(a5));
  // sheet 125 slice 2: the panel's controls (the TV's own app: no time, one play-and-pause key) steer the TV, and stay open
  const ctl = b.notices.current?.tvctl;
  check('5 the panel carries the controls: no time for the TV\'s own app, one play-and-pause key', ctl && ctl.time === false && ctl.playing === null, JSON.stringify(ctl));
  const kc = tv.keys.length, nid = b.notices.current.id;
  b.noticeAct(nid, 'tv:volup'); await until(() => tv.keys.length > kc, 6000);
  b.noticeAct(nid, 'tv:toggle'); await until(() => tv.keys.length > kc + 1, 6000);
  b.noticeAct(nid, 'tv:back10'); await until(() => tv.keys.length > kc + 2, 6000);
  check('5 Louder, play/pause and back 10 reach the TV as its keys; the panel stays open', JSON.stringify(tv.keys.slice(kc)) === JSON.stringify([24, 85, 89]) && b.notices.current?.id === nid, JSON.stringify(tv.keys.slice(kc)));
  b.tvControl('fwd10'); await until(() => tv.keys.length > kc + 3, 6000);
  check('5 F9 (the Now Playing key) goes ahead on the TV', tv.keys[tv.keys.length - 1] === 90, JSON.stringify(tv.keys.slice(kc)));
  // sheet 125 slice 3: the Remote key opens the remote window; its arrows and OK reach the TV at once on its open link
  check('5 linked: the panel offers the Remote', b.notices.current?.tvctl?.remote === true);
  b.noticeAct(b.notices.current.id, 'tv:remote');
  await until(() => b.tvRemote?.visible === true, 6000); await wait(1200);
  const rw = b.tvRemote.w;
  const errs: string[] = []; rw.webContents.on('console-message', (_e: unknown, l: number, m: string) => { if (l >= 2) errs.push(m); });
  const keysOnRemote = await rw.webContents.executeJavaScript(`document.querySelectorAll('.key').length`);
  if (process.env.SHOT) writeFileSync(process.env.SHOT + '-remote.png', (await rw.webContents.capturePage()).toPNG());
  check('5 the remote window draws its keys (pad, OK, Back, Home, play, skip, volume)', keysOnRemote >= 12, String(keysOnRemote));
  const kr = tv.keys.length;
  b.tvRemoteAct('up'); b.tvRemoteAct('ok'); b.tvRemoteAct('back');
  await until(() => tv.keys.length >= kr + 3, 6000);
  check('5 the remote\'s Up, OK and Back reach the TV in order', JSON.stringify(tv.keys.slice(kr)) === JSON.stringify([19, 23, 4]), JSON.stringify(tv.keys.slice(kr)));
  const t0 = Date.now(); b.tvRemoteAct('right'); await until(() => tv.keys[tv.keys.length - 1] === 22, 3000);
  check('5 on the open link the next key arrives at once', Date.now() - t0 < 400, (Date.now() - t0) + ' ms');
  await rw.webContents.executeJavaScript(`window.tvRemote.act('fold'); 1`); await wait(800);
  const folded = rw.getBounds();
  if (process.env.SHOT) writeFileSync(process.env.SHOT + '-remote-strip.png', (await rw.webContents.capturePage()).toPNG());
  check('5 fold makes it the strip', folded.width === 300 && folded.height === 52, JSON.stringify(folded));
  await rw.webContents.executeJavaScript(`window.tvRemote.act('fold'); 1`); await wait(400);
  check('5 no page errors in the remote', errs.length === 0, errs.join(' | '));
  await rw.webContents.executeJavaScript(`window.tvRemote.act('close'); 1`); await wait(400);
  const k5 = tv.keys.length;
  await b.tvAct('stop'); await wait(300);
  const s5 = await ask();
  check('5 Stop asks: TV home or Turn TV off', /Done watching/.test(s5.q) && s5.yes === 'TV home' && s5.no === 'Turn TV off' && tv.keys.length === k5, JSON.stringify(s5));
  await b.tvAct('stop:home'); await until(() => tv.keys.length > k5, 6000);
  check('5 TV home takes the TV back Home', tv.keys[tv.keys.length - 1] === 3 && b.tv === null && !(await ask()).shown, JSON.stringify(tv.keys));
  // 6
  const l6 = tv.links.length; tv.shownCode = null;
  await js(`document.getElementById('tvkey').click(); document.getElementById('tvkey').click(); 1`);
  await until(() => tv.links.length > l6, 12000); await wait(1500);
  await until(() => b.tv?.kind === 'app', 6000);
  const a6 = await ask();
  check('6 linked, the next click goes straight through, no code; the second quick click sent nothing more', tv.links.length === l6 + 1 && tv.shownCode === null && !(a6.shown && a6.code), `${tv.links.length} code ${tv.shownCode} ask ${JSON.stringify(a6)}`);
  await b.tvAct('stop:home'); await until(() => b.tv === null, 4000); await wait(600);
  // 7
  tv.asleep = true;
  await js(`document.getElementById('tvkey').click(); 1`);
  await until(async () => (await ask()).bad === true, 15000);
  const a7 = await ask();
  if (process.env.SHOT) writeFileSync(process.env.SHOT + '-asleep.png', (await fw.capturePage()).toPNG());
  check('7 a TV that does not wake: said so from the TV icon, with Try again and Close', a7.shown && a7.bad && a7.from === 'tv' && /wake up/.test(a7.q) && a7.yes === 'Try again' && a7.no === 'Close', JSON.stringify(a7));
  tv.asleep = false; await wait(300);
  await b.tvAct('close');
  check('7 a TV that is only asleep stays linked', JSON.parse(readFileSync(path.join(state, 'tv-remote.json'), 'utf8')).linked === true);
  // 8
  const d8 = await b.settingsData();
  check('8 Settings > TV shows the linked TV and both switches on', d8.tv?.linked === true && d8.tv?.name === 'Pretend TV' && d8.tvAnswer === true && d8.tvPause === true, JSON.stringify({ tv: d8.tv, a: d8.tvAnswer, p: d8.tvPause }));
  b.setSetting('tvPause', false);
  const saved = JSON.parse(readFileSync(path.join(state, 'tv-remote.json'), 'utf8'));
  check('8 a switch is saved in this Mac\'s own TV file', saved.pause === false && saved.linked === true, JSON.stringify(saved));
  b.settingsAct('tvunlink');
  await js(`document.getElementById('tvkey').click(); 1`);
  await until(async () => (await ask()).code === true, 12000);
  check('8 unlinked, the next Send to TV asks for the code again', (await ask()).code === true && /^[0-9A-F]{6}$/.test(tv.shownCode ?? ''));
  await b.tvAct('nolink'); await wait(400);
  // 10 (sheet 125 slice 4): only the tab goes to the TV's screen, zoomed, inside its outer 5%; it comes back as it was
  const tab = b.cur();
  await b.tvAct('send:window');
  await until(() => b.tv?.kind === 'window', 6000); await wait(800);
  const tw = b.tv?.tabWin?.w, v = tab.view;
  const inTv = Boolean(tw && v && tw.contentView.children.includes(v)), vb = v?.getBounds(), zoom = v?.webContents.getZoomFactor();
  check('10 the tab is in its own window on the TV screen, zoomed 175%, clear of the outer 5%', inTv && tab.lent && tab.lentTv && Math.abs(zoom - 1.75) < 0.01 && vb.x === 96 && vb.y === 54 && vb.width === 1728 && vb.height === 972, JSON.stringify({ inTv, zoom, vb }));
  check('10 Samara stays here, its window not moved', b.win && !b.win.contentView.children.includes(v));
  const plate = await js(`(() => ({ shown: !document.getElementById('lentplate').hidden, says: document.getElementById('lentlive').textContent, pause: !document.getElementById('poppause').hidden }))()`);
  check('10 the tab here says it is on the TV, with no pause key', plate.shown && /ON PRETEND TV/.test(plate.says) && !plate.pause, JSON.stringify(plate));
  const cur = await v.webContents.executeJavaScript(`getComputedStyle(document.body).cursor`);
  check('10 the bigger pointer is drawn in the TV window only', /^url\(/.test(cur), cur.slice(0, 40));
  await b.tvAct('back'); await wait(800);
  const back = b.win.contentView.children.includes(v), z2 = v.webContents.getZoomFactor(), cur2 = await v.webContents.executeJavaScript(`getComputedStyle(document.body).cursor`);
  check('10 Bring it back: the tab is home, its zoom and pointer as before, the TV window gone', back && !tab.lent && !tab.lentTv && Math.abs(z2 - 1) < 0.01 && !/^url\(/.test(cur2) && (!tw || tw.isDestroyed()), JSON.stringify({ back, z2, cur2, lent: tab.lent }));
  // 9
  await js(`document.getElementById('tabmenu')?.remove(); document.getElementById('tvkey').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 900, clientY: 40 })); 1`);
  await wait(300);
  const menu = await js(`[...document.querySelectorAll('#tabmenu button')].map((x) => x.textContent)`);
  check('9 no right-click menu on the TV icon', menu.length === 0, JSON.stringify(menu));
  tv.stop(); srv.close(); pages.close?.();
  console.log(bad ? `${bad} FAILED` : 'ALL PASS');
  setTimeout(() => app.exit(bad ? 1 : 0), 300);
});
