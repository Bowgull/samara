// M6 (his interview, 2026-10-13): Samara on his MacBook. The same browser as on the PC (browser.ts and its
// pages, unchanged), started on its own: no pet, no bubble yet (those are M7 to M9). It keeps everything in step with
// the PC's browser through the companion on the PC, over Tailscale (bsync.ts): bookmarks, settings, the same open
// tabs, history and logins. Money sites never travel. When the PC is off it works on its own and catches up later.
//
// Run as the "Samara" app the Mac setup makes (Samara.app in ~/Applications). It can be his default browser (his yes).
import { app, globalShortcut, Menu, nativeImage, net } from 'electron';
import { existsSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { MacEngine, MacPaths, MacSamara, MacStage } from './macsource.ts';
import { secureDns } from './privacy.ts';
import { checkIntegrity, sayIntegrity } from './integrity.ts';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { readJson, saveJson, saveText } from './store.ts';
import { catchStrays, openLog } from './log.ts';
import { utcStamp } from './clock.ts';
import { sched } from './sched.ts';
import { samaraBase, samaraBrowser, type Platform, type SamaraBooted } from './boot.ts';
import { bootDeps } from './bootdeps.ts';
import { planDoorClient } from './plandoor.ts';
import type { DrmRuntime } from './drmrunner.ts';
import { onCastlabs } from './engineupdate.ts';
import { PeerVerdicts } from './canary.ts';
import { readSettings } from './settings.ts';
import { DEFAULT_SKIPS, withDefaults, type SkipSettings } from './skip/settings.ts';
import { holdHotkey } from './hotkey.ts';
import { serviceFor } from './services.ts';
import { homeGate, myTailnetAddr } from './homeroute.ts';
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { DirectClient, DIRECT_PORT } from './directsync.ts';
import { macAppName, macCompanionState, macHome } from './dirs.ts';
import { CompanionLink } from './companion.ts';
import { BrainNotices, noticeHost } from './brainnotices.ts';

const HERE = import.meta.dirname;
// His existing folders and the app's old name on a Mac that had the old Samara (dirs.ts: his Keychain item).
const LISTENER = macHome();
const SYNC_PORT = 47832;   // the brain's hook port on the PC
/** The companion's brain on this Mac (the same port as on the PC). */
const BRAIN_PORT = Number(process.env.SAMARA_PORT ?? 47831);
/** Sheet 21: the front desk on this Mac asks here for a drawn card (frontdesk.ts MAC_CARD_PORT). */
const CARD_PORT = 47843;

app.setName(macAppName());
// Started from the Dock there is no terminal: what it says goes to a log beside its settings (samara.log, kept small:
// emptied past 2 MB).
{
  const log = openLog('samara', path.join(app.getPath('userData'), 'samara.log'), { maxBytes: 2_000_000, clear: true });
  const write = (s: string) => { log.line(utcStamp() + ' ' + s); };
  console.log = (...a: unknown[]) => write(a.map(String).join(' '));
  console.error = (...a: unknown[]) => write(a.map(String).join(' '));
}
catchStrays('samara');

/** Samara, once the boot engine has started it (boot.ts). */
let boot: SamaraBooted | null = null;
const waiting: string[] = [];
const openUrl = (u: string) => {
  try { const x = new URL(u); if (x.protocol !== 'http:' && x.protocol !== 'https:') return; } catch { return; }
  if (boot) boot.browserNow.open(u); else waiting.push(u);
};
// A link he clicked while the companion is his default browser. It can arrive before the app is ready.
app.on('open-url', (e, u) => { e.preventDefault(); openUrl(u); });

// A second copy only hands over and leaves: nothing below may start in it (its servers and window raced the first one's).
const solo = app.requestSingleInstanceLock();
if (!solo) app.quit();

app.whenReady().then(async () => {
  if (!solo) return;
  secureDns(app, (s) => console.log('samara: ' + s));
  // The Mac's own menu, so Cmd+C, Cmd+V, Cmd+Q and the rest work as on every Mac app.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    // View > Enter Full Screen (Ctrl+Cmd+F), as on every Mac app (2026-10-23, his ask: "act like any other window").
    { role: 'appMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));
  // His picks (2026-10-14): the lantern is lit while Samara runs; the app's own icon (the Dock when it is closed) is
  // unlit. It lights up smoothly when Samara opens and dims back down when he quits (10 pixel-art frames, ~half a
  // second), so the Dock never jumps: the last frame down is exactly the closed icon.
  const frames = Array.from({ length: 10 }, (_, i) => { try { return nativeImage.createFromPath(path.join(HERE, '..', 'pages', 'art', 'samara', `samara-light-${i}-512.png`)); } catch { return null; } });
  const play = (from: number, to: number, done?: () => void) => {
    const step = from < to ? 1 : -1; let i = from;
    const t = setInterval(() => { const f = frames[i]; if (f && !f.isEmpty()) { try { app.dock?.setIcon(f); } catch { /* not now */ } } if (i === to) { clearInterval(t); done?.(); } else i += step; }, 55);
  };
  play(0, 9);
  let dimmed = false;
  app.on('before-quit', (e) => { if (dimmed || !app.dock) return; e.preventDefault(); dimmed = true; play(9, 0, () => setTimeout(() => app.quit(), 30)); });

  // castLabs' engine: Widevine must be loaded before a paid page asks for it (castLabs' own rule).
  if (onCastlabs()) {
    try { const c = (await import('electron') as any).components; await Promise.race([c.whenReady(), new Promise((r) => setTimeout(r, 15_000))]); console.log('samara: widevine ' + JSON.stringify(c.status())); }
    catch (e) { console.error('samara: widevine did not load: ' + (e as Error).message); }
  }
  const stateDir = app.getPath('userData');
  const log = (t: string) => console.log('samara: ' + t);
  // His pop-out switches and skips, read once at start (the Mac has no live switch for them yet).
  const popSettings = readSettings(stateDir);
  let skipSettings: SkipSettings = DEFAULT_SKIPS;
  try { const raw = readJson<unknown>(path.join(stateDir, 'skips.json'), null); if (raw !== null) skipSettings = withDefaults(raw); } catch { /* defaults */ }
  let ws: WebSocket | null = null;
  // N2 (2026-11-25): Samara to Samara over Tailscale (directsync.ts). bsync goes this way while it is open; the
  // companion's hub is the fallback, and how the two meet the first time.
  let syncNow: { got(m: never): Promise<void>; link(up: boolean): Promise<void> } | null = null;
  const direct = new DirectClient({ stateDir: app.getPath('userData'), log: (t) => console.log('samara: ' + t),
    onMessage: (m) => { void syncNow?.got(m as never).catch((e: Error) => console.error('samara: sync: ' + e.message)); },
    onLink: (up) => { if (up) void syncNow?.link(true); else if (ws?.readyState !== WebSocket.OPEN) void syncNow?.link(false); } });
  const toPc = (m: Record<string, unknown>, otherwise?: string): void => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); else if (otherwise) log(otherwise); };
  // Paid video (2026-10-13): Netflix, Crave, Disney+, Prime and Crunchyroll play in the castLabs window, signed for
  // streaming on his own free castLabs account. One engine (his yes, 2026-10-13): Samara.app is built on castLabs' engine,
  // so paid video plays right in the tab; only a Samara.app on the stock engine still sends it to the separate window.
  // Netflix was the exception on this Mac (his report, 2026-10-14: error E100 in Samara's own tab). 2026-10-25: the
  // video signature checks valid, and Netflix now gets Samara's honest name; it plays in the tab, and the paid-video
  // window (castLabs' own untouched app) is only its fallback.
  const paidWindow = (drm: DrmRuntime, url: string): boolean => {
    const why = drm.open(url, 'narrow');
    if (why) { console.error('samara: ' + why); return false; }
    return true;
  };
  const paidAway = (drm: DrmRuntime, url: string): boolean => (serviceFor(url)?.ready && !onCastlabs() ? paidWindow(drm, url) : false);

  // ---- the boot engine (boot.ts): everything of Samara's the same way as on the PC. Only the Dock, the menu, the
  // default-browser ask, the PC link and the front desk's card door are the Mac's own.
  const deps = bootDeps(log);
  const platform: Platform = {
    name: 'mac', here: HERE, stateDir, log,
    settings: () => popSettings, skips: () => skipSettings,
    drm: { shellDir: path.join(HERE, '..') },
    paidPop: (url, s) => paidAway(s.drm, url),
    other: {
      open: (url) => toPc({ t: 'open.onpc', url }, 'the PC is not reachable, so it was not opened there'),
      // "Send to PC": through the brain, which puts it in the PC's pop-out.
      send: (url) => toPc({ t: 'watch.topc', url }, 'the PC is not reachable, so it was not sent'),
    },
  };
  const base = await samaraBase(platform, deps);
  // The MOCKUPS trail on the Mac (2026-10-22): there is no companion repo here, but pages from the Mac's own Claude
  // sessions (their repos, or live local pages) land in it. It reads versions with git, so it is on only when Apple's
  // git is really installed: the /usr/bin/git stand-in would otherwise pop macOS's "install developer tools" window.
  const gitHere = ['/Library/Developer/CommandLineTools/usr/bin/git', '/Applications/Xcode.app/Contents/Developer/usr/bin/git'].some((f) => existsSync(f));
  // The update engine's Mac half (macsource.ts): Samara's code from GitHub and new castLabs engines, built into one new
  // Samara in the background. The Mac's script closes and restarts Samara itself.
  const paths = new MacPaths(LISTENER);
  const peer = new PeerVerdicts(path.join(paths.br, 'canary-peer.json'));
  let samara = null as MacSamara | null;
  // Sheet 37 on the Mac: plan cards go to the companion's bubble (the plan door, plandoor.ts), else Samara's band.
  const plans = planDoorClient({ keyFile: path.join(stateDir, 'plan-door.key'), log: (s) => console.log(s) });
  boot = samaraBrowser(base, platform, {
    options: { mockupsAnywhere: gitHere },
    plans,
    // Sheet 109: Ask Claude's chats and picks go through the companion's door to the brain on this Mac.
    claude: plans,
    mockupDoor: { offWhy: () => "Samara's Mockups trail on this Mac needs Apple's command line tools (git). Tell the user where the file is; they can install them with: xcode-select --install" },
    syncSend: (m) => { if (!direct.send(m as never)) toPc(m as never); },
    updates: {
      sources: (changed) => {
        const stage = new MacStage(paths, { log, changed });
        samara = new MacSamara(paths, stage, { fetch: net.fetch as never, log, changed, peer: (v) => peer.get(v) });
        return [samara, new MacEngine(paths, stage, { fetch: net.fetch as never, log, changed })];
      },
      // Phase 4: the Mac takes a new Samara after the PC's quiet day (canary.ts), and is watched for a day itself.
      canary: () => { const v = samara?.installed().version ?? ''; return samara && v ? { version: v, rollback: () => samara!.turnBack(), macWaits: true } : null; },
      prefsFile: paths.prefs, changelog: paths.changelog,
      inGame: () => false,
      // The script closes Samara itself; what to say the next time it opens is kept first (overnight only).
      beforeGo: (w) => { if (w.overnight) { try { saveJson(paths.night, { version: samara?.installed().version, title: w.title, lines: w.lines }); } catch { /* best effort */ } } },
      restart: () => { /* the Mac's script restarts Samara */ },
      seen: () => { try { unlinkSync(paths.night); } catch { /* gone */ } },
    },
  }, deps);
  const browser = boot.browserNow;
  // Phase 1 (2026-11-24): a little after start, Samara's code is checked against its release's sealed list.
  setTimeout(() => { const r = checkIntegrity(app.getAppPath()); ((s: string) => console.log('samara: ' + s))(sayIntegrity(r)); if (r.state === 'changed' || r.state === 'unsealed') browser.say('Samara', sayIntegrity(r)); }, 20_000).unref?.();
  const { popout, drm } = base;
  browser.onPaid = (url) => paidAway(drm, url);
  browser.onPaidFallback = (url) => paidWindow(drm, url);
  const sync = browser.sync!;
  syncNow = sync;
  // Phase 4: what the PC said about a version it ran first (good: the Mac may take it now; bad: never).
  sync.onCanary = (v, verdict) => { peer.set(v, verdict); void samara?.check(verdict === 'good' ? 'the PC ran it a quiet day' : 'the PC turned it back'); };

  // The pop-out's keys: Ctrl+Shift+V hides and shows it; Ctrl+Alt+P pins it while it is up.
  const hk = holdHotkey(stateDir, () => popout.toggleHidden());
  if (hk.active) console.log(`samara: ${hk.active} hides and shows the pop-out`);
  let pinHeld = false;
  setInterval(() => {
    const up = Boolean(popout.window?.isVisible());
    if (up && !pinHeld) pinHeld = globalShortcut.register('Control+Alt+P', () => popout.togglePin());
    else if (!up && pinHeld) { globalShortcut.unregister('Control+Alt+P'); pinHeld = false; }
  }, 500).unref?.();
  app.on('before-quit', () => hk.release());
  // Started by a Claude session (claude-door-mcp.mjs: open -g -a the companion --args --quiet): the door is open, no window comes
  // up over him. Claude's tabs are hidden ones anyway; his own window opens the first time he clicks the companion in the Dock.
  if (!process.argv.includes('--quiet') || waiting.length) {
    browser.open(waiting.shift());
    for (const u of waiting.splice(0)) browser.open(u);
  }

  // His yes (2026-10-13): Samara is the Mac's default. macOS asks him once, in its own window.
  const asked = path.join(stateDir, 'asked-default.flag');
  if (!existsSync(asked)) {
    try { app.setAsDefaultProtocolClient('http'); app.setAsDefaultProtocolClient('https'); } catch { /* he can set it in System Settings */ }
    saveText(asked, new Date().toISOString());   // failed: asked again next time
  }

  const markGood = () => samara?.markGood();
  setTimeout(markGood, 60_000);

  // The report (his rule, 2026-10-14: a failed update must say why, so it can be fixed). After an update ran, once
  // the outcome is known (this the companion marked itself good, or the old one came back), what the update printed and the
  // end of Samara's own log go to the PC, which keeps them for Claude. Once per update run.
  const UPSENT = path.join(LISTENER, 'update.reported');
  const reportUpdate = () => {
    try {
      const ran = statSync(paths.updateLog).mtimeMs;
      let sent = 0; try { sent = Number(readFileSync(UPSENT, 'utf8')) || 0; } catch { /* never */ }
      if (ran <= sent || ws?.readyState !== WebSocket.OPEN) return;
      if (!samara) return;
      const text = readFileSync(paths.updateLog, 'utf8'), i = samara.installed();
      const rolledBack = /putting the old one back/.test(text);
      const ok = !rolledBack && i.status === 'good' && !/npm (ERR|error)|failed; nothing was changed|did not match its fingerprint/i.test(text);
      const outcome = rolledBack ? 'the new Samara did not start, so the old one was put back'
        : /Installing the browser's libraries failed/.test(text) ? "installing the browser's libraries failed, so nothing was changed"
        : i.status === 'trial' ? 'it started but had not run a minute yet' : ok ? 'installed and running' : 'the update stopped part way (see its log)';
      let samaraLog = ''; try { samaraLog = readFileSync(path.join(app.getPath('userData'), 'samara.log'), 'utf8').split('\n').slice(-200).join('\n'); } catch { /* none */ }
      ws.send(JSON.stringify({ t: 'update.report', ok, version: i.version, outcome, installed: i, failed: [], updateLog: text.slice(-60_000), samaraLog }));
      if (!saveText(UPSENT, String(ran))) return;
      log(`sent the update report (${outcome})`);
    } catch { /* no update has run */ }
  };
  setTimeout(reportUpdate, 75_000);
  // After an overnight update: once, by the ... key, what it did.
  try { const n = readJson<any>(paths.night, null); if (n && samara && n.version === samara.installed().version && typeof n.title === 'string') browser.setUpdated({ title: n.title, lines: Array.isArray(n.lines) ? n.lines.map(String) : [] }); } catch { /* none */ }

  // ---- the sync, through the brain on the PC
  const read = (f: string) => { try { return readFileSync(path.join(LISTENER, f), 'utf8').trim(); } catch { return ''; } };
  const key = read('bsync.key'), shadow = read('shadow');
  // Prime from home (his yes, 2026-11-03): the PC's Prime goes out through this Mac's home line (homeroute.ts). Tailscale
  // may come up after the companion does: it waits for this Mac's Tailscale address.
  if (/^100\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(shadow)) {
    const openGate = () => { const me = myTailnetAddr(); if (me) homeGate({ pc: shadow, bind: me, log }); else setTimeout(openGate, 60_000).unref?.(); };
    openGate();
  }
  let retry = 15_000;
  const connect = () => {
    if (!key || !/^100\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(shadow)) { console.log('samara: no sync key or PC address yet; run the Mac setup again'); return; }
    const s = new WebSocket(`ws://${shadow}:${SYNC_PORT}/bsync`, { headers: { 'x-samara-key': key }, maxPayload: 64 * 1024 * 1024 });
    ws = s;
    s.on('message', (raw) => {
      let m: any; try { m = JSON.parse(String(raw)); } catch { return; }
      // N2: the PC's Samara took this Mac's pairing: dial it straight.
      if (m?.t === 'bsync.paired') { direct.start(shadow, Number(m.port) || DIRECT_PORT); return; }
      if (typeof m?.t === 'string' && m.t.startsWith('bsync.')) void sync.got(m).catch((e: Error) => console.error('samara: sync: ' + e.message));
      // "Open on Mac" from the PC: a full tab here, and the companion comes to the front.
      else if (m?.t === 'tab.open' && typeof m.url === 'string' && /^https?:\/\//.test(m.url)) { browser?.openForward(m.url); app.focus({ steal: true }); }
      // "Send to Mac" from the PC: it plays here, in the pop-out.
      else if (m?.t === 'watch.open' && typeof m.url === 'string' && /^https:\/\//.test(m.url)) base.openPop(m.url);
      // His yes (2026-10-13): Claude may look at this browser's own window and its log, when it asks.
      else if (m?.t === 'diag.ask' && browser) {
        void Promise.all([browser.look(), popout.diag().catch(() => null)]).then(([l, pop]) => {
          let log = ''; try { log = readFileSync(path.join(app.getPath('userData'), 'samara.log'), 'utf8').split('\n').slice(-150).join('\n'); } catch { /* none */ }
          if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ t: 'diag.reply', id: String(m.id ?? ''), ...l, popout: pop, log, versions: { electron: process.versions.electron, macos: process.getSystemVersion?.() ?? '' } }));
        }).catch((e: Error) => console.error('samara: look: ' + e.message));
      }
    });
    // A link that died quietly (the Mac slept, the Wi-Fi changed) still looked open, so tabs sent into it went nowhere
    // and nothing reconnected (2026-11-06, his "not in real time"). A ping every 30 s; no answer by the next one ends it.
    let alive = true;
    const beat = setInterval(() => {
      if (s.readyState !== WebSocket.OPEN) return;
      if (!alive) { s.terminate(); return; }
      alive = false; try { s.ping(); } catch { /* close follows */ }
    }, 30_000);
    beat.unref?.();
    s.on('pong', () => { alive = true; });
    s.on('open', () => {
      retry = 15_000; if (process.uptime() > 75) reportUpdate();
      // N2: tell the PC's Samara who this Mac is, through the hub it already trusts.
      const pm = direct.pairMsg(); if (pm) s.send(JSON.stringify(pm));
    });
    // On the scheduler (2026-10-30): 15 s, then longer each miss up to 2 minutes, while the PC is off (it was every
    // 15 s for as long as the PC stayed off). Back to 15 s once it answers.
    s.on('close', () => { clearInterval(beat); if (ws === s) { ws = null; if (!direct.up) void sync.link(false); sched.at(Date.now() + retry, connect, { name: 'bsync.reconnect' }); retry = Math.min(retry * 2, 2 * 60_000); } });
    s.on('error', () => { /* close follows */ });
  };
  connect();
  // N2: paired before, the PC's Samara is dialled straight away (the companion may be off). Refused until it is paired.
  if (/^100\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(shadow)) direct.start(shadow);
  app.on('before-quit', () => direct.close());

  // ---- the companion's brain on this Mac (2026-11-30): its pet and bubble are retired, so what needs him (a Claude
  // session's OK, a reminder, a timer, a call) is one of Samara's notices (brainnotices.ts), as on the PC.
  const brainNotices: BrainNotices = new BrainNotices({ host: () => noticeHost(browser), send: (m) => brain.send(m), log });
  const brain: CompanionLink = new CompanionLink({
    port: BRAIN_PORT, stateDir: macCompanionState(), role: 'samara', hello: () => brainNotices.hello(),
    onMessage: (m) => {
      if (brainNotices.got(m)) return;
      // A notice's link key (Join call) or anything else of the brain's that opens a page: a full tab, Samara in front.
      if (m.t === 'browser.open' && typeof m.url === 'string' && /^https?:\/\//i.test(m.url)) { browser.openForward(m.url); app.focus({ steal: true }); return; }
      if (m.t === 'browser') browser.open();
    },
    onConnected: (up) => brainNotices.linked(up),
  });
  brain.start();
  brainNotices.watch();
  app.on('before-quit', () => { brainNotices.stop(); brain.stop(); });

  // The Dock menu (2026-11-30): New note, Timer and the Music player, Samara's own, the same as the PC's taskbar list.
  app.dock?.setMenu(Menu.buildFromTemplate([
    { label: 'New note', click: () => boot?.notes?.quick() },
    { label: 'Timer', click: () => boot?.timers?.setup() },
    { label: 'Music player', click: () => boot?.music?.open() },
  ]));

  // A Mac app stays open with no windows; clicking it in the Dock brings the browser back.
  app.on('activate', () => browser?.open());
  app.on('second-instance', () => browser?.open());
  app.on('before-quit', () => { if (process.uptime() > 20) markGood(); });
});

// Closing the last window does not quit: the sync keeps running, as Mac apps do. Cmd+Q quits.
app.on('window-all-closed', () => { /* stay */ });
