// Sheet 125's live check on the real TV: the real Samara browser in a window of its own, with its own folder (the TV
// link it makes is kept there between runs), no sync and nothing shared with the installed Samara. It finds the TV on
// the home network as Samara does. Every "shell: TV" line goes to the terminal, so what happened can be read back.
// Run: SAMARA_LIVE_DIR=<a folder to keep its link in> npx electron test/electron/tv-live.ts [address]
import { app } from 'electron';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.SAMARA_LIVE_DIR ?? path.join(app.getPath('temp'), 'samara-tv-live');
mkdirSync(path.join(DIR, 'state'), { recursive: true });
app.setName('Samara TV live check');
app.setPath('userData', path.join(DIR, 'profile'));
app.whenReady().then(async () => {
  const { servePages } = await import('../../src/pageserver.ts');
  const { SamaraBrowser } = await import('../../src/browser.ts');
  const { wireBrowser } = await import('../../src/browseripc.ts');
  const pages = await servePages(path.join(HERE, '..', '..', 'pages'));
  const P = (f: string) => path.join(HERE, '..', '..', 'src', f);
  const b: any = new SamaraBrowser({ origin: pages.origin, preloadPath: P('samarapreload.cjs'), tabPreloadPath: P('tabpreload.cjs'), settingsPreloadPath: P('settingspreload.cjs'),
    thingsPreloadPath: P('thingspreload.cjs'), stateDir: path.join(DIR, 'state') });
  wireBrowser(() => b);
  const url = process.argv.find((a) => /^https?:\/\//.test(a)) ?? 'https://www.youtube.com/';
  b.open(url);
  console.log('LIVE ready: ' + url);
  app.on('window-all-closed', () => app.quit());
});
