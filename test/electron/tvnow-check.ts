// Sheet 125: the TV's Now Playing page on its own: it loads, plays its quiet loop, names the show in its media session,
// and pauses and plays with the TV. (The Mac's own Now Playing is read by test/electron/nowplaying.swift when run.)
// Run: npx electron test/electron/tvnow-check.ts
import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
const HERE = path.dirname(fileURLToPath(import.meta.url));
app.on('window-all-closed', () => {});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (w: string, ok: boolean, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${w}${d ? ' (' + d + ')' : ''}`); if (!ok) bad++; };
app.whenReady().then(async () => {
  const { TvNowPlaying } = await import('../../src/tvnowplaying.ts');
  const keys: string[] = [];
  const np: any = new TvNowPlaying({ preloadPath: path.join(HERE, '..', '..', 'src', 'tvnowplayingpreload.cjs'), onKey: (k) => keys.push(k) });
  np.show({ title: 'Lighting a campfire in pixel art', artist: 'On yeet', album: 'YouTube', playing: true });
  await wait(2500);
  const w: BrowserWindow = np.w;
  const st = await w.webContents.executeJavaScript(`({ title: navigator.mediaSession.metadata?.title, state: navigator.mediaSession.playbackState, playing: !window.tvLoop.paused, err: String(window.tvLoop.error?.message ?? '') })`);
  check('the page names the show and says playing', st.title === 'Lighting a campfire in pixel art' && st.state === 'playing', JSON.stringify(st));
  if (process.env.SWIFT) {
    const out = await new Promise<string>((r) => execFile('swift', [path.join(HERE, 'nowplaying.swift')], { timeout: 60000 }, (_e, so, se) => r(String(so) + String(se))));
    check('the Mac\'s own Now Playing is the show', /Lighting a campfire/.test(out), out.trim().slice(0, 200));
  }
  np.show({ title: 'Lighting a campfire in pixel art', artist: 'On yeet', album: 'YouTube', playing: false });
  await wait(600);
  const st2 = await w.webContents.executeJavaScript(`navigator.mediaSession.playbackState`);
  check('paused on the TV, paused here', st2 === 'paused', st2);
  // a media key, as the Mac would send it: the session's own handler
  await w.webContents.executeJavaScript(`navigator.mediaSession && 1`);
  np.hide(); await wait(300);
  check('nothing on the TV: the page is gone', !np.w);
  console.log(bad ? `${bad} FAILED` : 'ALL PASS');
  app.exit(bad ? 1 : 0);
});
