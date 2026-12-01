// Notes pinned to the desktop, remembered (2026-11-30), live on his Mac or PC: three notes out on the screen in a folder
// of their own (never his notes), one dragged and one resized by real mouse events on their strips, then Samara is
// stopped and started again on the same folder: each note must come back where and how big it was left, on its own
// screen, on the desktop layer. A click into one brings it up; leaving it settles it back.
//
// Run twice on the same folder: npx electron test/electron/notes-desk-live.ts <folder> first   (then)   ... <folder> again [hold]
import { app, BrowserWindow, screen } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { servePages } from '../../src/pageserver.ts';
import { SamaraBrowser } from '../../src/browser.ts';
import { wireBrowser } from '../../src/browseripc.ts';
import { startNotes } from '../../src/noteswire.ts';
import { scrKey } from '../../src/noteplace.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', '..', 'src');
const ARGS = process.argv.slice(process.argv.findIndex((a) => a.endsWith('notes-desk-live.ts')) + 1);
const DIR = path.resolve(ARGS[0] ?? 'notes-desk-live');
const PHASE = ARGS[1];
mkdirSync(path.join(DIR, 'state'), { recursive: true });
app.setName('Samara notes desk check');
app.setPath('userData', path.join(DIR, 'profile'));
app.on('window-all-closed', () => { /* the check decides */ });
setTimeout(() => { console.log('TIMEOUT'); app.exit(3); }, 150_000).unref();
let bad = 0;
const check = (what: string, ok: boolean, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${d ? '  -- ' + d : ''}`); if (!ok) bad++; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const noteWins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && /\/note\.html/.test(w.webContents.getURL()) && w.isVisible());
/** Up to 40 s for the three windows (a busy Mac takes its time to load pages). */
async function three(): Promise<BrowserWindow[]> { for (let i = 0; i < 80 && noteWins().length < 3; i++) await wait(500); await wait(800); return noteWins(); }

app.whenReady().then(async () => {
  const pages = await servePages(path.join(HERE, '..', '..', 'pages'));
  const P = (f: string) => path.join(SRC, f);
  const b: any = new SamaraBrowser({ origin: pages.origin, preloadPath: P('samarapreload.cjs'), tabPreloadPath: P('tabpreload.cjs'), settingsPreloadPath: P('settingspreload.cjs'),
    thingsPreloadPath: P('thingspreload.cjs'), stateDir: path.join(DIR, 'state') });
  wireBrowser(() => b);
  const hub = startNotes({ browser: b, here: SRC, stateDir: path.join(DIR, 'state'), origin: pages.origin, dev: process.platform === 'darwin' ? 'mac' : 'pc', log: (s) => console.log('log: ' + s), companionFile: path.join(DIR, 'none.json') });
  const ds = screen.getAllDisplays(), main = screen.getPrimaryDisplay();
  console.log('screens: ' + ds.map((d) => `${d.id}${d.id === main.id ? '*' : ''}${d.internal ? '(laptop)' : ''} ${d.bounds.x},${d.bounds.y} ${d.bounds.width}x${d.bounds.height}`).join(' | '));
  const left = ds.find((d) => d.bounds.x < main.bounds.x) ?? main;

  if (PHASE === 'first') {
    const want: [string, typeof main, number, number, number, number][] = [
      ['On the left screen', left, 300, 260, 260, 240], ['Middle', main, 520, 200, 300, 260], ['Right side', main, 1200, 420, 280, 220]];
    for (const [title, d, x, y, w, h] of want) {
      const n = hub.store.save({ title, html: `<div>${title}</div>` })!;
      hub.store.setOut(n.id, { x: d.bounds.x + x, y: d.bounds.y + y, w, h, opacity: 1, pinned: false, scr: scrKey(d) });
    }
    const ws = await three();
    check('three note windows open', ws.length === 3, String(ws.length));
    // A real drag by the top strip of the first, and a real resize from the corner of the second.
    const mouse = async (w: BrowserWindow, x: number, y: number, dx: number, dy: number) => {
      const wc = w.webContents, b0 = w.getBounds();
      // The page reads screenX/screenY, so each event says where it is on the screen too (the window does not move
      // under a synthetic mouse, so the page coordinates stay where they started).
      const ev = (type: string, i: number, extra: object = {}) => wc.sendInputEvent({ type, x, y, globalX: b0.x + x + (dx * i) / 6, globalY: b0.y + y + (dy * i) / 6, button: 'left', ...extra } as any);
      ev('mouseDown', 0, { clickCount: 1 });
      for (let i = 1; i <= 6; i++) { await wait(60); ev('mouseMove', i, { modifiers: ['leftButtonDown'] }); }
      await wait(80); ev('mouseUp', 6, { clickCount: 1 });
      await wait(400);
    };
    const byTitle = (t: string) => ws.find((w) => hub.store.list().find((n) => n.title === t && n.out && Math.abs(n.out.x - (w.getBounds().x + 14)) < 3));
    const a = byTitle('On the left screen')!, m = byTitle('Middle')!;
    const ga = await a.webContents.executeJavaScript(`(() => { const r = document.getElementById('grab').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await mouse(a, ga.x, ga.y, 140, 90);
    const gm = await m.webContents.executeJavaScript(`(() => { const r = document.getElementById('grip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await mouse(m, gm.x, gm.y, 120, 70);
    await wait(500);
    const outs = Object.fromEntries(hub.store.list().filter((n) => n.out).map((n) => [n.title, n.out]));
    console.log('saved: ' + JSON.stringify(outs));
    writeFileSync(path.join(DIR, 'expected.json'), JSON.stringify(outs));
    hub.flush();
    console.log(bad ? `${bad} FAILED` : 'ALL PASS (first)');
    app.exit(bad ? 1 : 0);
    return;
  }

  // Again: everything comes back.
  const { readFileSync } = await import('node:fs');
  const want = JSON.parse(readFileSync(path.join(DIR, 'expected.json'), 'utf8')) as Record<string, { x: number; y: number; w: number; h: number; scr?: string }>;
  const ws = await three();
  check('three note windows back after the restart', ws.length === 3, String(ws.length));
  for (const n of hub.store.list()) {
    const o = want[n.title]!, w = ws.find((x) => x.webContents.getURL().includes('note.html') && Math.abs(x.getBounds().x + 14 - o.x) < 2 && Math.abs(x.getBounds().y + 14 - o.y) < 2);
    check(`"${n.title}" back at ${o.x},${o.y} ${o.w}x${o.h} on screen ${o.scr}`, !!w && w.getBounds().width - 28 === o.w && w.getBounds().height - 28 === o.h, JSON.stringify(w?.getBounds()));
  }
  if (process.argv.includes('hold')) {
    // An ordinary window over part of the left note: the note must be under it (and over the desktop).
    const mid = want['On the left screen']!;
    const plain = new BrowserWindow({ x: mid.x + 150, y: mid.y + 120, width: 420, height: 260, title: 'An ordinary window', show: false });
    void plain.loadURL('data:text/html,<body style="margin:0;background:%23203040;color:%23cde;font:20px sans-serif;display:grid;place-items:center">An ordinary window</body>');
    plain.showInactive();
    console.log('HOLD: windows up for 25 s');
    await wait(10_000);
    // Its menu, from a right-click: the new row is there.
    const lw = ws.find((x) => x.getBounds().x < 0);
    if (lw) { lw.webContents.sendInputEvent({ type: 'mouseDown', x: 120, y: 110, button: 'right', clickCount: 1 }); lw.webContents.sendInputEvent({ type: 'mouseUp', x: 120, y: 110, button: 'right', clickCount: 1 }); lw.webContents.sendInputEvent({ type: 'contextMenu', x: 120, y: 110 } as any); }
    await wait(1500);
    const rows = lw ? await lw.webContents.executeJavaScript(`[...document.querySelectorAll('#nmenu .mrow2')].map((e) => e.textContent)`) : [];
    console.log('MENU ' + JSON.stringify(rows));
    check('the menu has "Keep on top"', rows.includes('Keep on top'));
    await wait(13_500);
    plain.destroy();
  }
  // Clicked into: up for the edit; left: back on the desktop (read the layers from outside while this waits).
  const one = ws[0]!;
  // As his click does: Samara comes forward and the note takes the keyboard.
  app.focus({ steal: true }); one.focus(); await wait(800);
  // Its layer is read from outside (CGWindowListCopyWindowInfo, kCGWindowLayer): 3 (floating) now, then the desk level.
  console.log('FOCUSED ' + one.getMediaSourceId());
  check('clicked into: it has the keyboard', one.isFocused());
  await wait(3000);
  one.blur(); await wait(500);
  console.log('BLURRED');
  check('left: it lets go of the keyboard', !one.isFocused());
  await wait(3000);
  console.log(bad ? `${bad} FAILED` : 'ALL PASS (again)');
  app.exit(bad ? 1 : 0);
});
