// Sheet 59, the Spotify mini player (2026-10-22): the page. Look A, drawn by the sheet's own pixel kit (player/pix.js)
// at exactly 2x: Samara's wood body with soft pixel-stepped corners, the amber screen (big time in Figtree bold, the
// bars, the scrolling title clipped on whole pixels with a soft fade), ONE picture (the album cover, or a looping scene
// cross-faded into the same spot), the gold seek bead, the cream keys that sink 2 px and spring back, the volume groove
// with its round plum knob. Double-click (or the fold key) folds it to the thin shade strip.
// 2026-10-22 (his report, using it: "the bars / scene thing is so confusing"): the VIS key, click-the-picture and the
// four dots are gone. The face stays simple; the picture and the bars are chosen in its own menu, the ··· key by the
// pin (playermenu.html, its own small window). Joined in a family a right-click is the family's menu, so ··· stays.
//
// Cheap on purpose: nothing ticks unless something moves (bars only while playing and on, a scene at 10 fps only while
// it is the picture, the marquee only when the title is too long), and everything stops while the window is hidden, minimised or
// covered (WoW in front): the page's own visibility plus the main process's word.
import { P, loadTex, rr, rrMask, fills, spr, art, GLYPH, pin, cover, mix, hex, paperAt } from './player/pix.js';
import * as S from './player/scenes.js';
import * as SW from './player/scenes-wide.js';
import { layout } from './player/sizes.js';
import { warm, paintCoat, paintRing } from './player/coat.js';
import { Timeline, fmtTime, marqueeOffset, barLevels, Peaks, pictureName, sliderAt, idleDelay } from './playerstate.js';

const api = window.player;
// Sheet 127 (2026-12-30): any size he drags it to. Only where the window can be dragged by its edges (Samara Player on the
// Mac gives the page `resize`); everywhere else the player is the fixed one, and joined shapes are the family's.
const FREE = typeof api.resize === 'function';
const H = 104, SH = 26;                          // art pixels; the window is twice that
// The shape the family gives it (familywin.ts SHAPE API): free (212 art wide), wide (a strip as wide as its neighbour,
// its own height) or tall (a column, 100 art wide: the picture on top, then the screen, then the keys).
let W = 212, HT = H, TALL = false;
let O = null;                                    // FREE: where every part is now (player/sizes.js)
const a2 = (n) => n * P;
const SHADE_PX = a2(SH);
const SKATER = 'mustard';                        // his pick: mustard hoodie + dark jeans (sun-side edge, legs rimmed)

const KNOB = ['..OOOOO..', '.OHHHFFO.', 'OHHFFFFSO', 'OHFFFFFSO', 'OHFFFFFSO', 'OFFFFFSSO', 'OFFFFSSSO', '.OFSSSSO.', '..OOOOO..'];
const GOLDK = { O: '#2a1a10', H: '#fff3d8', F: '#ffc43c', S: '#b97a22' };
const PLUMK = { O: '#120a05', H: '#d9c2ff', F: '#8a5cc4', S: '#4A2C6E' };
const GOLD = ['#fff3d8', '#ffe7b0', '#ffd88a', '#ffc96a', '#f0b04a', '#d9952f', '#b97a22', '#8f5a16'];
const CREAM = ['#fffaf0', '#fff3d8', '#f6e6c4', '#ecd5a8', '#e2c592', '#d6b47c', '#c9a46a', '#b8955e'];
const PLUMS = ['#d9c2ff', '#c4a4f0', '#b08ce0', '#9a74d0', '#8a5cc4', '#7a4cb0', '#62409a', '#4A2C6E'];
// Spotify's mark, pixel for pixel (his ask: the icon wherever Spotify is named)
const SPOT = ['..GGGGG..', '.GGGGGGG.', 'GKKKKKGGG', 'GGGGGGKGG', 'GGKKKKGGG', 'GGGGGKGGG', 'GGGKKKGGG', '.GGGGGGG.', '..GGGGG..'];

// ---------------------------------------------------------------- small makers
/** Pointer capture, never fatal (a made-up pointer cannot be captured). */
const cap = (e, id) => { try { e.setPointerCapture(id); } catch { /* not a live pointer */ } };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
function at(parent, e, x, y, extra = {}) { e.style.left = x + 'px'; e.style.top = y + 'px'; if (!e.style.position) e.style.position = 'absolute'; Object.assign(e.style, extra); parent.append(e); return e; }

/** The product's round pill bar (claudejobs.js pill), still, at p 0..1: dark groove, filled from the left. */
function pillCanvas(w, ht, p, pal, c = null) {
  c ??= document.createElement('canvas');
  c.width = w; c.height = ht; c.style.width = w * P + 'px'; c.style.height = ht * P + 'px';
  const g = c.getContext('2d'), r = Math.floor(ht / 2);
  g.clearRect(0, 0, w, ht);
  const put = (x, y, col, a = 1) => { g.globalAlpha = a; g.fillStyle = col; g.fillRect(x, y, 1, 1); g.globalAlpha = 1; };
  const inside = (x, y) => { const cx = x < r ? r - 0.5 : x > w - 1 - r ? w - 1 - r + 0.5 : x, cy = y < r ? r - 0.5 : y > ht - 1 - r ? ht - 1 - r + 0.5 : y; return Math.hypot(x - cx, y - cy) <= r + 0.15; };
  for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) { if (!inside(x, y)) continue; const rim = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1); put(x, y, rim ? (y < ht / 2 ? '#6a4628' : '#3a2414') : y === 1 ? '#1a100a' : '#2a1a10'); }
  const fw = sliderAt(w, p).fill;           // the same sum as the knob's place (playerstate.js sliderAt)
  for (let x = 1; x < 1 + fw; x++) for (let y = 1; y < ht - 1; y++) { if (!(inside(x, y) && inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1))) continue; put(x, y, pal[Math.min(7, Math.round((y - 1) / (ht - 3) * 7))]); }
  for (let x = 2; x < fw; x++) if (inside(x, 2)) put(x, 2, '#fff', 0.45);
  if (fw > 1) for (let y = 1; y < ht - 1; y++) { if (inside(fw, y)) put(fw, y, '#fffaf0'); if (inside(fw + 1, y)) put(fw + 1, y, '#fff3d8', 0.5); }
  c.dataset.fw = String(fw);
  return c;
}

/** A parchment keycap canvas set (the sheet's keycap): rest (with its lip) or pressed (sunk, no lip, a touch darker). */
function capFace(wA, hA, glyph, { pressed = false, ink = '#3a2a18', r = 6, label = null } = {}) {
  const k = el('div', pressed ? 'dn' : 'up'); k.style.cssText = `position:absolute;left:0;top:0;width:${a2(wA)}px;height:${a2(hA + 1)}px`;
  const body = rr(wA, hA, r, { band: 'edge', shadow: pressed ? 0 : 1, shadowCol: [40, 22, 8, 255],
    fill: (x, y, c) => { let p = paperAt(y / hA); if (pressed) p = mix(p, '#c9a46a', 0.35); if (c.d === 0 && c.lit > 0.3) p = pressed ? mix(p, '#7a5532', 0.45) : mix(p, '#ffffff', 0.55); if (!pressed && y === hA - 2) p = mix(p, '#b8955e', 0.5); return p; } });
  body.style.position = 'absolute'; body.style.top = (pressed ? P : 0) + 'px'; k.append(body);
  if (glyph) {
    const g = spr(GLYPH[glyph], { O: ink }); g.style.position = 'absolute';
    const gw = GLYPH[glyph][0].length, gh = GLYPH[glyph].length;
    // centred to the screen pixel: the art-pixel rounding put every key's symbol 1 px right (measured 2026-11-01)
    g.style.left = Math.round((a2(wA) - a2(gw)) / 2) + 'px'; g.style.top = Math.round((a2(hA) - a2(gh)) / 2) + (pressed ? P : 0) + 'px'; k.append(g);
  }
  if (label) { const l = el('span', 'klab', label); l.style.top = (pressed ? P : 0) + Math.round(a2(hA) / 2 - 5) + 'px'; k.append(l); }
  return k;
}
/** A key he presses: sinks 2 px at once, springs back with a little bounce (sheet 59 motion 3). */
function makeKey(wA, hA, onPress, cls = '') {
  const k = el('div', 'key ' + cls); k.style.width = a2(wA) + 'px'; k.style.height = a2(hA + 1) + 'px';
  k.draw = (glyph, o = {}) => { k.replaceChildren(capFace(wA, hA, glyph, o), capFace(wA, hA, glyph, { ...o, pressed: true })); };
  k.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || k.classList.contains('off')) return;
    e.stopPropagation(); cap(k, e.pointerId); k.classList.add('down');
  });
  const up = (e, go) => {
    if (!k.classList.contains('down')) return;
    k.classList.remove('down');
    // let go: the rest face starts 2 px down and springs up
    k.classList.add('release'); void k.offsetWidth; k.classList.remove('release');
    if (go) onPress(e);
  };
  k.addEventListener('pointerup', (e) => { const r = k.getBoundingClientRect(); up(e, e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom); });
  k.addEventListener('pointercancel', (e) => up(e, false));
  k.addEventListener('dblclick', (e) => e.stopPropagation());
  return k;
}
/** A title key (pin, fold, close): plum, rounded, 28 px (the video pop-out's keys). */
function tkey(glyph, onPress, { on = false, size = 14 } = {}) {
  const k = el('div', 'tkey'); k.style.width = a2(size) + 'px'; k.style.height = a2(size + 1) + 'px';
  k.draw = (g2, on2) => {
    const body = rr(size, size, 5, { band: 'edge', shadow: 1, shadowCol: [8, 4, 2, 230], fill: (x, y, c) => {
      let t = hex(y < 2 ? '#6a4a9a' : y > size - 3 ? '#3a2258' : on2 ? '#6a3a96' : '#4A2C6E'); if (c.d === 0 && c.lit > 0.3) t = hex('#7a5aaa'); return t; } });
    body.style.position = 'absolute';
    const g = g2 === 'pin' ? pin(on2) : spr(GLYPH[g2], { O: '#f1e3c4' }, { drop: 'rgba(0,0,0,.55)' });
    const gw = g2 === 'pin' ? 9 : GLYPH[g2][0].length, gh = g2 === 'pin' ? 12 : GLYPH[g2].length;
    // centred to the screen pixel, not the art pixel: an odd glyph on an even key sat 1 px off (measured 2026-11-01)
    g.style.position = 'absolute'; g.style.left = Math.round((a2(size) - a2(gw)) / 2) + 'px'; g.style.top = Math.round((a2(size) - a2(gh)) / 2) + 'px';
    // pinned, the pin lies on its side, as on the family's pin key (pinkey.js, sheet 38); a change of state turns it there
    if (g2 === 'pin') {
      if (on2) g.classList.add('lying');
      if (k.pinOn !== undefined && k.pinOn !== !!on2) g.classList.add(on2 ? 'pin-in' : 'pin-out');
      k.pinOn = !!on2;
    }
    k.replaceChildren(body, g);
    k.classList.toggle('on', !!on2);
  };
  k.draw(glyph, on);
  k.addEventListener('pointerdown', (e) => e.stopPropagation());
  k.addEventListener('dblclick', (e) => e.stopPropagation());
  k.addEventListener('click', (e) => { e.stopPropagation(); onPress(e); });
  return k;
}
const bead = (pal) => spr(KNOB, pal, { drop: 'rgba(0,0,0,.45)' });

const barPics = new WeakMap();
const abgr = (r, g, b, a) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;      // the bytes the other way round, as the Mac and the PC both keep them
const BAR = [abgr(240, 166, 74, 255), abgr(255, 196, 60, 255), abgr(255, 224, 150, 255), abgr(255, 128, 64, 255)], CAP = abgr(255, 243, 216, 242);
/** Winamp's bars into a canvas: levels 0..1, peak caps, blocks of 2 (sheet 59 motion 2). */
function drawBars(c, levels, peaks, { bw = 2, h = 10, gap = 1 } = {}) {
  const n = levels.length, st = bw + gap, Wd = n * st - gap;
  if (c.width !== Wd || c.height !== h) { c.width = Wd; c.height = h; c.style.width = a2(Wd) + 'px'; c.style.height = a2(h) + 'px'; }
  // one picture a frame: every rectangle is a message to WebKit's drawing process, and there were hundreds (measured 2026-12-30)
  const g = c.getContext('2d');
  let m = barPics.get(c);
  if (!m || m.im.width !== Wd || m.im.height !== h) { const im = g.createImageData(Wd, h); barPics.set(c, m = { im, px: new Uint32Array(im.data.buffer) }); }
  const px = m.px; px.fill(0);
  for (let i = 0; i < n; i++) {
    const x = i * st, top = Math.round(h - levels[i] * h);
    for (let y = h - 1; y >= top; y -= 2) { const q = 1 - y / h; px.fill(q > 0.82 ? BAR[3] : q > 0.6 ? BAR[2] : q > 0.3 ? BAR[1] : BAR[0], y * Wd + x, y * Wd + x + bw); }
    const pk = Math.min(top - 1, Math.round(h - peaks[i] * h) - 1);
    if (pk >= 0) px.fill(CAP, pk * Wd + x, pk * Wd + x + bw);
  }
  g.putImageData(m.im, 0, 0);
}

// ---------------------------------------------------------------- the one picture
const ROUND34 = rrMask(34, 34, 4);
const RGB = new Map();
const rgb = (c) => { let v = RGB.get(c); if (!v) { v = hex(c); RGB.set(c, v); } return v; };
function drawScene(c, name, f, t) {
  const g = c.getContext('2d'), im = g.createImageData(S.SW, S.SH), d = im.data;
  S[name](f, t, SKATER)((x, y, col) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= S.SW || y >= S.SH || !col) return; const i = (y * S.SW + x) * 4, v = rgb(col); d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = 255; });
  for (let i = 0; i < ROUND34.length; i++) if (!ROUND34[i]) d[i * 4 + 3] = 0;
  g.putImageData(im, 0, 0);
}
/** The cover into its 68 px canvas: the real picture smoothed down, its corners cut on the same pixel staircase. */
function drawCover(c, img) {
  const g = c.getContext('2d'), n = Number(c.dataset.px) || 68, k = n / 34;
  c.width = n; c.height = n;
  g.clearRect(0, 0, n, n);
  if (img) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, n, n); }
  else if (FREE) { const pc = cover(34, 1), k8 = document.createElement('canvas'); k8.width = k8.height = 272; const q = k8.getContext('2d'); q.imageSmoothingEnabled = false; q.drawImage(pc, 0, 0, 272, 272); g.imageSmoothingQuality = 'high'; g.drawImage(k8, 0, 0, n, n); }
  else { const pc = cover(34, 1); g.imageSmoothingEnabled = false; g.drawImage(pc, 0, 0, n, n); }
  if (FREE) return;                // any size: the picture's box is cut instead (place)
  const d = g.getImageData(0, 0, n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!ROUND34[Math.floor(y / k) * 34 + Math.floor(x / k)]) d.data[(y * n + x) * 4 + 3] = 0;
  g.putImageData(d, 0, 0);
}

// ---------------------------------------------------------------- state
const tl = new Timeline();
let ui = { picture: 'cover', bars: true, menu: false, shade: false, pinned: false, opacity: 1, through: false };
const isScene = () => ui.picture !== 'cover';
let awake = true;
let coverImg = null;
const peaks = new Peaks(120), peaks6 = new Peaks(6);
const root = document.getElementById('mp');
const F = {}, Sh = {};           // the full layout's and the shade's live parts
const bodies = new Map();

// Sheet 119 B (his pick, 2026-11-07): the wood's corner is a 13 art px staircase (26 px), never more than just under half
// the body, so the folded strip is nearly a pill. The window is still solid: the main process cuts it to this same
// staircase (family.ts bodyCornerArt + artCornerSteps); keep the two formulas the same.
const BODY_R = 13;
const bodyR = (wArt, hArt) => Math.max(0, Math.min(BODY_R, Math.floor(Math.min(wArt, hArt) / 2) - 1));
// The corners a family neighbour sits against go square, in the wood as well as in the window's cut.
const famSq = () => (document.documentElement.dataset.famSq || '').split(' ').filter(Boolean).sort();
let SQ = famSq().join(' ');
function bodyAt(hArt, shade) {
  const key = (shade ? 's' : 'f') + W + 'x' + hArt + ':' + SQ;
  let b = bodies.get(key);
  if (!b) {
    if (bodies.size > 64) bodies.clear();   // the fold passes through every height: keep the cache small
    b = rr(W, hArt, bodyR(W, hArt), { band: 's2', E: shade ? 3 : 4, fill: fills.wood(1.05), shadow: 0 }, SQ ? SQ.split(' ') : []);
    b.classList.add('body'); bodies.set(key, b);
  }
  return b;
}

// ---------------------------------------------------------------- the full player
function buildFull() {
  const L = el('div', 'lay full'); L.style.height = a2(HT) + 'px'; L.style.width = a2(W) + 'px';
  F.L = L; F.bodyHost = el('div'); L.append(F.bodyHost); F.bodyHost.append(bodyAt(HT, false));
  F.parts = [];
  const put = (e, x, y, h = 0) => { at(L, e, x, y); F.parts.push({ e, bottom: y + (h || e.offsetHeight || 20) }); return e; };
  // the title strip: Spotify's mark and name, or the app's; pin, fold, close (28 px). The column has room for the mark only.
  F.mark = put(spr(SPOT, { G: '#1ed760', K: '#0b2a14' }, { drop: 'rgba(0,0,0,.5)' }), a2(9), a2(8), 20);
  F.mark.classList.add('at');
  F.lab = put(el('span', 'lab at'), a2(21), a2(10), 22);
  F.lab.hidden = TALL;
  F.fade = put(fadeSlider(), a2(9), a2(7), 24);
  // his own menu: what the picture is, the bars on or off (the one door to them)
  F.more = put(tkey('more', () => { const r = F.more.getBoundingClientRect(); api.menu({ x: r.left, y: r.top, width: r.width, height: r.height }); }), a2(W - (TALL ? 59 : 75)), a2(5), 30);
  F.more.title = 'Picture and bars';
  F.pin = put(tkey('pin', () => api.pin(), {}), a2(W - (TALL ? 43 : 59)), a2(5), 30);
  F.pin.title = 'Pin on top (every pop-out follows)';
  F.pin.addEventListener('pointerenter', () => showFade(true));
  // the fold only where there is a strip to fold to (not as a column)
  if (!TALL) { F.fold = put(tkey('shade', () => api.shade()), a2(W - 43), a2(5), 30); F.fold.title = 'Fold to the strip (or double-click)'; }
  F.close = put(tkey('close', () => api.close()), a2(W - 27), a2(5), 30); F.close.title = 'Close';
  // the one picture in its sunken frame: 2 px a scene pixel, 4 px in a tall enough column
  const big = TALL && HT >= 192, R = big ? 72 : 38, px = big ? 136 : 68;
  const rx = TALL ? Math.round((W - R) / 2) : 8;
  F.picFrame = put(rr(R, R, big ? 10 : 6, { band: 'recess', fill: fills.flat('#1a100a'), shadow: 0 }), a2(rx), a2(21), a2(R)); F.picFrame.classList.add('at');
  const pic = el('div', 'pic'); F.pic = put(pic, a2(rx + 2), a2(23), px);
  pic.style.width = pic.style.height = px + 'px';
  F.cov = el('canvas', 'cov'); F.cov.dataset.px = String(px); F.scn = el('canvas', 'scn'); F.scn.width = S.SW; F.scn.height = S.SH;
  for (const c of [F.cov, F.scn]) { c.style.width = c.style.height = px + 'px'; }
  pic.append(F.cov, F.scn);
  drawCover(F.cov, coverImg);
  // the amber screen. Free or wide: time + bars | the song. A column: time + bars over the scrolling song.
  const LX = TALL ? 8 : 50, LY = TALL ? 21 + R + 5 : 21, lw = W - LX - 8, lh = TALL ? 30 : 38, div = TALL ? -1 : 61;
  F.lcdFrame = put(rr(lw, lh, 7, { band: 'recess', shadow: 0, fill: (x, y) => (x === div && y > 4 && y < lh - 5 ? '#2c1a0e' : y % 2 ? mix('#1c110a', '#120a05', y / lh) : mix('#20140b', '#150c06', y / lh)) }), a2(LX), a2(LY), a2(lh)); F.lcdFrame.classList.add('at');
  const lcd = el('div', 'lcd'); F.lcd = put(lcd, a2(LX + 2), a2(LY + 2), a2(lh - 4));
  const lcdW = a2(lw - 4);
  lcd.style.width = lcdW + 'px'; lcd.style.height = a2(lh - 4) + 'px';
  F.nb = TALL ? 10 : 14; F.bh = 10;
  F.time = at(lcd, el('span', 'time', '0:00'), TALL ? 6 : 12, TALL ? 2 : 6);
  F.bars = at(lcd, el('canvas'), TALL ? lcdW - 58 - 6 : 12, TALL ? 10 : 44);
  if (TALL) {
    F.pane = at(lcd, el('div', 'pane'), 2, 32, { width: lcdW - 4 + 'px', height: '20px' });
    F.scroll = at(F.pane, el('span', 'scroll'), 0, 0, { fontSize: '19px' });
    F.sub = el('span'); F.tags = el('span');
  } else {
    F.pane = at(lcd, el('div', 'pane'), 124, 6, { width: lcdW - 130 + 'px', height: '24px' });
    F.scroll = at(F.pane, el('span', 'scroll'), 0, 0);
    F.sub = at(lcd, el('span', 'sub'), 128, 30, { width: lcdW - 134 + 'px' });
    F.tags = at(lcd, el('span', 'tags'), 128, 52);
  }
  lcd.append(el('div', 'scan'));
  // the seek: the gold pill, an 18 px bead, the times (Figtree bold, readable). A column puts the times above the bar.
  const yb = TALL ? HT - 66 : 0;
  const sx = TALL ? 8 : 30, sw = TALL ? W - 16 : W - sx - 30, sy = TALL ? yb + 8 : 66;
  F.sw = sw; F.sx = sx;
  F.tPos = put(el('span', 'tm'), a2(8), TALL ? a2(yb) : a2(66) - 1, 14);
  F.seek = put(pillCanvas(sw, 6, 0, GOLD), a2(sx), a2(sy), 12); F.seek.classList.add('at');
  F.seekGrab = put(el('div', 'grab'), a2(sx) - 8, a2(sy - 4), 26);
  F.seekGrab.style.width = a2(sw) + 16 + 'px'; F.seekGrab.style.height = '26px';
  F.seekBead = put(bead(GOLDK), a2(sx - 4), a2(sy - 2), 20); F.seekBead.classList.add('bead', 'seekb');
  F.tLen = put(el('span', 'tm'), a2(W - 26), TALL ? a2(yb) : a2(66) - 1, 14);
  // the keys, 38 px tall
  const ky = TALL ? yb + 17 : 78, kx = TALL ? [7, 34, 67] : [8, 38, 74];
  F.prev = put(makeKey(26, 19, () => api.cmd('prev')), a2(kx[0]), a2(ky), a2(20)); F.prev.draw('prev'); F.prev.title = 'Previous';
  F.play = put(makeKey(32, 19, () => api.cmd('toggle')), a2(kx[1]), a2(ky), a2(20)); F.play.title = 'Play / pause';
  F.next = put(makeKey(26, 19, () => api.cmd('next')), a2(kx[2]), a2(ky), a2(20)); F.next.draw('next'); F.next.title = 'Next';
  const vy = TALL ? yb + 44 : 84, gx = TALL ? 8 : 106, vx = TALL ? 21 : 119, vw = W - vx - 12;
  // centred on the groove (its 9 px glyph sat 2 px low against the 7 px groove, measured 2026-11-01)
  F.volIcon = put(spr(GLYPH.vol, { O: '#d8c8a8' }, { drop: 'rgba(0,0,0,.6)' }), a2(gx), a2(vy) - 2, 20); F.volIcon.classList.add('at');
  F.vx = vx; F.vw = vw;
  F.vol = put(pillCanvas(vw, 7, 0, CREAM), a2(vx), a2(vy), 14); F.vol.classList.add('at', 'volp');   // empty until the volume is known
  F.volGrab = put(el('div', 'grab'), a2(vx) - 8, a2(vy - 4), 26);
  F.volGrab.style.width = a2(vw) + 16 + 'px'; F.volGrab.style.height = '26px'; F.volGrab.title = 'Spotify’s volume';
  F.volBead = put(bead(PLUMK), a2(vx + sliderAt(vw, 0).center - 4), a2(vy - 1), 20); F.volBead.classList.add('bead', 'volb');
  slider(F.seekGrab, (f, phase) => scrub(f, phase));
  slider(F.volGrab, (f, phase) => volume(f, phase));
  buildIdle(L);
  root.append(L);
}

// ---------------------------------------------------------------- the shade strip
function buildShade() {
  const L = el('div', 'lay shade'); L.style.height = a2(SH) + 'px'; L.style.width = a2(W) + 'px'; L.hidden = true;
  Sh.L = L; L.append(bodyAt(SH, true));
  Sh.play = at(L, makeKey(20, 17, () => api.cmd('toggle')), a2(5), a2(4)); Sh.play.title = 'Play / pause';
  Sh.recess = el('div'); at(L, Sh.recess, a2(29), a2(5), { zIndex: 1 });
  const lcd = el('div', 'lcd'); Sh.lcd = at(L, lcd, a2(31), a2(7), { borderRadius: '6px' });
  Sh.pane = at(lcd, el('div', 'pane'), 0, 0);
  Sh.scroll = at(Sh.pane, el('span', 'scroll'), 0, -2, { fontSize: '21px' });
  Sh.time = at(lcd, el('span', 'scroll'), 0, -2, { left: 'auto', right: '0', fontSize: '21px', background: '#1d120a', padding: '0 6px', boxShadow: '-8px 0 6px #1d120a' });
  Sh.line = at(L, el('canvas'), 0, 0, { zIndex: 2 });
  Sh.bars = at(L, el('canvas'), 0, a2(7), { zIndex: 2 });
  Sh.full = at(L, tkey('full', () => api.shade()), a2(W - 40), a2(5)); Sh.full.title = 'Back to full size (or double-click)';
  Sh.pin = at(L, tkey('pin', () => api.pin()), a2(W - 24), a2(5)); Sh.pin.title = 'Pin on top (every pop-out follows)';
  root.append(L);
}
let shadeKey = '';
function layShade() {
  // as wide as the strip allows: the screen takes whatever the player's width adds
  const bars = ui.bars, lw = (bars ? 112 : 132) + Math.max(0, W - 212), lh = 16, LX = 29, key = `${lw}`;
  if (key !== shadeKey) {
    shadeKey = key;
    Sh.recess.replaceChildren(rr(lw, lh, 5, { band: 'recess', shadow: 0, fill: (x, y) => (y % 2 ? '#1a100a' : '#20140b') }));
    Sh.lcd.style.width = a2(lw - 4) + 'px'; Sh.lcd.style.height = a2(lh - 7) + 'px';
    Sh.pane.style.width = a2(lw - 4) - 64 + 'px'; Sh.pane.style.height = a2(lh - 7) + 'px';
    Sh.line.style.left = a2(LX + 4) + 'px'; Sh.line.style.top = a2(5 + lh - 4) + 'px'; Sh.line.dataset.w = String(lw - 8);
    Sh.bars.style.left = a2(LX + lw + 3) + 'px';
  }
  Sh.bars.hidden = !bars;
}

// ---------------------------------------------------------------- the see-through slider (by the pin)
function fadeSlider() {
  const box = el('div', 'fade'); box.style.height = '24px';
  const wA = 44;
  const c = pillCanvas(wA, 7, 1, PLUMS); c.style.position = 'absolute'; c.style.left = '0'; c.style.top = '5px';
  const b = bead(PLUMK); b.style.position = 'absolute'; b.style.top = '3px'; b.classList.add('bead');
  const pct = el('span', '', '100%'); pct.style.cssText = 'position:absolute;left:' + (a2(wA) + 12) + 'px;top:5px';
  const g = el('div', 'grab'); g.style.cssText = `left:-6px;top:0;width:${a2(wA) + 12}px;height:24px`;
  box.append(c, g, b, pct);
  box.set = (v) => { const f = (v - 0.3) / 0.7; pillCanvas(wA, 7, f, PLUMS, c); b.style.left = a2(sliderAt(wA, f).center - 4) + 'px'; pct.textContent = Math.round(v * 100) + '%'; };
  box.set(1);
  slider(g, (f, phase) => { const v = 0.3 + 0.7 * f; box.set(v); if (phase !== 'start') api.opacity(v); });
  box.addEventListener('pointerleave', () => { if (!sliding) showFade(false); });
  return box;
}
let fadeT = 0;
function showFade(on) {
  if (on && F.fade.classList.contains('tuck')) return;     // no room for it at this size
  clearTimeout(fadeT);
  F.fade.classList.toggle('show', on);
  F.lab.style.visibility = on ? 'hidden' : ''; F.mark.style.visibility = on ? 'hidden' : '';
  if (on) fadeT = setTimeout(() => { if (!F.fade.matches(':hover') && !F.pin.matches(':hover') && !sliding) showFade(false); else showFade(true); }, 2200);
}

// ---------------------------------------------------------------- sliders (seek, volume, see-through): grab anywhere
let sliding = false;
function slider(g, fn) {
  const frac = (e) => { const r = g.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left - 8) / (r.width - 16))); };
  g.addEventListener('pointerdown', (e) => { if (e.button !== 0 || g.classList.contains('off')) return; e.stopPropagation(); cap(g, e.pointerId); sliding = true; fn(frac(e), 'start'); });
  g.addEventListener('pointermove', (e) => { if (sliding && g.hasPointerCapture(e.pointerId)) fn(frac(e), 'move'); });
  const end = (e) => { if (!g.hasPointerCapture(e.pointerId)) return; sliding = false; fn(frac(e), 'end'); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('dblclick', (e) => e.stopPropagation());
}
let scrubbing = null;
function scrub(f, phase) {
  const s = tl.state;
  if (!(s.canSeek && s.duration > 0)) return;
  scrubbing = phase === 'end' ? null : f * s.duration;
  F.seekBead.classList.toggle('hot', phase !== 'end');
  if (phase === 'end') {
    const p = tl.seekTo(f * s.duration, Date.now());
    api.cmd('seek', p);
    F.seekBead.classList.add('settle'); setTimeout(() => F.seekBead.classList.remove('settle'), 320);
  }
  paintTime(true);
}
let volSent = 0, volHold = null;
function volume(f, phase) {
  if (tl.state.volume === null || tl.state.volume === undefined) return;
  paintVol(f);
  // what he set stays on the slider for a moment, so a late update still carrying the old volume does not snap it back
  volHold = { v: f, until: Date.now() + 1500 };
  const now = Date.now();
  if (phase === 'end' || now - volSent > 90) { api.cmd('volume', Math.round(f * 100) / 100); volSent = now; }
}

// ---------------------------------------------------------------- idle (sheet 117 v3, 2026-11-01, his picks)
// No mouse on the player for a while (idleDelay: short when pinned) and it goes idle: the picture takes the whole inside of the
// window and the keys fade. A scene is shown WIDE (scenes-wide.js, 68 x 32 at 6x = exactly the inside, nothing cut
// off); an album cover is shown whole, as tall as the window, with a soft blurred copy of its own colours behind it.
// Kept on: the song and artist, where it plays, the bars, the time and a hairline seek. With lyrics on, the picture
// dims and the timed lines sit over it, the line playing now on its own dark plate. The mouse coming back wakes it.
// Only the free full player goes idle (not the shade strip, a family strip or a column).
const IW = 408, IHT = 192, IN = 8;
const I = {};
let idle = false, idleT = 0, mouseIn = false;
let lyr = { key: '', lines: null, instrumental: false, timed: true, failed: false, done: true }, lyrShown = -2;
const sceneWide = document.createElement('canvas'); sceneWide.width = SW.SW; sceneWide.height = SW.SH;
function buildIdle(L) {
  const box = el('div', 'idle'); I.box = box;
  box.style.cssText = `left:${IN}px;top:${IN}px;width:${IW}px;height:${IHT}px`;
  I.glow = el('canvas', 'iglow'); I.glow.width = IW; I.glow.height = IHT;
  I.scn = el('canvas', 'iscn'); I.scn.width = SW.SW; I.scn.height = 32;
  I.cov = el('canvas', 'icov'); I.cov.width = I.cov.height = 352;
  I.topShade = el('div', 'ishade top'); I.botShade = el('div', 'ishade bot');
  I.dim = el('div', 'idim');
  I.words = el('div', 'iwords');
  I.song = el('div', 'isong'); I.artist = el('div', 'iartist');
  I.where = el('span', 'iwhere');
  I.bars = el('canvas', 'ibars');
  const tail = el('div', 'itail'), times = el('div', 'itimes');
  I.tPos = el('span', 'itm'); I.tLen = el('span', 'itm');
  times.append(I.tPos, I.tLen);
  I.hair = el('div', 'ihair'); I.fill = el('i'); I.hair.append(I.fill);
  tail.append(times, I.hair);
  const head = el('div', 'ihead'); head.append(I.song, I.artist);
  I.words.append(head, tail);
  I.lyr = el('div', 'ilyr');
  I.keys = idleKeys();
  box.append(I.glow, I.scn, I.cov, I.topShade, I.botShade, I.dim, I.words, I.where, I.bars, I.lyr, I.keys);
  // his note (2026-11-01: "sharp edges ... it doesn't fit in there right"): a smooth rounded box laid on pixel wood. Now
  // it is cut the same as the player's amber screen: pixel-stepped corners and the same sunken rim (dark above, a lit lip below).
  const aw = IW / P, ah = IHT / P, mask = rrMask(aw, ah, 6);
  box.style.clipPath = `polygon(${stepPath(mask, aw, ah)})`;
  const ring = rr(aw, ah, 6, { band: 'recess', shadow: 0 }); ring.classList.add('iring'); I.ring = ring;
  box.append(ring);
  I.cov.style.clipPath = `polygon(${stepPath(rrMask(88, 88, 5), 88, 88)})`;   // the cover's corners stepped too, as the small one's are
  L.append(box);
  paintIdleCover();
  if (idle) paintIdle();
}
// Pinned (his rule, 2026-11-01): once idle it STAYS idle under the mouse; only unpinning brings the full player back.
/** A pixel mask's outline as CSS polygon points (screen px), its corners stepped on the art grid. */
function stepPath(mask, w, h) {
  const left = [], right = [];
  for (let y = 0; y < h; y++) {
    let l = 0, r = w - 1;
    while (l < w && !mask[y * w + l]) l++;
    while (r > 0 && !mask[y * w + r]) r--;
    left.push(`${l * P}px ${y * P}px`, `${l * P}px ${(y + 1) * P}px`);
    right.push(`${(r + 1) * P}px ${y * P}px`, `${(r + 1) * P}px ${(y + 1) * P}px`);
  }
  return [...left, ...right.reverse()].join(',');
}
const idleFits = () => (FREE ? O?.mode === 'row' && W >= 160 && HT >= 84 : !TALL && W === 212);
const idleAllowed = () => ui.idle !== false && idleFits() && !shadeShown() && !!tl.state.app && !ui.menu && (!mouseIn || ui.pinned);
function setIdle(on) {
  on = on && idleAllowed();
  if (on === idle) return;
  idle = on;
  document.documentElement.classList.toggle('idling', on);
  if (!on) { clearTimeout(keysT); I.keys?.classList.remove('show'); }
  if (on) { if (FREE) layIdle(); lyrShown = -2; paintIdle(); paintTime(true); }
  wake();
}
function armIdle() {
  clearTimeout(idleT);
  if (mouseIn) return;
  // a slider still held, the mouse off the player: wait again
  idleT = setTimeout(() => (sliding ? armIdle() : setIdle(true)), idleDelay(ui));
}
// The mouse wakes it, unless it is pinned: then resting on it a moment shows the soft keys (back, pause, next, pin)
let keysT = 0;
const mouseOn = () => {
  mouseIn = true; clearTimeout(idleT);
  if (idle && ui.pinned) { clearTimeout(keysT); keysT = setTimeout(() => I.keys?.classList.add('show'), 450); return; }
  setIdle(false);
};
const mouseOff = () => { mouseIn = false; clearTimeout(keysT); I.keys?.classList.remove('show'); armIdle(); };
// Samara Player's window says when the mouse is on it (MouseWatch.swift), as its page is never told it left
if (api.onMouse) api.onMouse((inside) => (inside ? mouseOn() : mouseOff()));
else {
  document.documentElement.addEventListener('mouseenter', mouseOn);
  document.documentElement.addEventListener('mouseleave', mouseOff);
  document.addEventListener('pointermove', () => { if (!mouseIn) mouseOn(); });
}
/** The soft keys over the idle picture while pinned: round, dark, the player's own pixel glyphs; the pin lit. */
function idleKeys() {
  const row = el('div', 'ikeys');
  const key = (glyph, title, fn) => {
    const b = el('button', 'ikey'); b.type = 'button'; b.title = title; b.dataset.k = glyph;
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('dblclick', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
    b.draw = (g) => b.replaceChildren(g === 'pin' ? pin(true) : spr(GLYPH[g], { O: '#fff3d8' }, { drop: 'rgba(0,0,0,.6)' }));
    b.draw(glyph); return b;
  };
  I.kPrev = key('prev', 'Previous', () => api.cmd('prev'));
  I.kPlay = key('pause', 'Play / pause', () => api.cmd('toggle'));
  I.kNext = key('next', 'Next', () => api.cmd('next'));
  I.kPin = key('pin', 'Unpin (the full player comes back)', () => api.pin());
  I.kPin.classList.add('pin');
  row.append(I.kPrev, I.kPlay, I.kNext, I.kPin);
  return row;
}
/** What idle shows: the wide scene, or the cover whole beside its own glow; the words placed to match. */
function paintIdle() {
  if (!I.box) return;
  const sc = isScene(), s = tl.state;
  I.box.classList.toggle('cover', !sc);
  if (sc) drawSceneWide(frame);
  I.song.textContent = s.title || '';
  I.artist.textContent = s.artist || '';
  const d = s.device, app = s.spotify ? 'SPOTIFY' : s.app ? String(s.app).toUpperCase().slice(0, 12) : '';
  I.where.textContent = (d ? d.name.toUpperCase().slice(0, 16) : 'THIS PC') + (app ? '  ·  ' + app : '');
  I.bars.style.display = ui.bars ? '' : 'none';
  paintLyrics(true);
}
function drawSceneWide(f) {
  const g = sceneWide.getContext('2d'), im = g.createImageData(SW.SW, SW.SH), d = im.data;
  SW[ui.picture](f % 8, f, SKATER)((x, y, col) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= SW.SW || y >= SW.SH || !col) return; const i = (y * SW.SW + x) * 4, v = rgb(col); d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = 255; });
  g.putImageData(im, 0, 0);
  const o = I.scn.getContext('2d'); o.clearRect(0, 0, SW.SW, 32); o.drawImage(sceneWide, 0, 1, SW.SW, 32, 0, 0, SW.SW, 32);
}
/** The cover whole (smooth, at 2x for a sharp edge) and its glow: blown up, blurred, darkened. Redrawn when it changes. */
function paintIdleCover() {
  if (!I.cov) return;
  const src = coverImg ?? cover(34, 1), sm = !!coverImg;
  const c = I.cov.getContext('2d'); c.clearRect(0, 0, 352, 352); c.imageSmoothingEnabled = sm; c.imageSmoothingQuality = 'high'; c.drawImage(src, 0, 0, 352, 352);
  const g = I.glow.getContext('2d'); g.clearRect(0, 0, IW, IHT);
  g.filter = 'blur(28px) saturate(1.3)'; g.imageSmoothingEnabled = true; const k = IW * 1.25; g.drawImage(src, (IW - k) / 2, (IHT - k) / 2, k, k);
  g.filter = 'none'; g.fillStyle = 'rgba(8,5,3,.55)'; g.fillRect(0, 0, IW, IHT);
}
/**
 * The lyrics roll (sheet 118 v2, his pick "1: amber", 2026-11-01; his note: "it's just jumping, can it roll into the
 * next lyric ... the box looks kind of AI slop"). Every line sits in one column; when the song reaches the next line
 * the column rolls up on a soft spring so the line being sung sits in the middle, lit amber, the colour of the player's time.
 * The lines either side stay readable and fade out at the edges. A seek (or a fresh song) moves it at once, no long roll.
 */
// the column rolls so the sung line's own middle sits in the window's middle: rows can be one or two lines tall
let LYR_MID = (IHT - 28) / 2;
let lyrBuilt = '';
function paintLyrics(force = false) {
  if (!I.lyr) return;
  const on = !!ui.lyrics;
  I.box.classList.toggle('lyr', on);
  if (!on) { I.lyr.replaceChildren(); lyrShown = -2; lyrBuilt = ''; return; }
  const lines = lyr.lines;
  if (!lines?.length) {
    const msg = !lyr.done ? 'Finding the words…' : lyr.failed ? 'The lyrics site is busy, trying again…' : lyr.instrumental ? 'Instrumental' : 'No lyrics for this one';
    if (lyrBuilt !== 'q' + msg) { lyrBuilt = 'q' + msg; I.lyr.replaceChildren(el('span', 'quiet', msg)); }
    lyrShown = -2; return;
  }
  if (lyrBuilt !== 'k' + lyr.key) {
    lyrBuilt = 'k' + lyr.key;
    I.track = el('div', 'track');
    I.lns = lines.map((l) => { const d = el('div', 'ln' + (l.text ? '' : ' gap'), l.text || '♪ ♪ ♪'); I.track.append(d); return d; });
    I.lyr.replaceChildren(I.track);
    lyrShown = -2; force = true;
  }
  const pos = scrubbing ?? tl.shown(Date.now());
  let at = -1;
  for (let lo = 0, hi = lines.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (lines[m].t <= pos + 0.15) { at = m; lo = m + 1; } else hi = m - 1; }
  if (at === lyrShown && !force) return;
  const jump = lyrShown === -2 || Math.abs(at - lyrShown) > 3;
  for (const k of [lyrShown - 1, lyrShown, lyrShown + 1]) if (I.lns[k]) I.lns[k].classList.remove('on', 'near');
  lyrShown = at;
  if (I.lns[at]) I.lns[at].classList.add('on');
  for (const k of [at - 1, at + 1]) if (I.lns[k]) I.lns[k].classList.add('near');
  I.track.classList.toggle('now', jump);
  const row = I.lns[Math.max(0, at)];
  I.track.style.transform = `translateY(${Math.round(LYR_MID - (row ? row.offsetTop + row.offsetHeight / 2 : 0))}px)`;
  if (jump) { void I.track.offsetWidth; I.track.classList.remove('now'); }
}

// ---------------------------------------------------------------- painting what changed
/** The picture and the bars, as chosen in the menu: a scene cross-fades in over the cover (and back out to it). */
function paintMode() {
  const sc = isScene();
  F.pic.classList.toggle('scene', sc);
  F.pic.title = sc ? pictureName(ui.picture) : '';
  F.pic.dataset.picture = ui.picture;
  if (sc) drawScene(F.scn, ui.picture, frame % 8, frame);
  F.bars.style.display = ui.bars ? '' : 'none';
  F.time.classList.toggle('big', !ui.bars);
  F.time.style.top = ui.bars ? '6px' : '14px';
  if (FREE) place();
  if (ui.bars) drawBars(F.bars, new Array(F.nb).fill(0.08), new Array(F.nb).fill(0.12), { h: F.bh });
  F.more.draw('more', !!ui.menu);
  layShade();
  if (ui.menu) setIdle(false); else armIdle();
  if (idle) paintIdle();
  wake();
}
function paintSong() {
  const s = tl.state, has = !!s.app;
  const spot = has && s.spotify;
  F.mark.style.display = spot ? '' : 'none';
  F.lab.style.left = a2(spot ? 21 : 9) + 'px'; F.labX = spot ? 21 : 9;
  F.lab.innerHTML = '';
  const b = el('b', '', spot ? 'SPOTIFY' : has ? String(s.app).toUpperCase().slice(0, 16) : 'MUSIC');
  F.lab.append(b, document.createTextNode(has ? '' : '  ·  NOTHING PLAYING'));
  const words = has ? [s.title, s.artist].filter(Boolean).join('  ·  ').toUpperCase() : 'NOTHING PLAYING';
  for (const sc of [F.scroll, Sh.scroll]) { sc.textContent = words; sc.dataset.w = '0'; }
  F.sub.textContent = has ? (s.album || s.artist || '') : 'Play something in Spotify';
  if (note) paintNote();
  marqueeT0 = performance.now();
  if (I.box) paintIdle();
  if (!has) setIdle(false); else armIdle();
  paintStatus();
}
function paintStatus() {
  const s = tl.state, playing = tl.playing;
  F.play.draw(playing ? 'pause' : 'play', { ink: '#8a3e1c' });
  Sh.play.draw(playing ? 'pause7' : 'play7', { ink: '#8a3e1c', r: 6 });
  I.kPlay?.draw(playing ? 'pause' : 'play');
  F.tags.innerHTML = '';
  const i = el('i', '', !s.app ? 'IDLE' : playing ? 'PLAYING' : s.status === 'paused' ? 'PAUSED' : s.status.toUpperCase());
  F.tags.append(i);
  const seekOk = s.canSeek && s.duration > 0;
  F.seekGrab.classList.toggle('off', !seekOk); F.seekBead.classList.toggle('dim', !seekOk);
  F.seekGrab.title = seekOk ? 'Grab and drag to move in the song' : '';
  const volOk = s.volume !== null && s.volume !== undefined;
  F.volGrab.classList.toggle('off', !volOk); F.volBead.classList.toggle('dim', !volOk);
  F.volGrab.title = volOk ? (s.device ? s.device.name + '’s volume' : 'Spotify’s volume') : '';
  // the knob and the fill always from the same number: the real volume, what he just set, or 0 while it is not known
  if (!sliding) paintVol(volOk ? (volHold && Date.now() < volHold.until ? volHold.v : s.volume) : 0);
  paintDevice();
  paintTime(true);
  wake();
}
function paintVol(f) {
  const at = sliderAt(F.vw, f);
  if (F.vol.dataset.fw !== String(at.fill)) pillCanvas(F.vw, 7, f, CREAM, F.vol);
  F.volBead.style.left = a2(F.vx + at.center - 4) + 'px';
  F.volBead.dataset.v = String(Math.round((Number(f) || 0) * 100));
}
// Spotify Connect (2026-10-22): which device it is playing on when that is not this PC ("iPhone", "Kitchen speaker"),
// a pixel icon and the name on the screen's status line; and one plain line when Spotify cannot be reached.
const DEV = {
  phone: ['OOOO', 'O..O', 'O..O', 'O..O', 'OOOO', 'OOOO'],
  computer: ['.OOOOO.', '.O...O.', '.O...O.', '.OOOOO.', 'OOOOOOO'],
  speaker: ['OOOOO', 'OO.OO', 'O...O', 'O.O.O', 'O...O', 'OOOOO'],
  tv: ['OOOOOOO', 'O.....O', 'O.....O', 'OOOOOOO', '..O.O..', '.OOOOO.'],
  car: ['..OOO..', '.O...O.', 'OOOOOOO', 'OOOOOOO', '.O...O.'],
  other: ['..OOO', '..O.O', '..O..', 'OOO..', 'OOO..', '.O...'],
};
let note = null;
function paintDevice() {
  const d = tl.state.app ? tl.state.device : null;
  F.tags.querySelector('.dev')?.remove();
  if (d) {
    const chip = el('span', 'dev'); chip.title = 'Playing on ' + d.name;
    chip.dataset.kind = d.kind;
    const ic = spr(DEV[d.kind] ?? DEV.other, { O: '#ffc43c' }); ic.classList.add('devic');
    chip.append(ic, el('b', '', d.name.toUpperCase().slice(0, 18)));
    F.tags.append(chip);
  }
  F.lcd.dataset.device = d ? d.name : '';
}
function paintNote() {
  F.sub.classList.toggle('note', !!note);
  if (note) F.sub.textContent = note;
  F.lcd.dataset.note = note ?? '';
  F.lcd.title = note ?? '';
}
let lastTime = '', lastPx = -1;
function paintTime(force = false) {
  const s = tl.state, now = Date.now();
  const pos = scrubbing ?? tl.shown(now), dur = s.duration;
  const t = fmtTime(pos);
  if (t !== lastTime || force) { lastTime = t; F.time.textContent = t; Sh.time.textContent = t; F.tPos.textContent = t; F.tLen.textContent = dur > 0 ? fmtTime(dur) : '-:--'; if (I.tPos) { I.tPos.textContent = t; I.tLen.textContent = F.tLen.textContent; } }
  if (I.fill && idle) I.fill.style.width = (dur > 0 ? Math.min(1, pos / dur) * 100 : 0).toFixed(2) + '%';
  if (idle) paintLyrics();
  const f = dur > 0 ? Math.min(1, pos / dur) : 0;
  if (FREE && F.line) F.line.style.width = Math.max(0, Math.round((F.lineW || 0) * f)) + 'px';
  const px = sliderAt(F.sw, f).center;
  if (px !== lastPx || force) {
    lastPx = px;
    pillCanvas(F.sw, 6, f, GOLD, F.seek);
    F.seekBead.style.left = a2(F.sx + px - 4) + 'px';
    const lw = Number(Sh.line.dataset.w) || 104;
    Sh.line.width = lw; Sh.line.height = 1; Sh.line.style.width = a2(lw) + 'px'; Sh.line.style.height = a2(1) + 'px';
    const g = Sh.line.getContext('2d'); const fx = Math.round(lw * f);
    g.fillStyle = '#3a2414'; g.fillRect(0, 0, lw, 1); g.fillStyle = '#ffc43c'; g.fillRect(0, 0, fx, 1);
  }
}

// ---------------------------------------------------------------- the clock: ticks only while something moves
let frame = 0, timer = 0, marqueeT0 = performance.now(), lastScene = 0, lastBars = 0, lastClock = 0, barT = 0;
const isAwake = () => awake && document.visibilityState === 'visible';
function needs() {
  if (!isAwake()) return 0;
  let ms = 0;
  const want = (n) => { ms = ms ? Math.min(ms, n) : n; };
  if (tl.playing || scrubbing !== null) want(100);
  if (isScene() && !shadeShown()) want(100);
  if (idle && ui.lyrics) want(100);
  if (ui.bars && tl.playing) want(33);
  if (marqueeLive()) want(60);
  return ms;
}
function marqueeLive() {
  const sc = shadeShown() ? Sh.scroll : F.scroll, pane = shadeShown() ? Sh.pane : F.pane;
  return sc.offsetWidth > pane.clientWidth;
}
function wake() { if (!timer && needs()) timer = setTimeout(tick, 0); }
function tick() {
  timer = 0;
  if (!isAwake()) return;
  const now = performance.now();
  // the time and the bead, smoothly between the brain's updates
  if (now - lastClock >= 95) { lastClock = now; paintTime(); }
  // the marquee: whole pixels, a soft fade at the pane's edges (CSS mask)
  const sc = shadeShown() ? Sh.scroll : F.scroll, pane = shadeShown() ? Sh.pane : F.pane;
  const tw = sc.offsetWidth, bw = pane.clientWidth;
  if (tw > bw) {
    const off = marqueeOffset(now - marqueeT0, tw, bw);
    const lap = tw + 36;
    // the title comes round again behind itself. Only what changed is written: the same words written again made WebKit
    // lay the title out afresh 30 times a second (2026-12-30)
    let again = sc.nextSibling;
    if (!again?.classList?.contains('again')) { again = el('span', 'scroll again'); again.style.cssText = sc.style.cssText; sc.after(again); }
    if (again.textContent !== sc.textContent) again.textContent = sc.textContent;
    const at = `translateX(${-off}px)`, next = `translateX(${lap - off}px)`;
    if (sc.style.transform !== at) sc.style.transform = at;
    if (again.style.transform !== next) again.style.transform = next;
    if (again.style.top !== sc.style.top) again.style.top = sc.style.top;
    if (again.style.fontSize !== sc.style.fontSize) again.style.fontSize = sc.style.fontSize;
  } else { sc.style.transform = ''; if (sc.nextSibling?.classList?.contains('again')) sc.nextSibling.remove(); }
  // the bars, 30 fps, only while playing and on (the screen and the shade alike)
  if (ui.bars && tl.playing && now - lastBars >= 30) {
    const dt = lastBars ? Math.min(0.1, (now - lastBars) / 1000) : 0.03; lastBars = now; barT += dt;
    const lv = barLevels(barT, Math.max(14, F.nb));
    if (FREE && O?.bars) { const l6 = [lv[0], lv[2], lv[4], lv[6], lv[9], lv[12]]; drawBars(F.sbars, l6, peaks6.step(l6, dt), { h: 12 }); }
    if (!shadeShown()) { const l = lv.slice(0, F.nb); const pk = peaks.step(l, dt); if (!F.bars.classList.contains('tuck')) drawBars(F.bars, l, pk, { h: F.bh }); if (idle) drawBars(I.bars, l.slice(0, 10), pk.slice(0, 10)); }
    else { const l6 = [lv[0], lv[2], lv[4], lv[6], lv[9], lv[12]]; drawBars(Sh.bars, l6, peaks6.step(l6, dt), { h: 12 }); }
  }
  // the scene, 10 fps
  if (isScene() && !shadeShown() && now - lastScene >= 100) { lastScene = now; frame++; if (idle) drawSceneWide(frame); else drawScene(F.scn, ui.picture, frame % 8, frame); }
  const ms = needs();
  if (ms) timer = setTimeout(tick, Math.max(16, ms - ((performance.now() - now) | 0)));
}
document.addEventListener('visibilitychange', () => { if (isAwake()) { lastBars = 0; wake(); } });

// ---------------------------------------------------------------- folding and reshaping
// The fold: the main process springs the window's height; the body is redrawn at each height and what no longer fits is
// tucked away, the strip taking over at the end. The shapes (family part 2): the family holds the panel (.mp) at
// --fam-w x --fam-h and says data-fam-shape; the player is rebuilt at that size. A column never folds.
const shadeShown = () => !!Sh.L && !Sh.L.hidden;
function shapeNow() {
  const h = document.documentElement, cs = getComputedStyle(h);
  const shape = h.dataset.famShape, fw = parseFloat(cs.getPropertyValue('--fam-w')), fh = parseFloat(cs.getPropertyValue('--fam-h'));
  if (shape === 'tall' && fw > 0) return { W: Math.round(fw / P), HT: Math.max(160, Math.round((fh > 0 ? fh : window.innerHeight) / P)), TALL: true };
  if (shape === 'wide' && fw > 0) return { W: Math.max(212, Math.round(fw / P)), HT: H, TALL: false };
  return { W: 212, HT: H, TALL: false };
}
function reshape() {
  const n = shapeNow(), sq = famSq().join(' ');
  if (n.W === W && n.HT === HT && n.TALL === TALL && sq === SQ) return false;
  W = n.W; HT = n.HT; TALL = n.TALL; SQ = sq;
  F.L?.remove(); Sh.L?.remove(); shadeKey = ''; lastPx = -1;
  buildFull(); buildShade();
  layShade(); paintMode(); paintSong(); paintStatus();
  F.pin.draw('pin', ui.pinned); Sh.pin.draw('pin', ui.pinned); F.fade.set(ui.opacity);
  return true;
}
function fit() {
  if (!F.L) return;                // not built yet: the build fits itself
  if (FREE) { place(); if (idle && !idleAllowed()) setIdle(false); wake(); return; }
  reshape();
  const h = window.innerHeight;
  const shadeNow = !TALL && ui.shade && h <= SHADE_PX + 4;
  F.L.hidden = shadeNow; Sh.L.hidden = !shadeNow;
  if (!shadeNow) {
    const hArt = TALL ? HT : Math.max(SH, Math.min(H, Math.round(h / P)));
    const b = bodyAt(hArt, false);
    if (F.bodyHost.firstChild !== b) F.bodyHost.replaceChildren(b);
    F.L.style.height = a2(hArt) + 'px';
    for (const p of F.parts) p.e.style.visibility = !TALL && p.bottom > h - 6 && hArt < H ? 'hidden' : (p.e === F.mark || p.e === F.lab) && F.fade.classList.contains('show') ? 'hidden' : '';
  }
  if (idle && !idleAllowed()) setIdle(false);
  wake();
}
window.addEventListener('resize', fit);
window.addEventListener('famshape', fit);
// joined or freed: the wood's square corners follow (the preload sets data-fam-sq)
new MutationObserver(() => { if (famSq().join(' ') !== SQ) fit(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-fam-sq'] });

// ---------------------------------------------------------------- any size (sheet 127)
// The parts are the full player's own; here they are only moved, shown or put away, for whatever size the window is.
// Letters and keys never change size. The strip is just the lowest size, so the old one (Sh) stays hidden.
const SETS = { normal: [26, 32, 26, 19], compact: [22, 28, 22, 19], small: [18, 22, 18, 17], strip: [0, 20, 0, 17] };
const sets = {};
let freeKind = '', gliding = false;
const STILL = matchMedia('(prefers-reduced-motion:reduce)');
const bareMenu = (k) => { const r = k.getBoundingClientRect(); api.menu({ x: r.left, y: r.top, width: r.width, height: r.height }); };
function buildFree() {
  document.documentElement.classList.add('free');
  warm();
  F.coat = el('canvas', 'coat'); F.L.prepend(F.coat);
  Sh.L.hidden = true;
  F.bodyHost.hidden = true; F.picFrame.remove(); F.lcdFrame.remove();
  // the keys come in four sizes; each set is made once
  for (const k of [F.prev, F.play, F.next]) k.remove();
  for (const [name, w] of Object.entries(SETS)) {
    sets[name] = {};
    [['prev', 'Previous'], ['play', 'Play / pause'], ['next', 'Next']].forEach(([id, title], i) => {
      if (!w[i]) return;
      const k = makeKey(w[i], w[3], () => api.cmd(id === 'play' ? 'toggle' : id));
      k.title = title; k.draw(id); sets[name][id] = k; F.L.append(k);
    });
  }
  // no room for the small keys: resting on the picture brings the menu's, and play when it has no key of its own
  F.hPlay = makeKey(20, 14, () => api.cmd('toggle'), 'soft'); F.hPlay.title = 'Play / pause';
  F.hMore = tkey('more', () => bareMenu(F.hMore)); F.hMore.classList.add('soft'); F.hMore.title = 'Menu';
  F.unfold = tkey('full', () => api.shade()); F.unfold.title = 'Back to full size (or double-click)';
  F.line = el('i', 'songline'); F.lcd.append(F.line);
  F.sbars = el('canvas'); F.sbars.style.position = 'absolute';
  F.L.append(F.hPlay, F.hMore, F.unfold, F.sbars);
  F.play = { draw: (g, o) => { for (const n in sets) sets[n].play.draw(g, o); F.hPlay.draw(g, o); } };
  for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) root.append(edgeGrip(edge));
}
/** An edge or corner: the window itself follows the mouse (Player.swift), the opposite side stays where it is. */
function edgeGrip(edge) {
  const g = el('div', 'edge ' + edge);
  g.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.stopPropagation(); cap(g, e.pointerId); api.resize(edge); });
  g.addEventListener('dblclick', (e) => e.stopPropagation());
  return g;
}
// Pulled by its left or top (Player.swift startPull): the window is all the room there is, and the player is sized in it
// here, by the corner that stays put. Said back once it is drawn.
let room = null, roomDue = 0, roomN = 0;
function onRoom(m) {
  if (!m || typeof m !== 'object') return;
  room = m.w > 0 && m.h > 0 ? m : null; roomN = m.n;
  if (roomDue) return;
  let tries = 0;
  const go = () => {
    // the window's own change gets here a little after the word of it
    if ((Math.abs(window.innerWidth - rm().vw) > 1 || Math.abs(window.innerHeight - rm().vh) > 1) && tries++ < 20) { roomDue = requestAnimationFrame(go); return; }
    roomDue = 0;
    const s = root.style, r = room, n = roomN;
    s.position = r ? 'absolute' : ''; s.width = r ? r.w + 'px' : ''; s.height = r ? r.h + 'px' : ''; s.left = r?.right ? 'auto' : ''; s.right = r?.right ? '0' : ''; s.top = r?.bottom ? 'auto' : ''; s.bottom = r?.bottom ? '0' : '';
    fit();
    requestAnimationFrame(() => requestAnimationFrame(() => api.roomed(n)));
  };
  let last = m; const rm = () => (room ?? last);
  roomDue = requestAnimationFrame(go);
}
/** Shown at r (art pixels, moved by dx, dy screen pixels), or put away. */
function set(e, r, dx = 0, dy = 0) {
  const was = e.at, x = r ? a2(r.x) + dx : 0, y = r ? a2(r.y) + dy : 0;
  e.classList.toggle('tuck', !r); e.at = r ? { x, y } : null;
  if (!r) return;
  e.style.left = x + 'px'; e.style.top = y + 'px';
  if (!gliding || e.classList.contains('soft')) return;
  // over its live place, so it still keeps up with the mouse while it glides
  if (!was) e.animate([{ opacity: 0 }, { opacity: getComputedStyle(e).opacity }], { duration: 160, easing: 'ease-out' });
  else if (was.x !== x || was.y !== y) e.animate([{ translate: `${was.x - x}px ${was.y - y}px` }, { translate: '0px 0px' }], { duration: 220, easing: 'cubic-bezier(.32,.72,0,1)' });
}
const px = (e, w, h) => { e.style.width = w + 'px'; e.style.height = h + 'px'; };
let picCut = 0;
function place() {
  if (!F.coat) return;
  W = Math.max(40, Math.round((room?.w ?? window.innerWidth) / P)); HT = Math.max(26, Math.round((room?.h ?? window.innerHeight) / P));
  if (W < 100 && HT < 40) HT = 40;
  const o = O = layout(W, HT, ui.bars), k = o.keys, s = o.seek, v = o.vol;
  // when a part comes or goes the others glide to their new places; while only the size changes they keep up at once
  const kind = [o.mode, k?.set, k?.list.length, o.lcd?.kind, !!o.title, !!s, !!v].join();
  gliding = !!freeKind && kind !== freeKind && !STILL.matches;
  freeKind = kind;
  px(F.L, a2(W), a2(HT));
  paintCoat(F.coat, o, W, HT);
  const small = Object.fromEntries([...(o.title?.keys ?? []), ...(o.tkeys ?? [])].map((q) => [q.id, q]));
  set(F.more, small.more); set(F.pin, small.pin); set(F.fold, small.shade); set(F.close, small.close); set(F.unfold, small.full);
  set(F.mark, o.title && { x: 9, y: 8 }); set(F.lab, o.title?.label && { x: F.labX ?? 21, y: 10 }); set(F.fade, o.title && W >= 154 && { x: 9, y: 7 });
  if (F.fade.classList.contains('show') && F.fade.classList.contains('tuck')) showFade(false);
  for (const n in sets) for (const id in sets[n]) set(sets[n][id], n === k?.set && k.list.find((q) => q.id === id));
  const bare = !!o.pic && !o.title;
  root.classList.toggle('bare', bare);
  set(F.hMore, bare && { x: o.pic.x + o.pic.w - 14, y: o.pic.y });
  set(F.hPlay, bare && !k && { x: o.pic.x + Math.round((o.pic.w - 20) / 2), y: o.pic.y + o.pic.h - 16 });
  set(F.pic, o.pic && { x: o.pic.x + 2, y: o.pic.y + 2 });
  if (o.pic && picCut !== o.pic.w) {
    const n = picCut = o.pic.w, c = n - 4, d = a2(c);
    px(F.pic, d, d); F.pic.style.clipPath = `polygon(${stepPath(rrMask(c, c, 4), c, c)})`;
    px(F.cov, d, d); F.cov.dataset.px = String(d); drawCover(F.cov, coverImg);
    // a scene keeps whole pixels: the next size up, its edges out of sight
    const q = S.SW * Math.ceil(d / S.SW); px(F.scn, q, q); F.scn.style.left = F.scn.style.top = Math.round((d - q) / 2) + 'px';
  }
  placeLcd(o.lcd);
  // a title that fits now stands still, even with the clock stopped
  if (F.scroll.offsetWidth <= F.pane.clientWidth) { F.scroll.style.transform = ''; if (F.scroll.nextSibling?.classList?.contains('again')) F.scroll.nextSibling.remove(); }
  set(F.sbars, o.bars);
  set(F.seek, s); set(F.seekGrab, s, -8, -8); set(F.seekBead, s, -8, -4);
  if (s) { F.sx = s.x; F.sw = s.w; px(F.seekGrab, a2(s.w) + 16, 26); }
  const side = s?.times === 'sides', dy = side ? -1 : 0;
  set(F.tPos, s?.times && (side ? { x: 8, y: s.y } : { x: s.x, y: s.ty }), 0, dy); set(F.tLen, s?.times && (side ? { x: W - 26, y: s.y } : { x: s.x + s.w, y: s.ty }), 0, dy);
  F.tLen.classList.toggle('right', s?.times === 'above');
  set(F.volIcon, v && { x: v.icon, y: v.y }, 0, -2); set(F.vol, v); set(F.volGrab, v, -8, -8); set(F.volBead, v, -8, -2);
  if (v) { F.vx = v.x; F.vw = v.w; px(F.volGrab, a2(v.w) + 16, 26); F.vol.dataset.fw = ''; paintVol(Number(F.volBead.dataset.v || 0) / 100); }
  if (idle) layIdle();
  paintTime(true);
}
/** The amber screen: time and bars beside the song, or over it, or one line; with room, the bars run the whole width. */
function placeLcd(l) {
  set(F.lcd, l, 4, 4);
  if (!l) return;
  const w = a2(l.w - 4), h = a2(l.h - 4), two = l.kind === 'two', line = l.kind === 'line', tight = l.kind === 'stack' && w < 106, st = F.time.style;
  px(F.lcd, w, h);
  const deep = two && h >= 112, bigTime = two && !deep && !ui.bars && h >= 60;
  F.time.classList.toggle('big', bigTime); F.time.classList.toggle('tuck', line && w < 150);
  st.fontSize = bigTime ? '' : line ? '17px' : tight ? '24px' : '32px';
  st.left = line ? 'auto' : (two ? 12 : 6) + 'px'; st.right = line ? '4px' : 'auto';
  st.top = line ? Math.round((h - 17) / 2) + 'px' : bigTime ? '14px' : two || tight ? '6px' : '2px';
  const p = F.pane.style;
  p.left = (two ? 124 : 2) + 'px'; p.top = (two ? 6 : line ? Math.round((h - 22) / 2) : h - 23) + 'px';
  px(F.pane, two ? w - 130 : line ? w - (w < 150 ? 6 : 52) : w - 4, line ? 22 : 24);
  F.scroll.style.fontSize = l.kind === 'stack' ? '19px' : '22px';
  F.sub.classList.toggle('tuck', !two); F.sub.style.width = w - 134 + 'px';
  F.tags.classList.toggle('tuck', !two || h < 64);
  F.line.classList.toggle('tuck', !l.line || line); F.lineW = w - 16;
  let b = null;
  if (deep) b = { n: Math.floor((w / 2 - 11) / 3), x: 12, y: 76, h: Math.floor((h - 82) / 2) };
  else if (two) b = h >= 66 ? { n: 14, x: 12, y: 44, h: Math.min(13, Math.floor((h - 48) / 2)) } : null;
  else if (!line && h >= 76) { const n = Math.floor((w / 2 - 6) / 3); b = { n, x: Math.round((w - (n * 3 - 1) * 2) / 4) * 2, y: 38, h: Math.floor((h - 64) / 2) }; }
  else if (!line && w >= 134) b = { n: 10, x: w - 64, y: 10, h: 10 };
  F.bars.classList.toggle('tuck', !b);
  if (b) { const was = F.nb * 1000 + F.bh; F.nb = b.n; F.bh = b.h; F.bars.style.left = b.x + 'px'; F.bars.style.top = b.y + 'px'; if (was !== b.n * 1000 + b.h && ui.bars) { const lv = barLevels(barT, Math.max(14, b.n)).slice(0, b.n).map((q) => (tl.playing ? q : 0.08)); drawBars(F.bars, lv, lv, { h: b.h }); } }
  if (O.bars && ui.bars && !tl.playing) drawBars(F.sbars, new Array(6).fill(0.08), new Array(6).fill(0.12), { h: 12 });
}
/** Idle at this size: the picture fills the inside, the words stand beside the cover. */
function layIdle() {
  const w = a2(W) - IN * 2, h = a2(HT) - IN * 2, key = w + 'x' + h;
  if (I.laid === key) return;
  I.laid = key;
  const c = Math.min(h - 16, Math.floor(w * 0.45 / 2) * 2), k = Math.ceil(Math.max(w / SW.SW, h / 32)), st = I.box.style;
  px(I.box, w, h);
  st.setProperty('--iw', w + 'px'); st.setProperty('--ih', h + 'px'); st.setProperty('--ic', c + 'px'); st.setProperty('--ict', Math.round((h - c) / 2) + 'px');
  st.setProperty('--sw', SW.SW * k + 'px'); st.setProperty('--sh', 32 * k + 'px'); st.setProperty('--sx', Math.round((w - SW.SW * k) / 2) + 'px'); st.setProperty('--sy', Math.round((h - 32 * k) / 2) + 'px');
  st.clipPath = `polygon(${stepPath(rrMask(w / P, h / P, 6), w / P, h / P)})`;
  I.cov.style.clipPath = `polygon(${stepPath(rrMask(c / P, c / P, 5), c / P, c / P)})`;
  paintRing(I.ring, w / P, h / P);
  LYR_MID = (h - 28) / 2; lyrShown = -2;
}

// ---------------------------------------------------------------- dragging and the double-click fold
let press = null;
root.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  press = { x: e.screenX, y: e.screenY, id: e.pointerId, moving: false };
  cap(root, e.pointerId);
});
root.addEventListener('pointermove', (e) => {
  if (!press || e.pointerId !== press.id) return;
  const dx = e.screenX - press.x, dy = e.screenY - press.y;
  if (!press.moving && Math.hypot(dx, dy) < 4) return;
  if (!press.moving) { press.moving = true; api.drag({ phase: 'start' }); }
  api.drag({ phase: 'move', dx, dy });
});
const letGo = (e) => {
  if (!press || e.pointerId !== press.id) return;
  if (press.moving) api.drag({ phase: e.type === 'pointercancel' ? 'cancel' : 'end', dx: e.screenX - press.x, dy: e.screenY - press.y });
  press = null;
};
root.addEventListener('pointerup', letGo); root.addEventListener('pointercancel', letGo);
root.addEventListener('dblclick', () => { if (!TALL) api.shade(); });

// ---------------------------------------------------------------- the main process (heard once the player is built)
function listen() {
api.onMedia((m) => {
  const what = tl.take(m, Date.now());
  if (m && 'thumb' in m) {
    if (typeof m.thumb === 'string' && m.thumb.startsWith('data:image/')) {
      const img = new Image(); img.onload = () => { coverImg = img; drawCover(F.cov, img); paintIdleCover(); }; img.src = m.thumb;
    } else { coverImg = null; drawCover(F.cov, null); paintIdleCover(); }
  }
  if (what === 'song') paintSong(); else if (what === 'status') paintStatus(); else paintTime();
  wake();
});
api.onLyrics?.((l) => {
  if (!l || typeof l !== 'object') return;
  lyr = { key: String(l.key ?? ''), lines: Array.isArray(l.lines) ? l.lines.filter((x) => x && Number.isFinite(x.t) && typeof x.text === 'string') : null, instrumental: l.instrumental === true, timed: l.timed !== false, failed: l.failed === true, done: l.done !== false };
  paintLyrics(true);
});
api.onUi((u) => {
  if (!u || typeof u !== 'object') return;
  const modeChanged = u.picture !== ui.picture || u.bars !== ui.bars || u.menu !== ui.menu || u.lyrics !== ui.lyrics || u.idle !== ui.idle, shadeChanged = u.shade !== ui.shade;
  const unpinned = ui.pinned && u.pinned === false;
  const pinChanged = typeof u.pinned === 'boolean' && u.pinned !== ui.pinned;
  // WebKit leaves some parts unpainted when only the page's zoom changes: everything is laid out afresh
  if (FREE && u.big !== ui.big) for (const ms of [0, 60, 250]) setTimeout(() => { root.style.display = 'none'; void root.offsetHeight; root.style.display = ''; }, ms);
  ui = { ...ui, ...u };
  F.pin.draw('pin', ui.pinned); Sh.pin.draw('pin', ui.pinned);
  // unpinned while idle: the full player comes back (his rule); it goes idle again the usual way once the mouse leaves
  if (unpinned && idle) { I.keys?.classList.remove('show'); setIdle(false); }
  if (pinChanged) armIdle();   // a wait already running has the other state's length
  F.fade.set(ui.opacity);
  if (modeChanged) paintMode();
  if (shadeChanged) { marqueeT0 = performance.now(); fit(); }
  document.documentElement.classList.toggle('fam-through', !!ui.through);
});
api.onRoom?.(onRoom);
api.onAwake((on) => { awake = on !== false; if (awake) { lastBars = 0; wake(); } });
api.onNote?.((t) => { const was = note; note = typeof t === 'string' && t ? t.slice(0, 80) : null; paintNote(); if (was && !note) paintSong(); });
}

window.__ready = (async () => {
  await loadTex('band.png', 'tray.png');
  try { await document.fonts.load('22px VT323'); await document.fonts.load('800 32px Figtree'); await document.fonts.ready; } catch { /* system fonts */ }
  buildFull(); buildShade();
  if (FREE) buildFree();
  layShade(); paintMode(); paintSong(); fit();
  listen();
  api.ready();
  return true;
})();
