// Samara's update engine on the PC (2026-10-29). Samara on the PC runs from its own
// installed copy, one folder per release, never from the code folder Claude works in. A release from GitHub (sealed
// with his key, checked in ghrelease.ts) is unpacked beside the one running, its libraries put in, and then his UPDATE
// key lights up. Restart now points the pet at it as a TRIAL; the pet (src/Body/SamaraPointer.cs) goes back to the
// version before if the new one dies in its first three minutes, and this Samara marks itself good after five.
//
//   %LOCALAPPDATA%\Samara\current.json     the pointer the pet reads: { version, dir, status, previous, at }
//   %LOCALAPPDATA%\Samara\versions\<x.y.z>  each release, whole
//   failed.txt / filed.txt                       versions not to offer again / put away until he checks
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { readJson, saveJson, saveText } from './store.ts';
import type { Step } from './catchup.ts';
import { LATEST_API, RELEASES, RELEASE_KEY, download, isVersion, latest, newer, titleOf, withSection, type Manifest } from './ghrelease.ts';
import type { CheckOutcome, CheckProgress } from './updateengine.ts';
import { swallowed } from './swallow.ts';
import { pcInstall } from './dirs.ts';

/** The files the installed launcher (Samara.exe) looks for in a release: main.ts to accept its folder at all, samara.ts to
 *  start it. The launcher cannot be changed by an update, so every release carries both (2026-12-30: 1.64.0 to 1.67.0
 *  had neither, and the PC refused them all). The release packer checks the same list. */
export const LAUNCHER_FILES = ['src/main.ts', 'src/samara.ts'] as const;
export const missingFor = (dir: string): string[] => LAUNCHER_FILES.filter((f) => !existsSync(path.join(dir, f)));

export interface SamaraVersion { version: string; dir: string }
export interface Pointer extends SamaraVersion { status: 'trial' | 'good'; previous: SamaraVersion | null; at: string }
export interface SamaraReady { version: string; name: string; commit: string; notes: string[]; since: number; history?: Step[] }
type Fetch = Parameters<typeof latest>[0];

// The launcher reads current.json here: the old %LOCALAPPDATA% folder on a PC that had the old Samara (dirs.ts).
export const samaraRoot = (env: NodeJS.ProcessEnv = process.env): string | null => (env.LOCALAPPDATA ? pcInstall(env) : null);

export interface SamaraUpdatesOpts {
  root: string; codeDir: string; fetch: Fetch; changed: () => void;
  /** Runs a program and says how it ended (tests swap this). */
  run?: (cmd: string, args: string[], cwd: string) => Promise<number>;
  /** His release key's public half (tests use their own). */
  pub?: string;
  /** "Every version" on this PC (Samara Changelog.md), given this version's section once it is ready. */
  changelog?: string;
}
export class SamaraUpdates {
  ready: SamaraReady | null = null;
  /** Sheet 114: a newer version being made ready in its own folder while `ready` stays on the key. */
  getting = '';
  private at = 0;
  private o: SamaraUpdatesOpts;
  constructor(o: SamaraUpdatesOpts) { this.o = o; }

  private file(n: string) { return path.join(this.o.root, n); }
  pointer(): Pointer | null {
    return readJson<Pointer | null>(this.file('current.json'), null, (r) => {
      const p = r as Pointer;
      return isVersion(p.version) && p.dir === `versions/${p.version}` && (p.status === 'trial' || p.status === 'good') ? p : null;
    });
  }
  private writePointer(p: Pointer | null): void {
    const f = this.file('current.json');
    if (!p) { rmSync(f, { force: true }); return; }
    if (!saveJson(f, p)) throw new Error('could not write ' + f);   // the caller must not think it is pointed at
  }
  private list(n: string): string[] { try { return readFileSync(this.file(n), 'utf8').split(/\s+/).filter(Boolean); } catch { return []; } }
  private add(n: string, v: string): void { if (!saveText(this.file(n), [...this.list(n), v].join('\n') + '\n')) throw new Error('could not write ' + this.file(n)); }
  /** The version running now: its folder's, or none (the code folder, before the first release). */
  running(): string { return path.resolve(this.o.codeDir).toLowerCase().startsWith(path.resolve(this.o.root, 'versions').toLowerCase()) ? path.basename(path.resolve(this.o.codeDir)) : ''; }

  /** On start, once a day, and when he checks. */
  async check(why: string): Promise<void> { await this.look(why); }

  /** Sheet 122: his "Check for updates" says each step (checking, downloading, setting up) while a look runs. */
  private report: ((p: Omit<CheckProgress, 'at'>) => void) | null = null;
  private running_: Promise<CheckOutcome> | null = null;
  /** Sheet 122: the version running now. */
  current(): string { return this.pointer()?.version ?? this.running(); }
  /** His own check, watched: what was put away comes back, and a look right now (or the one already under way). */
  async watch(report: (p: Omit<CheckProgress, 'at'>) => void): Promise<CheckOutcome> {
    rmSync(this.file('filed.txt'), { force: true });
    this.report = report;
    try { return await this.look('his check', true); } finally { this.report = null; }
  }
  private look(why: string, now = false): Promise<CheckOutcome> {
    if (this.running_) return this.running_;
    if (!now && Date.now() - this.at < 60_000) return Promise.resolve(this.ready ? 'ready' : 'none');
    this.at = Date.now();
    this.running_ = this.lookOnce(why).finally(() => { this.running_ = null; });
    return this.running_;
  }
  private async lookOnce(why: string): Promise<CheckOutcome> {
    try {
      const m = await latest(this.o.fetch, RELEASES, this.o.pub ?? RELEASE_KEY, LATEST_API);
      if (!m) return 'error';   // GitHub did not answer, or its answer did not carry his seal
      const have = this.current();
      // The version he is on is in "Every version" too.
      if (m.version === have && this.o.changelog) this.addToChangelog(m);
      if (!newer(m.version, have) || this.list('failed.txt').includes(m.version) || this.list('filed.txt').includes(m.version)) return this.ready ? 'ready' : 'none';
      if (this.ready?.version === m.version) return 'ready';
      console.log(`shell: Samara ${m.version} is on GitHub (${why}); getting it ready`);
      if (this.ready) { this.getting = m.version; this.o.changed(); }
      const made = await this.prepare(m);
      this.getting = '';
      if (!made) { this.o.changed(); return 'error'; }
      this.ready = { version: m.version, name: m.name, commit: m.commit, notes: m.notes, since: Date.parse(m.at) || Date.now(), ...(m.history ? { history: m.history } : {}) };
      this.addToChangelog(m);
      this.o.changed();
      return 'ready';
    } catch (e) { console.error('shell: Samara update check: ' + (e as Error).message); return 'error'; }
  }

  private addToChangelog(m: Manifest): void {
    if (!this.o.changelog) return;
    try { let had = ''; try { had = readFileSync(this.o.changelog, 'utf8'); } catch { /* first */ } const now = withSection(had, m); if (now !== had) writeFileSync(this.o.changelog, now); } catch (e) { swallowed('update.changelog', e); }
  }
  /** The release unpacked whole into its own folder, its libraries in, before anything points at it. */
  async prepare(m: Manifest): Promise<boolean> {
    const versions = this.file('versions'), dest = path.join(versions, m.version), part = dest + '.part', bundle = this.file(`samara-${m.version}.tgz`);
    if (!missingFor(dest).length) return true;
    mkdirSync(versions, { recursive: true });
    // Sheet 122: the count while it comes in (at most four times a second), then "setting it up".
    const title = titleOf(m);
    let said = 0;
    const onBytes = (got: number, total: number) => { const t = Date.now(); if (got < total && t - said < 250) return; said = t; this.report?.({ stage: 'download', version: m.version, title, got, total }); };
    if (!(await download(this.o.fetch, m, bundle, RELEASES, onBytes))) { console.error(`shell: Samara ${m.version} did not download whole`); return false; }
    this.report?.({ stage: 'setup', version: m.version, title });
    const run = this.o.run ?? runIt;
    // Every whole-folder step below is async (2026-11-22: "check for updates" froze the window, which showed
    // not responding, then Samara crashed): copying node_modules, about 4,000 files, with cpSync held the window's own
    // thread for the whole copy.
    try {
      await rm(part, { recursive: true, force: true }); mkdirSync(part, { recursive: true });
      // Windows' own tar (bsdtar), so a drive letter is never read as a remote host.
      const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
      if (await run(tar, ['-xzf', bundle, '-C', part], part) !== 0) throw new Error('unpacking failed');
      const gone = missingFor(part);
      if (gone.length) throw new Error(`this PC cannot start it (no ${gone.join(', ')})`);
      // Its libraries: the same as the version running when the lock file is the same (copied), else installed.
      const lock = (d: string) => { try { return createHash('sha256').update(readFileSync(path.join(d, 'package-lock.json'))).digest('hex'); } catch { return ''; } };
      const now = this.pointer();
      const from = now ? this.file(now.dir) : '';
      if (from && lock(from) === lock(part) && existsSync(path.join(from, 'node_modules'))) await cp(path.join(from, 'node_modules'), path.join(part, 'node_modules'), { recursive: true });
      else {
        const cmd = process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : 'npm';
        const args = ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'];
        if (await run(cmd, process.platform === 'win32' ? ['/d', '/s', '/c', 'npm ' + args.join(' ')] : args, part) !== 0) throw new Error("installing the browser's libraries failed");
      }
      await rm(dest, { recursive: true, force: true });
      renameSync(part, dest);
      rmSync(bundle, { force: true });
      return true;
    } catch (e) {
      console.error(`shell: getting Samara ${m.version} ready failed: ${(e as Error).message}`);
      await rm(part, { recursive: true, force: true }).catch(() => { /* left for the next try */ });
      return false;
    }
  }

  /** Restart now: the pet starts the new one next, as a trial. True when it is pointed at. */
  go(): boolean {
    const r = this.ready;
    if (!r || missingFor(this.file(`versions/${r.version}`)).length) return false;
    const now = this.pointer();
    this.writePointer({ version: r.version, dir: `versions/${r.version}`, status: 'trial', previous: now ? { version: now.version, dir: now.dir } : null, at: new Date().toISOString() });
    this.ready = null;
    return true;
  }
  /** Five minutes up on a trial: it is good, and versions older than the one before go (two are always kept). */
  markGood(): void {
    const p = this.pointer();
    if (!p || p.status !== 'trial' || this.running() !== p.version) return;
    this.writePointer({ ...p, status: 'good' });
    console.log(`shell: Samara ${p.version} is good`);
  }
  canBack(): boolean { const p = this.pointer(); return Boolean(p && existsSync(path.join(this.o.root, 'versions'))) && (p!.previous ? existsSync(this.file(`${p!.previous.dir}/src/main.ts`)) : true); }
  /** Phase 4 (canary): the version running is turned back. Only when it is the one the pointer names and there is a
   *  version before it to go to; it is never offered again (failed, not just put away). Takes effect at the next start. */
  turnBack(): boolean {
    const p = this.pointer();
    if (!p || p.version !== this.running() || !p.previous || !existsSync(this.file(`${p.previous.dir}/src/main.ts`))) return false;
    this.add('failed.txt', p.version);
    return this.goBack();
  }
  /** Go back: the version before (or the code folder, before the first release); the one he left is put away. */
  goBack(): boolean {
    const p = this.pointer();
    if (!p) return false;
    this.add('filed.txt', p.version);
    this.writePointer(p.previous && existsSync(this.file(`${p.previous.dir}/src/main.ts`)) ? { ...p.previous, status: 'good', previous: null, at: new Date().toISOString() } : null);
    return true;
  }
  put(): void { if (this.ready) { this.add('filed.txt', this.ready.version); this.ready = null; this.o.changed(); } }
  skip(): void { if (this.ready) { this.add('failed.txt', this.ready.version); this.ready = null; this.o.changed(); } }
  checkNow(): void { rmSync(this.file('filed.txt'), { force: true }); void this.look('his check', true); }
}

function runIt(cmd: string, args: string[], cwd: string): Promise<number> {
  return new Promise((res) => {
    const c = spawn(cmd, args, { cwd, stdio: 'ignore', windowsHide: true });
    c.on('error', () => res(-1));
    c.on('exit', (code) => res(code ?? -1));
  });
}
