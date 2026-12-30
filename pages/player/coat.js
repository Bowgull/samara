// Sheet 127: the player's wood, its picture frame and its amber screen at any size, quick enough to draw at every step of
// a drag. pix.js paints a shape pixel by pixel, too slow for a big one; the grain repeats every 64 art pixels, so each rim
// is painted once, small, and laid out in pieces: four corners, and the sides tiled.
import { P, hex, mix, rr, rrMask, trayAt } from './pix.js';

const N = 128, FRAMES = {};
function frame(id) {
  if (FRAMES[id]) return FRAMES[id];
  const [kind, r] = id.split(':'), R = Number(r), recess = kind === 'recess';
  // the soft shade one pixel in under the lit wood, see-through so the wood shows
  const shade = (x, y, c) => (!recess && c.d === 0 && c.lit > 0.3 ? [18, 10, 5, 115] : null);
  const c = rr(N, N, R, { band: recess ? 'recess' : 's2', E: kind === 'strip' ? 3 : 4, fill: shade, shadow: 0 });
  const m = rrMask(N, N, R), inset = [];
  for (let y = 0; y < R + 2; y++) { let x = 0; while (!m[y * N + x]) x++; inset.push(x); }
  return (FRAMES[id] = { c, R, inset });
}
/** Drawn before the first drag, not during it. */
export function warm() { for (const id of ['body:13', 'strip:12', 'strip:13', 'recess:5', 'recess:6', 'recess:7']) frame(id); }

let WOOD = null;
function wood() {
  if (WOOD) return WOOD;
  WOOD = document.createElement('canvas'); WOOD.width = 64; WOOD.height = 128;
  const g = WOOD.getContext('2d'), im = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) im.data.set(trayAt(x, y, 1.05), (y * 64 + x) * 4);
  g.putImageData(im, 0, 0);
  return WOOD;
}
/** Each row of a rounded shape: where it starts and how wide it is. */
function rows(f, w, h, fn) { for (let y = 0; y < h; y++) { const e = Math.min(y, h - 1 - y), i = e < f.inset.length ? f.inset[e] : 0; fn(y, i, w - i * 2); } }
function rim(g, f, x, y, w, h) {
  const k = Math.min(f.R + 5, Math.floor(w / 2), Math.floor(h / 2)), mw = w - k * 2, mh = h - k * 2, e = N - k, d = (...a) => g.drawImage(f.c, ...a);
  if (k < 1) return;
  d(0, 0, k, k, x, y, k, k); d(e, 0, k, k, x + w - k, y, k, k); d(0, e, k, k, x, y + h - k, k, k); d(e, e, k, k, x + w - k, y + h - k, k, k);
  for (let u = 0; u < mw; u += 64) { const n = Math.min(64, mw - u); d(k, 0, n, k, x + k + u, y, n, k); d(k, e, n, k, x + k + u, y + h - k, n, k); }
  for (let v = 0; v < mh; v += 64) { const n = Math.min(64, mh - v); d(0, k, k, n, x, y + k + v, k, n); d(e, k, k, n, x + w - k, y + k + v, k, n); }
}
function sized(c, W, H) {
  c.width = W; c.height = H; c.style.width = W * P + 'px'; c.style.height = H * P + 'px';
  return c.getContext('2d');
}
/** The body with the picture's frame and the screen in it, for a layout from sizes.js. */
export function paintCoat(c, o, W, H) {
  const g = sized(c, W, H), R = Math.max(0, Math.min(13, Math.floor(Math.min(W, H) / 2) - 1)), strip = o.mode === 'strip', f = frame((strip ? 'strip:' : 'body:') + R);
  g.fillStyle = g.createPattern(wood(), 'repeat');
  rows(f, W, H, (y, i, n) => g.fillRect(i, y, n, 1)); rim(g, f, 0, 0, W, H);
  if (o.pic) {
    const p = o.pic, q = frame('recess:6');
    g.fillStyle = '#1a100a'; rows(q, p.w, p.h, (y, i, n) => g.fillRect(p.x + i, p.y + y, n, 1)); rim(g, q, p.x, p.y, p.w, p.h);
  }
  if (o.lcd) {
    const l = o.lcd, q = frame(strip ? 'recess:5' : 'recess:7');
    rows(q, l.w, l.h, (y, i, n) => {
      const v = strip ? hex(y % 2 ? '#1a100a' : '#20140b') : y % 2 ? mix('#1c110a', '#120a05', y / l.h) : mix('#20140b', '#150c06', y / l.h);
      g.fillStyle = `rgb(${v[0]},${v[1]},${v[2]})`; g.fillRect(l.x + i, l.y + y, n, 1);
    });
    if (l.kind === 'two') { g.fillStyle = '#2c1a0e'; g.fillRect(l.x + 61, l.y + 5, 1, Math.min(l.h - 10, 28)); }
    rim(g, q, l.x, l.y, l.w, l.h);
  }
}
/** Only a sunken rim (idle's). */
export function paintRing(c, W, H) { rim(sized(c, W, H), frame('recess:6'), 0, 0, W, H); }
