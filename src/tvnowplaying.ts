// Sheet 125 : while something plays on
// the TV, it is the Mac's Now Playing, so the keyboard's media keys steer the TV: F7 back 10 seconds, F8 play and pause,
// F9 ahead 10 seconds. No extra permission: Chromium already hands the Mac's media keys to a page's media session.
//
// How: a hidden page plays a near-silent loop (a session needs real playing media to be the Mac's Now Playing) and names
// the TV's show in its media session; its handlers say which key was pressed. The loop pauses and plays with the TV, so
// the Mac shows the right state. If another app plays after it (Spotify), the keys follow that app until the TV's show
// plays again; that is the Mac's own rule. F10 to F12 stay the Mac's own volume.
import { BrowserWindow, ipcMain } from 'electron';
import { SAFE_WEB_PREFERENCES, lockDown } from './safety.ts';

export type TvKey = 'play' | 'pause' | 'toggle' | 'back10' | 'fwd10';
export interface TvNowMeta { title: string; artist: string; album: string; playing: boolean | null }

/** The page: a quiet 10 s loop made in the page (8 kHz, 8-bit, a 1-step dither so it counts as sound), and the session. */
const PAGE = `<!doctype html><meta charset="utf-8"><title>On the TV</title><body><script>
  const n = 80000, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + (i & 1);
  const a = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); a.loop = true; window.tvLoop = a;
  const ms = navigator.mediaSession;
  const say = (k) => window.tvNow.act(k);
  ms.setActionHandler('play', () => { a.play().catch(() => {}); ms.playbackState = 'playing'; say('play'); });
  ms.setActionHandler('pause', () => { a.pause(); ms.playbackState = 'paused'; say('pause'); });
  ms.setActionHandler('previoustrack', () => say('back10'));
  ms.setActionHandler('nexttrack', () => say('fwd10'));
  ms.setActionHandler('seekbackward', () => say('back10'));
  ms.setActionHandler('seekforward', () => say('fwd10'));
  window.tvNow.onMeta((m) => {
    ms.metadata = new MediaMetadata({ title: m.title, artist: m.artist, album: m.album });
    if (m.playing === false) { a.pause(); ms.playbackState = 'paused'; } else { a.play().catch(() => {}); ms.playbackState = 'playing'; }
  });
</script>`;

export class TvNowPlaying {
  private w: BrowserWindow | null = null;
  private last = '';
  private readonly o: { preloadPath: string; onKey: (k: TvKey) => void };
  constructor(o: { preloadPath: string; onKey: (k: TvKey) => void }) {
    this.o = o;
    ipcMain.on('tvnp:act', (e, k: unknown) => {
      if (!this.w || this.w.isDestroyed() || e.sender !== this.w.webContents) return;
      if (k === 'play' || k === 'pause' || k === 'toggle' || k === 'back10' || k === 'fwd10') this.o.onKey(k);
    });
  }
  /** The TV's show is the Mac's Now Playing (made once, then only its words and state change). */
  show(m: TvNowMeta): void {
    const key = JSON.stringify(m);
    if (this.w && !this.w.isDestroyed()) { if (key !== this.last) { this.last = key; this.w.webContents.send('tvnp:meta', m); } return; }
    this.last = key;
    const w = new BrowserWindow({ show: false, width: 10, height: 10, skipTaskbar: true, focusable: false,
      webPreferences: { ...SAFE_WEB_PREFERENCES, preload: this.o.preloadPath, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false } });
    lockDown(w.webContents);
    this.w = w;
    w.webContents.once('did-finish-load', () => { if (!w.isDestroyed()) w.webContents.send('tvnp:meta', m); });
    void w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE)).catch((e) => console.log('shell: TV: Now Playing did not start: ' + (e as Error).message));
  }
  /** Nothing on the TV: the Mac's Now Playing goes back to whatever plays next. */
  hide(): void {
    const w = this.w;
    this.w = null; this.last = '';
    if (w && !w.isDestroyed()) w.destroy();
  }
}
