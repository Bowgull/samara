// 2026-11-30: Samara draws the brain's notices and sends his key back; it says when its first window opens and its last
// one closes, and lets the brain's notices go when it has no window or no brain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrainNotices, type NoticeHost } from '../src/brainnotices.ts';
import type { NoticeIn } from '../src/notices.ts';

function host() {
  const live = new Map<number, { n: Partial<NoticeIn>; on?: (act: string) => void }>();
  let seq = 0, window = true;
  const h: NoticeHost & { live: typeof live; press: (id: number, act: string) => void; setWindow: (on: boolean) => void } = {
    live,
    note: (_t, o, on) => { const id = ++seq; live.set(id, { n: o ?? {}, on }); return id; },
    noteUpdate: (id, o) => { const x = live.get(id); if (x) x.n = o; },
    noteDrop: (id) => { live.delete(id); },
    noteLive: (id) => live.has(id),
    hasWindow: () => window,
    press: (id, act) => { const x = live.get(id); live.delete(id); x?.on?.(act); },
    setWindow: (on) => { window = on; },
  };
  return h;
}
const notice = (title: string): NoticeIn => ({ kind: 'need', from: 'menu', kick: 'The companion asks', title, keys: [{ label: 'Allow', act: 'yes' }, { label: 'No', act: 'no' }] });

test("a notice from the brain shows, changes in place, and his key goes back", () => {
  const h = host(), sent: Record<string, unknown>[] = [];
  const b = new BrainNotices({ host: () => h, send: (m) => { sent.push(m); return true; } });
  assert.deepEqual(b.hello(), { window: true });
  assert.equal(b.got({ t: 'notice', nid: 'perm:perm1', notice: notice('open paint') }), true);
  assert.equal(h.live.size, 1);
  b.got({ t: 'notice', nid: 'perm:perm1', notice: notice('Sure?') });
  assert.equal(h.live.size, 1, 'the same notice, changed in place');
  assert.equal([...h.live.values()][0]!.n.title, 'Sure?');
  h.press([...h.live.keys()][0]!, 'yes');
  assert.deepEqual(sent, [{ t: 'notice.answer', nid: 'perm:perm1', act: 'yes' }]);
  assert.equal(b.got({ t: 'claude.jobs' }), false, 'anything else is not ours');
});

test('the brain takes one down; a closed last window or a lost brain takes them all down', () => {
  const h = host(), sent: Record<string, unknown>[] = [];
  const b = new BrainNotices({ host: () => h, send: (m) => { sent.push(m); return true; } });
  b.hello();
  b.got({ t: 'notice', nid: 'rem:r1', notice: notice('stretch') });
  b.got({ t: 'notice', nid: 'timer:t1', notice: notice('Tea') });
  b.got({ t: 'notice.drop', nid: 'rem:r1' });
  assert.equal(h.live.size, 1);
  h.setWindow(false); b.check();
  assert.equal(h.live.size, 0, 'no window: the brain holds them and sends them again later');
  assert.deepEqual(sent.at(-1), { t: 'samara.window', open: false });
  h.setWindow(true); b.check();
  assert.deepEqual(sent.at(-1), { t: 'samara.window', open: true });
  b.got({ t: 'notice', nid: 'timer:t1', notice: notice('Tea') });
  b.linked(false);
  assert.equal(h.live.size, 0);
  assert.equal(sent.filter((m) => m.t === 'notice.answer').length, 0, 'taking them down is not an answer');
});
