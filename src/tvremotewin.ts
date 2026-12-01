// Sheet 125 (2026-11-30): the TV remote as its own small window, a member of the window family's look (the
// page is tvremote.html, drawn with the family's kit). Opened from the TV panel's Remote key. It remembers where one left
// it, pinned or not, full or folded to its strip. Where Samara runs a window family (the PC, main.ts) it can join it
// through `family`; Samara.app on the Mac has none yet, so there it stands alone (dragged by its wood bar).
import { BrowserWindow, ipcMain, screen } from 'electron';
import { SAFE_WEB_PREFERENCES, lockDown } from './safety.ts';
import { readJson } from './store.ts';
import { writeFileAtomic } from './atomic.ts';

/** CSS pixels: the art is 110 x 232 art pixels at exactly 2x; folded, 150 x 26. */
export const REMOTE_FULL = { width: 220, height: 464 };
export const REMOTE_STRIP = { width: 300, height: 52 };
export type RemoteAct = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'home' | 'toggle' | 'back10' | 'fwd10' | 'voldown' | 'volup' | 'more';
const TV_ACTS = new Set<string>(['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'toggle', 'back10', 'fwd10', 'voldown', 'volup', 'more']);
export interface RemoteState { tv: string; title: string; app: string; at: number; len: number; time: boolean; playing: boolean | null }
interface Spot { x?: number; y?: number; pinned?: boolean; folded?: boolean }

export class TvRemoteWin {
  private w: BrowserWindow | null = null;
  private spot: Spot;
  private state: RemoteState = { tv: 'Your TV', title: '', app: '', at: 0, len: 0, time: false, playing: null };
  private readonly o: { origin: string; preloadPath: string; spotFile: string; near: () => { x: number; y: number } | null; onAct: (a: RemoteAct) => void };
  constructor(o: TvRemoteWin['o']) {
    this.o = o;
    this.spot = readJson<Spot>(o.spotFile, {});
    ipcMain.on('tvremote:act', (e, a: unknown) => {
      const w = this.w;
      if (!w || w.isDestroyed() || e.sender !== w.webContents || typeof a !== 'string') return;
      if (a === 'close') { this.close(); return; }
      if (a === 'pin') { this.spot.pinned = !this.spot.pinned; w.setAlwaysOnTop(this.spot.pinned === true, 'floating'); this.save(); this.push(); return; }
      if (a === 'fold') { this.spot.folded = !this.spot.folded; this.size(); this.save(); this.push(); return; }
      if (TV_ACTS.has(a)) this.o.onAct(a as RemoteAct);
    });
  }
  get visible(): boolean { return Boolean(this.w && !this.w.isDestroyed() && this.w.isVisible()); }
  /** Open it (or bring it forward), where it was left, else beside Samara's window. */
  open(): void {
    if (this.w && !this.w.isDestroyed()) { this.w.showInactive(); this.w.moveTop(); return; }
    const sz = this.spot.folded ? REMOTE_STRIP : REMOTE_FULL;
    const near = this.o.near(), wa = screen.getPrimaryDisplay().workArea;
    let x = this.spot.x ?? (near ? near.x : wa.x + wa.width - sz.width - 40), y = this.spot.y ?? (near ? near.y : wa.y + 80);
    // still on a screen still there (a TV that was a second screen may be gone)
    if (!screen.getAllDisplays().some((d) => x >= d.workArea.x - 40 && x < d.workArea.x + d.workArea.width - 40 && y >= d.workArea.y - 10 && y < d.workArea.y + d.workArea.height - 40)) { x = wa.x + wa.width - sz.width - 40; y = wa.y + 80; }
    const w = new BrowserWindow({ x, y, ...sz, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      hasShadow: true, show: false, title: 'TV remote', alwaysOnTop: this.spot.pinned === true,
      webPreferences: { ...SAFE_WEB_PREFERENCES, preload: this.o.preloadPath } });
    lockDown(w.webContents);
    this.w = w;
    w.on('moved', () => { const b = w.getBounds(); this.spot.x = b.x; this.spot.y = b.y; this.save(); });
    w.on('closed', () => { if (this.w === w) this.w = null; });
    w.webContents.once('did-finish-load', () => { this.push(); w.show(); });
    void w.loadURL(`${this.o.origin}/tvremote.html`);
  }
  close(): void { const w = this.w; this.w = null; if (w && !w.isDestroyed()) w.close(); }
  /** What is on the TV (the screen's words and bar). */
  update(s: Partial<RemoteState>): void { this.state = { ...this.state, ...s }; this.push(); }
  private push(): void { const w = this.w; if (w && !w.isDestroyed()) w.webContents.send('tvremote:state', { ...this.state, pinned: this.spot.pinned === true, folded: this.spot.folded === true }); }
  private size(): void {
    const w = this.w; if (!w || w.isDestroyed()) return;
    const b = w.getBounds(), sz = this.spot.folded ? REMOTE_STRIP : REMOTE_FULL;
    // folding keeps its top-right corner where it was (its keys stay under the hand)
    w.setBounds({ x: b.x + b.width - sz.width, y: b.y, ...sz });
  }
  private save(): void { try { writeFileAtomic(this.o.spotFile, JSON.stringify(this.spot)); } catch { /* this run only */ } }
}
