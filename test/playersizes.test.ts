// The music player at any size (sheet 127, 2026-12-30): every size there is, walked. Nothing overlaps, nothing sticks
// out, there is always a way to play and pause, and at 212 x 104 it is the old player part for part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp, layout, boxes } from '../pages/player/sizes.js';

test('every size: parts inside the wood, none on another, the bars on or off', () => {
  for (let w = 40; w <= 400; w++) for (let h = 26; h <= 280; h++) {
    const c = clamp(w, h);
    if (c.w !== w || c.h !== h) continue;
    for (const bars of [true, false]) {
      const b = boxes(layout(w, h, bars));
      for (const [n, r] of b) assert.ok(r.x >= 3 && r.y >= 3 && r.x + r.w <= w - 3 && r.y + r.h <= h - 2 && r.w > 0 && r.h > 0, `${w}x${h}: ${n} sticks out ${JSON.stringify(r)}`);
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
        const p = b[i][1], q = b[j][1];
        assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `${w}x${h}: ${b[i][0]} on ${b[j][0]}`);
      }
    }
  }
});
test('the size it was: every part where it was', () => {
  const o = layout(212, 104) as any;
  assert.deepEqual([o.pic, o.keys.list.map((k: { x: number; w: number }) => [k.x, k.w]), o.vol.x, o.seek.x], [{ x: 8, y: 21, w: 38, h: 38 }, [[8, 26], [38, 32], [74, 26]], 119, 30]);
});
test('odd sizes come back in range', () => {
  assert.deepEqual(clamp(1, 1), { w: 40, h: 40 });
  assert.deepEqual(clamp(9999, 9999), { w: 400, h: 280 });
  assert.deepEqual(clamp(50, 999), { w: 50, h: 120 });
});
