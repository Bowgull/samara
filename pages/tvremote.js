// Sheet 125 (2026-11-30, the words: "match it to the rest of the modular family suite but remember it's a remote control
// ... don't copy the mini player, learn from it"): the TV remote. Drawn by the window family's own kit (player/pix.js) at
// exactly 2x: the tray wood body with soft pixel-stepped corners, a small sunken amber screen (what is on the TV, its
// app, where it is), the arrow pad in a round well with a gold OK, then Back and Home, play and skip 10, volume. The
// title strip carries ···, pin, fold and close as every family member does. Folded it is a strip: play, what is on,
// where, and the key to unfold. Keys sink 2 px and spring back. With the window focused, the keyboard steers too:
// arrows, Enter, Backspace (Back), Space (play/pause).
import { P, loadTex, rr, fills, spr, GLYPH, pin, mix, hex, paperAt } from './player/pix.js';
import { sliderAt } from './playerstate.js';

const api = window.tvRemote;
const root = document.getElementById('rm');
const a2 = (n) => n * P;
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const at = (e, x, y) => { e.style.left = x + 'px'; e.style.top = y + 'px'; if (!e.classList.contains('key') && !e.classList.contains('tkey')) e.classList.add('at'); root.append(e); return e; };

// the kit's 9 x 9 glyphs, and the remote's own in the same grid and weight
const G = {
  ...GLYPH,
  rew: ['....O...O', '...OO..OO', '..OOO.OOO', '.OOOOOOOO', 'OOOOOOOOO', '.OOOOOOOO', '..OOO.OOO', '...OO..OO', '....O...O'],
  ff: ['O...O....', 'OO..OO...', 'OOO.OOO..', 'OOOOOOOO.', 'OOOOOOOOO', 'OOOOOOOO.', 'OOO.OOO..', 'OO..OO...', 'O...O....'],
  up: ['.........', '.........', '....O....', '...OOO...', '..OOOOO..', '.OOOOOOO.', '.........', '.........', '.........'],
  home: ['....O....', '...OOO...', '..OOOOO..', '.OOOOOOO.', 'OOOOOOOOO', '.OO...OO.', '.OO.O.OO.', '.OO.O.OO.', '.OOOOOOO.'],
  back: ['...O.....', '..OO.....', '.OOOOOOO.', 'OOOOOOOOO', '.OOOOOOOO', '..OO...OO', '...O...OO', '.......OO', '..OOOOOO.'],
  minus: ['......', '......', '......', 'OOOOOO', 'OOOOOO', 'OOOOOO', '......', '......', '......'],
  plus: ['.......', '..OOO..', '..OOO..', 'OOOOOOO', 'OOOOOOO', 'OOOOOOO', '..OOO..', '..OOO..', '.......'],
};
const rot = (g, n) => { let m = g; for (let i = 0; i < n; i++) m = m[0].split('').map((_, x) => m.map((r) => r[x]).reverse().join('')); return m; };
G.right = rot(G.up, 1); G.down = rot(G.up, 2); G.left = rot(G.up, 3);
const GOLDP = ['#fff3d8', '#ffe7b0', '#ffd88a', '#ffc96a', '#f0b04a', '#d9952f', '#b97a22', '#8f5a16'];
const TV = ['kkkkkkkkkk', 'kBBBBBBBBk', 'kbbwbbbbbk', 'kbbwwbbbbk', 'kbbwwwbbbk', 'kbbwwbbbbk', 'kbbwbbbbbk', 'kkkkkkkkkk', '...kGGk...', '.kkkkkkkk.'];

/** One keycap face: parchment (or gold for OK), its glyphs centred, at rest or pressed (sunk 2 px, a touch darker). */
function face(wA, hA, glyphs, { gold = false, r = 6, gap = 2, pressed = false } = {}) {
  const f = el('div', pressed ? 'dn' : 'up');
  f.style.width = a2(wA) + 'px'; f.style.height = a2(hA + 1) + 'px';
  const body = rr(wA, hA, r, { band: 'edge', shadow: pressed ? 0 : 1, shadowCol: [40, 22, 8, 255], fill: (x, y, c) => {
    let p = gold ? hex(GOLDP[Math.min(7, Math.round(y / hA * 6))]) : paperAt(y / hA);
    if (pressed) p = mix(p, gold ? '#b97a22' : '#c9a46a', 0.35);
    if (c.d === 0 && c.lit > 0.3) p = pressed ? mix(p, '#7a5532', 0.45) : mix(p, '#ffffff', 0.55);
    if (!pressed && y === hA - 2) p = mix(p, gold ? '#8f5a16' : '#b8955e', 0.5);
    return p; } });
  body.style.position = 'absolute'; body.style.top = (pressed ? P : 0) + 'px'; f.append(body);
  const gs = glyphs.map((n) => G[n]); const gw = gs.reduce((s, g) => s + g[0].length, 0) + gap * Math.max(0, gs.length - 1);
  let x = Math.round((wA - gw) / 2);
  for (const g of gs) { const s = spr(g, { O: '#3a2a18' }); s.style.position = 'absolute'; s.style.left = a2(x) + 'px'; s.style.top = a2(Math.round((hA - 9) / 2)) + (pressed ? P : 0) + 'px'; f.append(s); x += g[0].length + gap; }
  return f;
}
/** A key pressed: sinks at once, springs back on release (the mini player's makeKey). */
function key(wA, hA, glyphs, act, title, o = {}) {
  const k = el('div', 'key'); k.style.width = a2(wA) + 'px'; k.style.height = a2(hA + 1) + 'px'; k.title = title; k.setAttribute('role', 'button'); k.setAttribute('aria-label', title);
  k.append(face(wA, hA, glyphs, o), face(wA, hA, glyphs, { ...o, pressed: true }));
  if (o.label) for (const f of k.children) { const l = el('span', 'ok', o.label); l.style.top = (Math.round(a2(hA) / 2) - 7 + (f.classList.contains('dn') ? P : 0)) + 'px'; f.append(l); }
  k.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; try { k.setPointerCapture(e.pointerId); } catch { /* not live */ } k.classList.add('down'); });
  const up = (go) => { if (!k.classList.contains('down')) return; k.classList.remove('down'); k.classList.add('release'); void k.offsetWidth; k.classList.remove('release'); if (go) api?.act(act); };
  k.addEventListener('pointerup', (e) => { const r = k.getBoundingClientRect(); up(e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom); });
  k.addEventListener('pointercancel', () => up(false));
  return k;
}
/** A title key (···, pin, fold, close): plum, 28 px, as on every family member. */
function tkey(g, act, title, on = false) {
  const size = 14, k = el('div', 'tkey'); k.style.width = a2(size) + 'px'; k.style.height = a2(size + 1) + 'px'; k.title = title; k.setAttribute('role', 'button'); k.setAttribute('aria-label', title);
  const body = rr(size, size, 5, { band: 'edge', shadow: 1, shadowCol: [8, 4, 2, 230], fill: (x, y, c) => { let t = hex(y < 2 ? '#6a4a9a' : y > size - 3 ? '#3a2258' : on ? '#6a3a96' : '#4A2C6E'); if (c.d === 0 && c.lit > 0.3) t = hex('#7a5aaa'); return t; } });
  body.style.position = 'absolute';
  const s = g === 'pin' ? pin(on) : spr(G[g], { O: '#f1e3c4' }, { drop: 'rgba(0,0,0,.55)' });
  const gw = g === 'pin' ? 9 : G[g][0].length, gh = g === 'pin' ? 12 : G[g].length;
  s.style.position = 'absolute'; s.style.left = Math.round((a2(size) - a2(gw)) / 2) + 'px'; s.style.top = Math.round((a2(size) - a2(gh)) / 2) + 'px';
  if (g === 'pin' && on) s.style.transform = 'rotate(90deg)';
  k.append(body, s); k.classList.toggle('on', on);
  k.addEventListener('click', () => api?.act(act));
  return k;
}
/** The gold pill of where it is (the mini player's seek bar, still). */
function pill(w, ht, p) {
  const c = document.createElement('canvas'); c.width = w; c.height = ht; c.style.width = w * P + 'px'; c.style.height = ht * P + 'px';
  const g = c.getContext('2d'), r = Math.floor(ht / 2), put = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  const inside = (x, y) => { const cx = x < r ? r - 0.5 : x > w - 1 - r ? w - 1 - r + 0.5 : x, cy = y < r ? r - 0.5 : y > ht - 1 - r ? ht - 1 - r + 0.5 : y; return Math.hypot(x - cx, y - cy) <= r + 0.15; };
  for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) if (inside(x, y)) put(x, y, y === 1 ? '#1a100a' : '#2a1a10');
  const fw = sliderAt(w, Math.max(0, Math.min(1, p))).fill;
  for (let x = 1; x < 1 + fw; x++) for (let y = 1; y < ht - 1; y++) if (inside(x, y)) put(x, y, GOLDP[Math.min(7, Math.round((y - 1) / (ht - 3) * 7))]);
  return c;
}
const clock = (sec) => { const t = Math.max(0, Math.floor(sec)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

let st = { tv: 'Your TV', title: '', app: '', at: 0, len: 0, time: false, playing: null, pinned: false, folded: false };
const live = {};
function build() {
  root.replaceChildren();
  if (st.folded) {
    const W = 150, H = 26; root.style.width = a2(W) + 'px'; root.style.height = a2(H) + 'px';
    at(rr(W, H, 9, { band: 's2', E: 3, fill: fills.wood(1.05), shadow: 0 }), 0, 0);
    const d = at(el('div', 'drag'), a2(28), 0); d.style.width = a2(W - 48) + 'px'; d.style.height = a2(H) + 'px';
    at(key(22, 15, st.playing === true ? ['pause'] : st.playing === false ? ['play'] : ['play', 'pause'], 'toggle', 'Play or pause', { r: 5, gap: 1 }), a2(4), a2(4));
    at(rr(W - 50, 18, 6, { band: 'recess', shadow: 0, fill: (x, y) => (y % 2 ? '#1c110a' : '#20140b') }), a2(29), a2(4));
    live.title = at(el('span', 'amber'), a2(33), a2(8)); live.title.style.fontSize = '12px'; live.title.style.width = a2(W - 86) + 'px';
    live.time = at(el('span', 'amber'), a2(W - 50), a2(8)); live.time.style.fontSize = '12px';
    at(tkey('up', 'fold', 'Open the remote'), a2(W - 18), a2(5));
    paint();
    return;
  }
  const W = 110, H = 232; root.style.width = a2(W) + 'px'; root.style.height = a2(H) + 'px';
  at(rr(W, H, 13, { band: 's2', E: 4, fill: fills.wood(1.05), shadow: 0 }), 0, 0);
  const d = at(el('div', 'drag'), 0, 0); d.style.width = a2(W - 66) + 'px'; d.style.height = a2(20) + 'px';
  at(spr(TV, { k: '#2E3248', B: '#8ED2FF', b: '#2B78D0', w: '#FFFFFF', G: '#A2AAC0' }, { drop: 'rgba(0,0,0,.5)' }), a2(8), a2(7));
  live.name = at(el('span', 'lab'), a2(21), a2(9));
  at(tkey('more', 'more', 'TV settings'), a2(W - 63), a2(5)); at(tkey('pin', 'pin', st.pinned ? 'Unpin' : 'Pin on top', st.pinned), a2(W - 47), a2(5));
  at(tkey('shade', 'fold', 'Fold to the strip'), a2(W - 31), a2(5)); at(tkey('close', 'close', 'Close'), a2(W - 15) - 2, a2(5));
  // the screen: what is on the TV, its app, where it is
  at(rr(W - 16, 34, 7, { band: 'recess', shadow: 0, fill: (x, y) => (y % 2 ? '#1c110a' : '#20140b') }), a2(8), a2(23));
  live.title = at(el('span', 'amber big'), a2(12), a2(27)); live.title.style.width = a2(W - 24) + 'px';
  live.app = at(el('span', 'amber sub'), a2(12), a2(39));
  live.time = at(el('span', 'amber'), a2(W - 56), a2(39)); live.time.style.width = a2(44) + 'px'; live.time.style.textAlign = 'right';
  const scan = at(el('div', 'scan'), a2(9), a2(24)); scan.style.width = a2(W - 18) + 'px'; scan.style.height = a2(32) + 'px';
  live.pillAt = [a2(8), a2(60), W - 16];
  // the arrow pad in its round well, gold OK
  const cx = W / 2, cy = 104;
  at(rr(74, 74, 37, { band: 'recess', shadow: 0, fill: fills.flat('#1a100a') }), a2(cx - 37), a2(cy - 37));
  at(key(22, 19, ['up'], 'up', 'Up'), a2(cx - 11), a2(cy - 34)); at(key(22, 19, ['down'], 'down', 'Down'), a2(cx - 11), a2(cy + 14));
  at(key(22, 19, ['left'], 'left', 'Left'), a2(cx - 34), a2(cy - 10)); at(key(22, 19, ['right'], 'right', 'Right'), a2(cx + 12), a2(cy - 10));
  at(key(22, 19, [], 'ok', 'OK', { gold: true, label: 'OK' }), a2(cx - 11), a2(cy - 10));
  at(key(43, 19, ['back'], 'back', 'Back'), a2(8), a2(148)); at(key(43, 19, ['home'], 'home', 'Home'), a2(W - 51), a2(148));
  at(key(26, 19, ['rew'], 'back10', 'Back 10 seconds'), a2(8), a2(174));
  live.play = at(key(34, 19, st.playing === true ? ['pause'] : st.playing === false ? ['play'] : ['play', 'pause'], 'toggle', 'Play or pause', { gap: 1 }), a2(38), a2(174));
  at(key(26, 19, ['ff'], 'fwd10', 'Ahead 10 seconds'), a2(W - 34), a2(174));
  at(key(43, 19, ['vol', 'minus'], 'voldown', 'Quieter', { gap: 3 }), a2(8), a2(200)); at(key(43, 19, ['vol', 'plus'], 'volup', 'Louder', { gap: 3 }), a2(W - 51), a2(200));
  paint();
}
/** The words and the bar only (no rebuild): they change every second while a video plays. */
function paint() {
  if (live.name) live.name.textContent = st.tv;
  if (live.title) live.title.textContent = st.title || (st.folded ? st.tv : '');
  if (live.app) live.app.textContent = st.app;
  if (live.time) live.time.textContent = st.time && st.len > 0 ? (st.folded ? clock(st.at) : `${clock(st.at)} / ${clock(st.len)}`) : '';
  if (live.pillAt) {
    live.pill?.remove();
    if (st.time && st.len > 0) { const [x, y, w] = live.pillAt; live.pill = at(pill(w, 6, st.at / st.len), x, y); } else live.pill = null;
  }
}
let shape = '', ready = false;
// the wood must be loaded before anything is drawn; a word from Samara before then is kept and drawn once it is
api?.onState((s) => {
  st = { ...st, ...s };
  if (!ready) return;
  const want = JSON.stringify([st.folded, st.pinned, st.playing]);
  if (want !== shape) { shape = want; build(); } else paint();
});
// the keyboard, while the remote has it
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Backspace: 'back', ' ': 'toggle' };
addEventListener('keydown', (e) => { const a = KEYS[e.key]; if (!a || e.metaKey || e.ctrlKey || e.altKey) return; e.preventDefault(); api?.act(a); });
await loadTex('band.png', 'tray.png');
ready = true;
shape = JSON.stringify([st.folded, st.pinned, st.playing]);
build();
