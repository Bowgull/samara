// Notes pinned to the desktop, remembered (2026-11-30): each note's place, size, screen and layer are kept through a
// restart, it goes back to its own screen, and when that screen is gone it stands in on the main screen, wholly visible,
// without that stand-in place being saved. His Mac: Acer at x -1920..0, Sansui (main) 0..1920, the laptop's own screen
// (lid open) at 1920..3360 that new notes never go on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Keeper } from '../src/sealedfile.ts';
import { NotesStore } from '../src/notestore.ts';
import { cleanOut } from '../src/notes.ts';
import { freshScreen, inside, placeNote, savedScreen, scrKey, type Scr } from '../src/noteplace.ts';

const key = randomBytes(32);
const K: Keeper = {
  available: () => true,
  seal: (s) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); const ct = Buffer.concat([c.update(s, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64'); },
  open: (b) => { const x = Buffer.from(b, 'base64'); const d = createDecipheriv('aes-256-gcm', key, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); },
};
const store = (dir: string) => new NotesStore({ dir, dev: 'mac', keeper: K, log: () => {} });

const scr = (id: number, x: number, w: number, h: number, internal = false, top = 0): Scr =>
  ({ id, bounds: { x, y: 0, width: w, height: h }, workArea: { x, y: top, width: w, height: h - top }, internal });
const ACER = scr(11, -1920, 1920, 1080, false, 25), SANSUI = scr(22, 0, 1920, 1080, false, 25), LID = scr(33, 1920, 1440, 900, true, 25);
const MAC = [ACER, SANSUI, LID];

test('the store keeps place, size, screen and layer through a restart', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'noteplace-'));
  const s = store(dir);
  const a = s.save({ title: 'A' })!, b = s.save({ title: 'B' })!, c = s.save({ title: 'C' })!;
  s.setOut(a.id, { x: -1700, y: 300, w: 320, h: 410, opacity: 1, pinned: false, scr: scrKey(ACER) });
  s.setOut(b.id, { x: 600, y: 120, w: 260, h: 240, opacity: 0.8, pinned: false, scr: scrKey(SANSUI), top: true });
  s.setOut(c.id, { x: 1400, y: 700, w: 500, h: 300, opacity: 1, pinned: true, scr: scrKey(SANSUI) });
  const again = store(dir);
  assert.deepEqual(again.get(a.id)?.out, { x: -1700, y: 300, w: 320, h: 410, opacity: 1, pinned: false, scr: '11:-1920,0,1920,1080' });
  assert.deepEqual(again.get(b.id)?.out, { x: 600, y: 120, w: 260, h: 240, opacity: 0.8, pinned: false, top: true, scr: '22:0,0,1920,1080' });
  assert.equal(again.get(c.id)?.out?.pinned, true);
  assert.equal(again.get(c.id)?.out?.top, undefined, 'on the desktop unless he floats it');
});

test('a bad screen or layer is never kept', () => {
  const o = cleanOut({ x: 1, y: 2, w: 300, h: 300, scr: '<b>', top: 'yes' })!;
  assert.equal(o.scr, undefined);
  assert.equal(o.top, undefined);
  assert.equal(cleanOut({ x: 1, y: 2, w: 300, h: 300, scr: '22:0,0,1920,1080' })!.scr, '22:0,0,1920,1080');
});

test('its own screen is here: exactly where he left it', () => {
  const o = { x: -1700, y: 300, w: 320, h: 410, scr: scrKey(ACER) };
  assert.deepEqual(placeNote(o, MAC, 22), { ...o, moved: false });
  // Left half off the edge on purpose: kept so (80 px still on it).
  const edge = { x: -1890, y: 300, w: 320, h: 410, scr: scrKey(ACER) };
  assert.equal(placeNote(edge, MAC, 22).x, -1890);
});

test('its screen is found again when its id changed, or its resolution did', () => {
  assert.equal(savedScreen('99:-1920,0,1920,1080', MAC)?.id, 11, 'same place, new id');
  assert.equal(savedScreen('11:-2560,0,2560,1440', MAC)?.id, 11, 'same id, new size');
  assert.equal(savedScreen('99:5000,0,100,100', MAC), null);
});

test('its screen is gone: on the main screen, at the same spot, wholly visible, and not saved', () => {
  const o = { x: -1700, y: 300, w: 320, h: 410, scr: scrKey(ACER) };
  const p = placeNote(o, [SANSUI, LID], 22);
  assert.equal(p.moved, true);
  assert.deepEqual({ x: p.x, y: p.y }, { x: 220, y: 325 }, 'the same spot within the screen');
  // Near the far edge of a bigger screen: pulled in so all of it shows.
  const far = placeNote({ x: -100, y: 1000, w: 320, h: 410, scr: '11:-2560,0,2560,1440' }, [SANSUI], 22);
  assert.deepEqual({ x: far.x, y: far.y }, { x: 1920 - 320, y: 1080 - 410 });
  // Never onto the laptop's screen while the main one is here.
  assert.ok(p.x >= 0 && p.x + p.w <= 1920);
});

test('an older note with no screen remembered: the screen it is on, or the main screen', () => {
  assert.equal(placeNote({ x: 500, y: 300, w: 260, h: 240 }, MAC, 22).moved, false);
  const lost = placeNote({ x: 9000, y: 300, w: 260, h: 240 }, MAC, 22);
  assert.equal(lost.moved, true);
  assert.ok(lost.x >= 0 && lost.x + lost.w <= 1920);
});

test('a note bigger than the screen is cut to it', () => {
  assert.deepEqual(inside({ x: 0, y: 0, w: 900, h: 900 }, { x: 0, y: 25, width: 800, height: 600 }), { x: 0, y: 25, w: 800, h: 600 });
});

test('a new note never lands on the laptop screen while another is plugged in', () => {
  assert.equal(freshScreen(LID, MAC, 22)?.id, 22);
  assert.equal(freshScreen(ACER, MAC, 22)?.id, 11, 'the screen the mouse is on');
  assert.equal(freshScreen(LID, [LID], 33)?.id, 33, 'the laptop alone: there');
  assert.equal(freshScreen(null, MAC, 22)?.id, 22);
});
