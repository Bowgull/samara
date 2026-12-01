// Notes pinned to the desktop, remembered (2026-11-30, his "pinned to the sky, remembered"): where a note sits on this
// machine's screens, worked out with no windows and no Electron, so it can be tested. notewin.ts asks Electron for the
// screens and moves the windows; this file only answers "where".
//
// A note remembers the screen it was left on (`scr`: the screen's id and its bounds). At start, or when a screen comes
// or goes, it goes back exactly there. When that screen is not plugged in, it is shown on the main screen, at the same
// spot within the screen as far as it fits, wholly inside the visible area; that stand-in place is never saved, so the
// note goes back to its own screen when the screen does. Only his moving it saves a new place.

/** One screen as Electron describes it (Display), only what is needed. */
export interface Scr { id: number; bounds: Rect; workArea: Rect; internal?: boolean }
export interface Rect { x: number; y: number; width: number; height: number }
export interface Box { x: number; y: number; w: number; h: number; scr?: string }

/** How a note remembers its screen: "<id>:<x>,<y>,<w>,<h>" (the screen's id and its whole area, in points). */
export const SCR_RE = /^\d{1,12}:-?\d{1,6},-?\d{1,6},\d{1,6},\d{1,6}$/;
export function scrKey(d: Pick<Scr, 'id' | 'bounds'>): string {
  const b = d.bounds;
  return `${Math.round(d.id)}:${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.width)},${Math.round(b.height)}`;
}
function parseKey(k: string | undefined): { id: number; b: Rect } | null {
  if (!k || !SCR_RE.test(k)) return null;
  const [id, rest] = k.split(':') as [string, string];
  const [x, y, width, height] = rest.split(',').map(Number) as [number, number, number, number];
  return { id: Number(id), b: { x, y, width, height } };
}
const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
const holds = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

/**
 * The screen a note was left on, if it is here now: the same screen at the same place first, then the same place (the
 * id can change when a cable is swapped), then the same id (moved or a new resolution). Null when it is gone.
 */
export function savedScreen(scr: string | undefined, screens: Scr[]): Scr | null {
  const k = parseKey(scr);
  if (!k) return null;
  return screens.find((d) => d.id === k.id && sameRect(d.bounds, k.b))
    ?? screens.find((d) => sameRect(d.bounds, k.b))
    ?? screens.find((d) => d.id === k.id)
    ?? null;
}

/** Wholly inside an area (a note bigger than the area is cut to it). */
export function inside(o: { x: number; y: number; w: number; h: number }, a: Rect): { x: number; y: number; w: number; h: number } {
  const w = Math.min(o.w, a.width), h = Math.min(o.h, a.height);
  return { x: Math.min(Math.max(o.x, a.x), a.x + a.width - w), y: Math.min(Math.max(o.y, a.y), a.y + a.height - h), w, h };
}
/** At least its top bar and 80 px of it inside the area (he may leave a note half off the edge on purpose). */
export function fitInto(o: { x: number; y: number; w: number; h: number }, a: Rect): { x: number; y: number } {
  const x = Math.min(Math.max(o.x, a.x - o.w + 80), a.x + a.width - 80);
  const y = Math.min(Math.max(o.y, a.y), a.y + a.height - 40);
  return { x, y };
}

/**
 * Where to show a note now. `primary` is the main screen's id (the Mac's menu-bar screen, Windows' main display).
 * - its own screen is here: where he left it (kept at least partly on it);
 * - its own screen is gone: the main screen, at the same spot within the screen as far as it fits, wholly visible;
 * - an older note with no screen remembered: the screen its middle is on, or else the main screen as above.
 * `moved` says the place shown is a stand-in and must not be saved.
 */
export function placeNote(o: Box, screens: Scr[], primary: number): Box & { moved: boolean } {
  if (!screens.length) return { ...o, moved: false };
  const main = screens.find((d) => d.id === primary) ?? screens[0]!;
  const own = o.scr ? savedScreen(o.scr, screens) : screens.find((d) => holds(d.bounds, o.x + Math.round(o.w / 2), o.y + 10)) ?? null;
  if (own) return { ...o, ...fitInto(o, own.workArea), moved: false };
  // The old screen's corner, to keep the note's spot within the screen; without one, its place is taken as it is.
  const was = parseKey(o.scr)?.b;
  const a = main.workArea;
  const rel = was ? { x: a.x + (o.x - was.x), y: a.y + (o.y - was.y) } : { x: o.x, y: o.y };
  const p = inside({ ...rel, w: o.w, h: o.h }, a);
  return { ...o, ...p, moved: true };
}

/**
 * The screen a new note goes on: the one the mouse is on, but never a laptop's own screen while another is plugged in
 * (on his Mac the lid may be open as a third screen he does not want notes on): then the main screen.
 */
export function freshScreen(cursor: Scr | null, screens: Scr[], primary: number): Scr | null {
  const main = screens.find((d) => d.id === primary) ?? screens[0] ?? null;
  if (!cursor) return main;
  if (cursor.internal && screens.some((d) => !d.internal)) return main?.internal ? (screens.find((d) => !d.internal) ?? main) : main;
  return cursor;
}
