// Sheet 125 (2026-11-30): a page on the TV is only that tab, in its own window on the TV's screen (the Mac
// uses the TV as a second screen over AirPlay). The rest of Samara stays on the Mac. Watched from across the room, so the
// whole tab is zoomed (text, pictures and buttons together; the page keeps its layout), it stays inside the TV's outer
// 5% (which some TVs cut off), and the pointer is drawn bigger in this window only; the Mac's pointer is left alone.
import { BrowserWindow, nativeImage, screen, type Display, type WebContentsView } from 'electron';
import path from 'node:path';
import { SAFE_WEB_PREFERENCES, lockDown } from './safety.ts';

/** How much bigger the tab is on the TV, seen from across the room . */
export const TV_ZOOM = 1.75;
/** The TV's outer edge kept clear, as a share of each side (the TV design guides' 5%). */
export const TV_SAFE = 0.05;
/** The pointer on the TV: Samara's glove, 12 x 9 art pixels at 6x, its fingertip the hot spot. */
const HAND_SCALE = 6, HAND_TIP = { x: 11, y: 2 };

/** The glove at a whole-number scale (each art pixel a block, never smoothed), as a CSS cursor. */
export function handCursor(file: string): string {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return '';
  const { width: w, height: h } = img.getSize(), src = img.toBitmap(), S = HAND_SCALE;
  const out = Buffer.alloc(w * S * h * S * 4);
  for (let y = 0; y < h * S; y++) for (let x = 0; x < w * S; x++) {
    const i = ((Math.floor(y / S) * w) + Math.floor(x / S)) * 4, o = (y * w * S + x) * 4;
    out[o] = src[i]!; out[o + 1] = src[i + 1]!; out[o + 2] = src[i + 2]!; out[o + 3] = src[i + 3]!;
  }
  const url = nativeImage.createFromBitmap(out, { width: w * S, height: h * S }).toDataURL();
  return `html,html *{cursor:url("${url}") ${HAND_TIP.x * S} ${HAND_TIP.y * S}, auto !important}`;
}

/** Where the page goes inside the TV's screen: clear of the outer 5% on every side. */
export function safeRect(width: number, height: number, share = TV_SAFE): { x: number; y: number; width: number; height: number } {
  const dx = Math.round(width * share), dy = Math.round(height * share);
  return { x: dx, y: dy, width: Math.max(0, width - dx * 2), height: Math.max(0, height - dy * 2) };
}

export class TvTabWin {
  readonly w: BrowserWindow;
  private view: WebContentsView | null;
  private zoomWas = 1;
  private cssKey = '';
  private letGo = false;
  /** Told when the window goes by itself (the TV stopped being a screen, or it was closed): the tab comes back. */
  onGone: (() => void) | null = null;
  constructor(o: { origin: string; display: Display; view: WebContentsView; handFile: string }) {
    const b = o.display.bounds;
    const w = new BrowserWindow({ ...b, frame: false, show: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, hasShadow: false, backgroundColor: '#1c120a', title: 'On the TV', webPreferences: { ...SAFE_WEB_PREFERENCES } });
    lockDown(w.webContents);
    void w.loadURL(`${o.origin}/tvtab.html`);
    this.w = w; this.view = o.view;
    const v = o.view, wc = v.webContents;
    w.contentView.addChildView(v);
    v.setBounds(safeRect(b.width, b.height));
    v.setVisible(true);
    this.zoomWas = wc.getZoomFactor();
    wc.setZoomFactor(TV_ZOOM);
    const css = handCursor(o.handFile);
    if (css) void wc.insertCSS(css).then((k) => { this.cssKey = k; }).catch(() => { /* a page that went */ });
    // the menu bar and the Dock stay off the TV's screen while the tab is there
    if (process.platform === 'darwin') w.setSimpleFullScreen(true);
    w.showInactive();
    // The TV stopped being a screen (AirPlay ended, the TV went off): the window does not close by itself, so the tab
    // would stay lent and zoomed. It comes home as if the window closed (2026-12-01).
    const gone = (_e: unknown, d: Display) => { if (d.id === o.display.id && !this.letGo) this.onGone?.(); };
    screen.on('display-removed', gone);
    w.on('closed', () => { screen.off('display-removed', gone); if (!this.letGo) this.onGone?.(); });
  }
  /** The tab, back as it was (its zoom, no big pointer), out of this window, which closes. Null if it went. */
  release(): WebContentsView | null {
    const v = this.view;
    this.view = null; this.letGo = true;
    if (v && !v.webContents.isDestroyed()) {
      try { v.webContents.setZoomFactor(this.zoomWas); } catch { /* gone */ }
      if (this.cssKey) void v.webContents.removeInsertedCSS(this.cssKey).catch(() => { /* gone */ });
      try { if (!this.w.isDestroyed()) this.w.contentView.removeChildView(v); } catch { /* not there */ }
    }
    if (!this.w.isDestroyed()) this.w.close();
    return v && !v.webContents.isDestroyed() ? v : null;
  }
}
export const handFileFrom = (preloadPath: string) => path.join(path.dirname(preloadPath), '..', 'pages', 'art', 'browser', 'hand.png');
