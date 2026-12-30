// @ts-nocheck  (a page module, like the other pages: checked by its tests, not by tsc)
// Sheet 127 (2026-12-30, "its great"): where every part of the music player goes at any size, in art pixels. Letters and keys never change size; parts leave one by one
// as the player shrinks, and the picture, the screen and the bars take the room as it grows. No drawing here, so
// test/playersizes.test.ts can walk every size. Samara Player (macplayer/) keeps the same clamp in Sources/Logic.swift. At 212 x 104 it is today's player, part for part.
const KEYS = { normal: { w: [26, 32, 26], h: 19, gap: 4 }, compact: { w: [22, 28, 22], h: 19, gap: 3 }, small: { w: [18, 22, 18], h: 17, gap: 2 } };
const keysWide = (k) => KEYS[k].w[0] + KEYS[k].w[1] + KEYS[k].w[2] + KEYS[k].gap * 2;
const box = (x, y, w, h) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });

/** The sizes the player may have: whole art pixels, never too small to press, never a pole. */
export function clamp(w, h) {
  w = Math.max(40, Math.min(400, Math.round(w)));
  const lo = w < 100 ? 40 : 26, hi = Math.min(280, w < 96 ? Math.round(w * 2.4) : 280);
  return { w, h: Math.max(lo, Math.min(hi, Math.round(h))) };
}
function trio(set, x, y, W) {
  const k = KEYS[set]; if (W !== undefined) x = Math.floor((W - keysWide(set)) / 2);
  return { set, list: ['prev', 'play', 'next'].map((id, i) => ({ id, ...box(x + k.w.slice(0, i).reduce((a, b) => a + b, 0) + k.gap * i, y, k.w[i], k.h) })) };
}
const one = (set, cx, y) => ({ set, list: [{ id: 'play', ...box(cx - KEYS[set].w[1] / 2, y, KEYS[set].w[1], KEYS[set].h) }] });

/** `bars` off: the strip gives their room to the song. */
export function layout(W, H, bars = true) {
  if (H < 40) return strip(W, H, bars);
  if (H < 72) return bar(W, H);
  return W < 96 || H > W * 1.2 ? tall(W, H) : row(W, H);
}
/** The folded strip: play, the song and its time. */
function strip(W, H, wantBars) {
  const o = { mode: 'strip', keys: { set: 'strip', list: [{ id: 'play', ...box(5, Math.floor((H - 18) / 2), 20, 17) }] }, tkeys: [{ id: 'full', ...box(W - 40, Math.floor((H - 15) / 2), 14, 14) }, { id: 'more', ...box(W - 24, Math.floor((H - 15) / 2), 14, 14) }] };
  const bars = wantBars && W >= 180, x = 29, end = W - 43 - (bars ? 21 : 0);
  o.lcd = { ...box(x, 5, end - x, H - 10), kind: 'line' };
  if (bars) o.bars = box(end + 3, Math.floor((H - 12) / 2), 17, 12);
  return o;
}
/** One low row: the picture, the song, the keys. */
function bar(W, H) {
  // the picture gives way a little before the song or the keys do
  const full = Math.min(H - 10, W - 10), c = W - 14 - 110 >= 34 ? Math.min(full, W - 14 - 110) : full, o = { mode: 'bar' }, rest = W - 5 - c - 4 - 5, x = 5 + c + 4, ky = (h) => Math.floor((H - h - 1) / 2);
  if (rest < 24) { o.pic = box((W - c) / 2, (H - c) / 2, c, c); return o; }
  o.pic = box(5, (H - c) / 2, c, c);
  const set = rest >= 150 ? 'compact' : 'small', kw = keysWide(set);
  if (rest >= 44 + 4 + kw) { o.keys = trio(set, W - 5 - kw, ky(KEYS[set].h)); o.lcd = { ...box(x, 5, rest - kw - 4, H - 10), kind: 'stack', line: true }; }
  else if (rest >= 36 + 4 + 22) { o.keys = one('small', W - 5 - 11, ky(17)); o.lcd = { ...box(x, 5, rest - 26, H - 10), kind: 'stack', line: true }; }
  else o.keys = one('small', x + rest / 2, ky(17));
  return o;
}
/** Today's shape, wider or shorter or deeper. */
function row(W, H) {
  const o = { mode: 'row' }, title = H >= 100 && W >= 110, seek = H >= 84;
  const top = title ? 21 : 7, ch = (seek ? H - 45 : H - 31) - top;
  if (title) o.title = titles(W, true);
  const c = Math.max(28, Math.min(ch, W - 66, Math.floor(W / 2) - 8));
  o.pic = box(8, top + (ch - c) / 2, c, c);
  const x = 8 + c + 4;
  o.lcd = { ...box(x, top, W - 8 - x, ch), line: !seek }; o.lcd.kind = o.lcd.w >= 112 ? 'two' : 'stack';
  if (seek) { const t = W >= 120; o.seek = { ...box(t ? 30 : 8, H - 38, t ? W - 60 : W - 16, 6), times: t ? 'sides' : '' }; }
  if (W >= 166) { o.keys = trio('normal', 8, H - 26); o.vol = { ...box(119, H - 20, W - 131, 7), icon: 106 }; }
  else o.keys = trio(W >= 108 ? 'normal' : 'compact', 0, H - 26, W);
  return o;
}
/** A column: the big picture on top; the rest joins underneath as there is room. */
function tall(W, H) {
  const m = W >= 80 ? 8 : 6, inner = W - m * 2, o = { mode: 'tall' }, avail = H - m * 2, least = Math.min(inner, Math.max(28, Math.round(inner * 0.62)));
  const has = {}; let used = 0;
  const add = (id, h, ok = true) => { if (ok && avail - used - h - 4 >= least) { has[id] = h; used += h + 4; } };
  add('keys', 20); add('lcd', 30, inner >= 40); add('seek', 15, inner >= 60); add('title', 11, inner >= 62); add('vol', 9, inner >= 60);
  const c = Math.min(inner, avail - used);
  let slack = avail - used - c;
  if (has.lcd) { has.lcd += slack; slack = 0; }
  let y = m + Math.floor(slack / 2);
  if (has.title) { o.title = titles(W, false); y = m + 15; }
  o.pic = box((W - c) / 2, y, c, c); y += c + 4;
  if (has.lcd) { o.lcd = { ...box(m, y, inner, has.lcd), kind: 'stack', line: !has.seek }; y += has.lcd + 4; }
  if (has.seek) { o.seek = { ...box(m, y + 8, inner, 6), times: 'above', ty: y }; y += 19; }
  if (has.keys) { const set = inner >= 92 ? 'normal' : inner >= 78 ? 'compact' : inner >= 62 ? 'small' : null; o.keys = set ? trio(set, 0, y, W) : one('small', W / 2, y); y += 24; }
  if (has.vol) o.vol = { ...box(m + 13, y + 1, inner - 14, 7), icon: m };
  return o;
}
function titles(W, fold) {
  const ids = fold ? ['more', 'pin', 'shade', 'close'] : ['more', 'pin', 'close'];
  return { label: W >= 150, keys: ids.map((id, i) => ({ id, ...box(W - 11 - 16 * (ids.length - i), 5, 14, 14) })) };
}
/** Every part as a box, for the check. */
export function boxes(o) {
  const b = [];
  if (o.pic) b.push(['pic', o.pic]); if (o.lcd) b.push(['lcd', o.lcd]);
  for (const k of o.keys?.list ?? []) b.push(['key ' + k.id, { ...k, h: k.h + 1 }]);
  for (const k of [...(o.title?.keys ?? []), ...(o.tkeys ?? [])]) b.push(['small key ' + k.id, { ...k, h: 15 }]);
  if (o.bars) b.push(['bars', o.bars]);
  if (o.seek) { const s = o.seek; b.push(['seek', s.times === 'sides' ? { x: 8, y: s.y, w: s.w + 44, h: 6 } : s.times ? { x: s.x, y: s.ty, w: s.w, h: 14 } : s]); }
  if (o.vol) b.push(['volume', { x: o.vol.icon, y: o.vol.y - 1, w: o.vol.x + o.vol.w - o.vol.icon, h: 9 }]);
  return b;
}
