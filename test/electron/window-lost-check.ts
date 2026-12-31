// 2026-12-30 (his blank window after an update): the Mac's Keychain box held Samara up for almost two minutes as it started.
// Past about 15 s Chromium's network process ends itself, and the window's own page was lost with it: no page, no error.
// Here Samara is held up for 20 s the same way (no Keychain involved), and the page must still come.
// Run: npx electron test/electron/window-lost-check.ts
import { app, BrowserWindow, session } from 'electron';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.on('unhandledRejection', (e) => { console.log('HARNESS REJECTION ' + String((e as Error)?.message ?? e)); app.exit(2); });
setTimeout(() => { console.log('HARNESS TIMEOUT'); app.exit(3); }, 85_000).unref();
const HERE = path.dirname(fileURLToPath(import.meta.url));
app.setPath('userData', mkdtempSync(path.join(os.tmpdir(), 'wl-ud-')));
app.on('window-all-closed', () => {});
BrowserWindow.prototype.show = function (this: BrowserWindow) { this.setPosition(-6000, 100); this.showInactive(); this.emit('show'); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let again = 0;
const say = console.log; console.log = (...a: unknown[]) => { if (String(a[0]).includes('loading it again')) again++; say(...a); };
app.whenReady().then(async () => {
  const { servePages } = await import('../../src/pageserver.ts');
  const { SamaraBrowser } = await import('../../src/browser.ts');
  const { wireBrowser } = await import('../../src/browseripc.ts');
  const pages = await servePages(path.join(HERE, '..', '..', 'pages'));
  const P = (f: string) => path.join(HERE, '..', '..', 'src', f);
  session.defaultSession.getUserAgent();   // the network process is being started when the hold-up comes
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000);
  const b: any = new SamaraBrowser({ origin: pages.origin, stateDir: mkdtempSync(path.join(os.tmpdir(), 'wl-s-')), preloadPath: P('samarapreload.cjs'), tabPreloadPath: P('tabpreload.cjs'), settingsPreloadPath: P('settingspreload.cjs'), thingsPreloadPath: P('thingspreload.cjs'), mockHome: null } as any);
  wireBrowser(() => b);
  b.open();
  for (let i = 0; i < 500 && !b.restored; i++) await wait(100);
  const ok = b.restored && b.win.webContents.getURL().endsWith('/browser.html');
  say(`${ok ? 'PASS' : 'FAIL'} held up 20 s at start, the window still gets its page (asked for again ${again} times)`);
  app.exit(ok ? 0 : 1);
});
