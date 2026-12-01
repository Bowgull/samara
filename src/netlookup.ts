// DNS rebinding guard (Phase 1, parity sweep 2026-11-12): "rebind.example.com" can point at 192.168.1.1, and the
// name-only check let a public page reach his router through it. Each name a public page's parts go to is looked up
// once a minute; a name whose address is on this computer or the home network is treated as such.
//
// Speed (2026-12-01, his "Samara is really slow"): the look-up was Node's own (getaddrinfo), so every part of a page
// waited for it, then Chromium looked the same name up again. Measured on his Mac: 30 new names took 0.2 to 0.6 s, on
// only 4 lanes it shared with every file Samara saves. It also went around Quad9, so his provider saw each name.
// Now Chromium's own resolver answers (useChromiumLookup): the same encrypted Quad9 look-up, and the same answer the page
// is about to connect to, kept in Chromium's cache, so the page's own load finds it ready. A name seen in the last
// minute answers at once, with no waiting at all (knownInward).
import { lookup } from 'node:dns/promises';
import { privateHost } from './driverrules.ts';

const KEEP_MS = 60_000, MAX = 2000;
const seen = new Map<string, { inward: boolean; at: number }>();
/** Names being looked up now: twenty parts of one page from the same site share one look-up. */
const asking = new Map<string, Promise<boolean>>();

/** A host's addresses. Node's look-up until Samara is ready, Chromium's after (useChromiumLookup). */
type Look = (host: string) => Promise<string[]>;
const nodeLook: Look = async (host) => (await lookup(host, { all: true })).map((a) => a.address);
let look: Look = nodeLook;

/** Ask Chromium's resolver from now on (call once the app is ready, after secureDns). */
export function useChromiumLookup(ses: { resolveHost(host: string): Promise<{ endpoints: { address: string }[] }> }): void {
  look = async (host) => (await ses.resolveHost(host)).endpoints.map((e) => e.address);
}

/** The answer from the last minute, or undefined when the name must be looked up. */
export function knownInward(host: string, now = Date.now()): boolean | undefined {
  const hit = seen.get(host);
  return hit && now - hit.at < KEEP_MS ? hit.inward : undefined;
}

/**
 * Does this name lead to this computer or the home network? A name that does not resolve is left to the engine.
 * Answers at once (no promise) for a name seen in the last minute. `withLook` is for tests.
 */
export function resolvesInward(host: string, withLook?: (h: string, o: { all: true }) => Promise<{ address: string }[]>): boolean | Promise<boolean> {
  const known = knownInward(host);
  if (known !== undefined) return known;
  const going = asking.get(host);
  if (going) return going;
  const ask = withLook ? async (h: string) => (await withLook(h, { all: true })).map((a) => a.address) : look;
  const p = (async () => {
    let inward = false;
    try { inward = (await ask(host)).some((a) => privateHost(a)); } catch { inward = false; }
    if (seen.size >= MAX) seen.clear();
    seen.set(host, { inward, at: Date.now() });
    return inward;
  })().finally(() => asking.delete(host));
  asking.set(host, p);
  return p;
}
