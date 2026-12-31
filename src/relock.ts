// The one-time re-save after the lock (maclock.ts): a locked engine locks each login as it is saved, but the ones already
// on disk stay readable until something saves them again (seen in a test copy, 2026-12-30). So Samara saves each one
// again, exactly as it is, once. Nothing is ever deleted: one that cannot be saved again is left as it was.
import { existsSync } from 'node:fs';
import type { Cookies, CookiesSetDetails } from 'electron';

interface Row { host_key: string; name: string; path: string }
/** Logins that are readable on disk. A cookie tied to the site around it is left out: Electron cannot save it back the
 *  same, and the site saves it itself. */
export async function readable(file: string): Promise<Row[]> {
  if (!existsSync(file)) return [];
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare("SELECT host_key, name, path FROM cookies WHERE value != '' AND is_persistent = 1 AND top_frame_site_key = ''").all() as unknown as Row[]; } finally { db.close(); }
}

export async function relock(cookies: Pick<Cookies, 'get' | 'set' | 'flushStore'>, rows: Row[], stop: () => boolean = () => false): Promise<{ saved: number; left: number }> {
  let saved = 0, left = 0;
  for (const r of rows) {
    // Only while no page is open (macbrowser.ts): a login a site renews in between would be put back to the old one.
    if (stop()) { left++; continue; }
    const c = (await cookies.get({ name: r.name, path: r.path })).find((x) => x.domain === r.host_key && x.path === r.path);
    if (stop()) { left++; continue; }
    if (!c?.expirationDate) continue;   // gone meanwhile, or only for this run
    const host = r.host_key.replace(/^\./, '');
    const d: CookiesSetDetails = { url: `${c.secure ? 'https' : 'http'}://${host}${c.path ?? '/'}`, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expirationDate: c.expirationDate, ...(c.hostOnly ? {} : { domain: c.domain }) };
    try { await cookies.set(d); saved++; } catch { left++; }
  }
  if (saved) await cookies.flushStore();
  return { saved, left };
}
