// 2026-11-30: the companion's pet, bubble and talk box are retired on both machines. What needs him (a Claude session
// waiting for his OK, the companion asking, a reminder, a timer, a call) is one of Samara's own notices (sheet 106 v7),
// sent by the companion's brain over the companion link and answered with its keys. The same on the Mac (macbrowser.ts)
// and the PC (pc.ts).
//
// The brain decides what shows and keeps it until it is answered; this side only draws it and says which key he
// pressed. "At the desk" means Samara has a window open: it says when it gains its first or loses its last, and with no
// window the brain holds what waits and sends it all again when one opens.
import type { NoticeIn } from './notices.ts';

/** The parts of Samara's browser this needs. */
export interface NoticeHost {
  note(text: string, o?: Partial<NoticeIn>, on?: (act: string) => void): number;
  noteUpdate(id: number, o: NoticeIn): void;
  noteDrop(id: number): void;
  noteLive(id: number): boolean;
  hasWindow(): boolean;
}

/** The browser as a NoticeHost: its own notice queue (browser.ts `notices`) and its windows. */
export interface NoticeBrowser {
  note(text: string, o?: Partial<NoticeIn>, on?: (act: string) => void): number;
  notices: { update(id: number, patch: Partial<NoticeIn>): void; drop(id: number): void; readonly all: { id: number }[] };
  hasWindow(): boolean;
}
export const noticeHost = (b: NoticeBrowser): NoticeHost => ({
  note: (t, o, on) => b.note(t, o, on),
  noteUpdate: (id, o) => b.notices.update(id, o),
  noteDrop: (id) => b.notices.drop(id),
  noteLive: (id) => b.notices.all.some((n) => n.id === id),
  hasWindow: () => b.hasWindow(),
});

/** A small one draining by itself is not an answer (notices.ts DRAINED). */
const DRAINED = 'drained';

export class BrainNotices {
  /** The brain's notice id to the one Samara's queue gave it. */
  private readonly shown = new Map<string, number>();
  private open = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly o: { host: () => NoticeHost | null; send: (m: Record<string, unknown>) => boolean; log?: (s: string) => void };
  constructor(o: BrainNotices['o']) { this.o = o; }

  /** For the hello: whether a window is open right now. */
  hello(): { window: boolean } { this.open = this.o.host()?.hasWindow() === true; return { window: this.open }; }

  /** A message from the brain. True when it was one of ours. */
  got(m: Record<string, unknown>): boolean {
    if (m.t === 'notice.drop') { this.drop(String(m.nid ?? '')); return true; }
    if (m.t !== 'notice') return false;
    const nid = String(m.nid ?? '').slice(0, 120), n = m.notice as NoticeIn | undefined;
    const h = this.o.host();
    if (!h || !nid || !n || typeof n !== 'object' || typeof n.title !== 'string') return true;
    const was = this.shown.get(nid);
    if (was !== undefined && h.noteLive(was)) { h.noteUpdate(was, { ...n, small: false }); return true; }
    const id = h.note('', { ...n, small: false }, (act) => {
      if (this.shown.get(nid) === id) this.shown.delete(nid);
      if (act !== DRAINED) this.o.send({ t: 'notice.answer', nid, act: String(act).slice(0, 40) });
    });
    this.shown.set(nid, id);
    this.o.log?.(`notice ${nid}: ${n.title}`);
    return true;
  }

  private drop(nid: string): void {
    const id = this.shown.get(nid);
    if (id === undefined) return;
    this.shown.delete(nid);
    this.o.host()?.noteDrop(id);
  }

  /** All of the brain's notices off the screen (the window closed, or the brain went): it sends them again when it can. */
  clear(): void { const h = this.o.host(); for (const id of this.shown.values()) h?.noteDrop(id); this.shown.clear(); }

  /** Watch for the first window opening and the last one closing, and tell the brain. */
  watch(every = 700): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.check(), every);
    this.timer.unref?.();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  /** Look now (a window just opened or closed). */
  check(): void {
    const now = this.o.host()?.hasWindow() === true;
    if (now === this.open) return;
    this.open = now;
    if (!now) this.clear();
    this.o.send({ t: 'samara.window', open: now });
  }
  /** The line to the brain came up or went down. Down: nothing of the brain's stays up; up: the hello said the rest. */
  linked(up: boolean): void { if (!up) this.clear(); }
}
