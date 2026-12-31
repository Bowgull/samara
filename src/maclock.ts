// The locked Mac engine (2026-12-30): every one of Electron's switches the safe way round. Logins on disk are locked with
// the Mac's Keychain, no other program can run code through Samara's engine, and it only starts Samara's code from the
// sealed app.asar (asar.ts). castLabs signs this exact set for video and refuses any part of it alone, which is why
// closing only the back doors (switchorder.ts) was always turned down. Netflix played on it on his Mac, 2026-12-30.
//
// The login lock can never come off: an engine without it cannot read a locked login. So the last logins from before the
// lock are kept for a week beside the version before, and going back puts them back (the swap and "go back" scripts).
import { spawnSync } from 'node:child_process';
import { accessSync, chmodSync, constants, mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, lstatSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { FUSE, readFuses } from './fusewire.ts';

export const LOCKED: Record<number, boolean> = {
  [FUSE.RunAsNode]: false, [FUSE.EnableCookieEncryption]: true, [FUSE.EnableNodeOptionsEnvironmentVariable]: false, [FUSE.EnableNodeCliInspectArguments]: false,
  [FUSE.EnableEmbeddedAsarIntegrityValidation]: true, [FUSE.OnlyLoadAppFromAsar]: true, [FUSE.LoadBrowserProcessSpecificV8Snapshot]: false, [FUSE.GrantFileProtocolExtraPrivileges]: true,
};
const wireOf = (file: string): string => { try { return readFuses(file); } catch { return ''; } };
/** This engine has every switch the lock needs (an older one does not, and stays as it is). */
export const canLock = (file: string): boolean => wireOf(file).length >= Object.keys(LOCKED).length;
export const isLocked = (file: string): boolean => { const w = wireOf(file); return w.length >= 8 && Object.entries(LOCKED).every(([i, on]) => w[Number(i)] === (on ? '1' : '0')); };
/** A Samara.app whose code is sealed, which only a locked one is. */
export const lockedApp = (app: string): boolean => existsSync(path.join(app, 'Contents', 'Resources', 'app.asar'));

/** The app this Samara was started from is not the one in its place any more (a going back changed it while this one was
 *  still starting). `sealed`: its own app.asar, which only a locked Samara has; `look` must see the real file, not what
 *  Electron shows in its place (original-fs). Not to be read counts as changed. */
export const replaced = (sealed: string, look: (f: string) => { isFile(): boolean } = statSync): boolean => { try { return !look(sealed).isFile(); } catch { return true; } };
/** This Samara was already starting when the app in its place was being changed (hold and let_go, below, leave the time): it
 *  may have the engine of the one and the code of the other. Only the last day counts, so a clock that was put back
 *  far never keeps Samara closed. A change that was cut short leaves its note (moving) and no last time: then it is the
 *  moment the app (`contents`) came into its place. Not to be told counts as so. */
export const early = (data: string, started: number, contents: string, look: (f: string) => { mtimeMs: number; ctimeMs: number } = statSync): boolean => {
  const none = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT', span = (at: number) => started <= at && at - started < 86_400_000;
  try { if (span(look(path.join(data, 'moved-at')).mtimeMs)) return true; } catch (e) { if (!none(e)) return true; }
  try { look(path.join(data, 'moving')); } catch (e) { if (none(e)) return false; }
  try { return span(look(contents).ctimeMs); } catch { return true; }
};
/** The other way round: this one is open, and a locked one took its place while it was still starting. It may have loaded
 *  before that and would go on, on logins that are locked by now. Not to be told counts as changed. */
export const overtaken = (app: string, look: (f: string) => { isDirectory(): boolean } = statSync): boolean => {
  try { if (!look(app).isDirectory()) return true; } catch { return true; }
  try { look(app + '.asar'); return true; } catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT'; }
};
/** A small file, always as a new one that takes the name: what had the name before is never written in, whatever it was. */
export function putFresh(file: string, text: string, mode = 0o644): void {
  rmSync(file + '.new', { force: true }); writeFileSync(file + '.new', text, { mode, flag: 'wx' }); chmodSync(file + '.new', mode); renameSync(file + '.new', file);
}
/** Started from a copy that only waits in the folder of the updates (made ready, or kept to go back to), not from the one
 *  in its place: such a copy never opens his logins, for its engine may not fit them. */
export const spare = (exe: string, br: string, real: (p: string) => string = realpathSync): boolean => {
  const at = (p: string) => { try { return real(p); } catch { return path.resolve(p); } }, rel = path.relative(at(br), at(exe));
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel) && rel.split(path.sep)[0] !== 'engines';
};
/** A Samara built before `spare` cannot know it only waits: while it is kept to go back to, its program may not be run
 *  (the seal stays whole). Looked at after every good start; going back makes it run again first (change_back). */
export function restOld(br: string): boolean {
  const c = path.join(br, 'rollback', 'Samara.app', 'Contents'), exe = path.join(c, 'MacOS', 'Electron');
  try {
    if (existsSync(path.join(c, 'Resources', 'app.asar')) || !(statSync(exe).mode & 0o111)) return false;
    try { if (readFileSync(path.join(c, 'Resources', 'app', 'src', 'maclock.ts'), 'utf8').includes('const spare = ')) return false; } catch { /* from before it */ }
    chmodSync(exe, 0o644); return true;
  } catch { return false; }
}
/** Perl: 0 when no other update script of this folder is at work (its swap stays to watch, up to some minutes), and no going
 *  back either, which is a bash -c with the script itself. */
const WATCH = 'my ($d, $me) = @ARGV; my ($any, $busy) = (0, 0); open(my $p, "-|", "/bin/ps", "-axww", "-o", "pid=,ppid=,command=") or exit 2; while (<$p>) { my ($i, $up, $c) = /^\\s*(\\d+)\\s+(\\d+)\\s+(.*?)\\s*$/ or next; $any = 1; next if $i == $me || $up == $me; $busy = 1 if $c =~ m{bash (?:\\Q$d\\E/update[^/]*\\.sh swap$|-c APP=.*\\Q$d\\E/browser)}s; } close($p) or exit 2; exit($any && !$busy ? 0 : 1)';
/** The update before this one is still being watched over: into the lock only once that is done (alone, below). */
export const watched = (dir: string): boolean => spawnSync('/usr/bin/perl', ['-e', WATCH, dir, '0']).status !== 0;
/** Nobody holds the lock of going back (go_back, below). Not to be told counts as held. */
const lockFree = (f: string): boolean => spawnSync('/usr/bin/perl', ['-e', 'open(my $f, ">>", $ARGV[0]) or exit 2; exit(flock($f, 6) ? 0 : 1)', f]).status === 0;
/** The app or the logins are being changed right now (hold, below): a Samara started in that moment closes again before it
 *  touches them. The note says a look is worth it; the Mac's own lock decides, held until the last helper of the script has
 *  ended. Both are in the profile itself, the one folder Samara cannot do without: another that is shut, like the one of
 *  the updates, never keeps it closed. A note left by one that was cut short, readable or not, never keeps Samara closed. */
export function moving(data: string, free = lockFree): boolean {
  try { statSync(path.join(data, 'moving')); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; }
  return !free(path.join(data, 'moving.lock'));
}
/** A going back that was cut short (the power went) left the locked logins under a second name (.was): they take their
 *  places again before Samara opens them. Run at start by a locked Samara, before anything reads a login, for the `files`
 *  that going back wrote down. Throws when one that should come back does not: Samara must not open then, or a login made
 *  now would be lost at the next try. `left`: some are in a folder nobody can get into. Samara cannot either, so no login
 *  can be made there meanwhile, and it opens; they are looked at again at the next start. The same for a folder nothing can
 *  be written in: a login list without its journal beside it cannot be changed there (SQLite must make one first). */
export function mendLogins(data: string, br: string, files: string[]): { back: number; left: boolean } {
  let left = false;
  const shut = (dir: string): boolean => { try { statSync(dir + '/.'); return false; } catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT'; } };
  const fixed = (f: string): boolean => {
    try { accessSync(path.dirname(f), constants.W_OK); return false; } catch { /* nothing can be made there */ }
    try { statSync(f.replace(/(-journal)?\.was$/, '') + '-journal'); return false; } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT'; }
  };
  const waits = (f: string): boolean => { try { statSync(f); return true; } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; if (shut(path.dirname(f))) { left = true; return false; } throw e; } };
  let to = '';
  const putBy = (f: string): void => {
    try { statSync(f); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e; }
    if (!to) { mkdirSync(path.join(br, PUT_BY), { recursive: true, mode: 0o700 }); to = mkdtempSync(path.join(br, PUT_BY, `mended-${new Date().toISOString().replace(/[:.]/g, '-')}-`)); }
    const at = path.join(to, path.relative(data, f)); mkdirSync(path.dirname(at), { recursive: true, mode: 0o700 }); renameSync(f, at);
  };
  // Each login file before its journal: cut short again in between, the journal still waits under its own .was.
  const late = (f: string) => Number(f.endsWith('-journal.was')), was = files.map((f) => path.join(data, f) + '.was').filter(waits).sort((a, b) => late(a) - late(b));
  let back = 0;
  for (const f of was) try {
    const at = f.slice(0, -4);
    // Only a plain "not there" is not there: anything else stops the mending before a journal could go.
    let there = -1; try { there = statSync(at).ino; } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    if (there === statSync(f).ino) { try { unlinkSync(f); } catch { /* it is in its place, which is what counts (tidy tries again) */ } back++; continue; }   // two names of one file
    // A kept login file is in its place, so a journal there is the kept one's: put by for a week, never deleted. With nothing in its place it is his own.
    if (there !== -1 && at.endsWith('Cookies') && !was.includes(at + '-journal.was')) putBy(at + '-journal');
    if (there !== -1) putBy(at);   // another one in its place: put by too, whatever it is
    renameSync(f, at); back++;
  } catch (e) { if (!shut(path.dirname(f)) && !fixed(f)) throw e; left = true; }
  return { back, left };
}
/** Before it moves a login, going back writes down here every one it may move, and takes the note away once none waits any
 *  more (put_logins, settled). Only those are looked at, at the next start: nothing else can keep Samara closed. */
export const MOVED = 'logins-moved';
const names = (d: string): string[] => { try { return readdirSync(d); } catch { return []; } };
const places = (data: string, parts = names(path.join(data, 'Partitions'))): string[] => ['', 'Network', 'Partitions', ...parts.map((n) => 'Partitions/' + n)];
/** Every login file there can be, for when the note itself cannot be read. */
export const everyLogin = (data: string, parts?: string[]): string[] => places(data, parts).flatMap((d) => ['Cookies', 'Cookies-journal'].map((n) => './' + path.join(d, n)));
/** Copies made ready and never used (.kept), and second names of a login that is in its place: cleared where they can be. */
const tidy = (data: string): void => {
  const same = (f: string): boolean => { const a = statSync(f), b = statSync(f.slice(0, -4)); return a.ino === b.ino && a.dev === b.dev; };
  for (const d of places(data).map((p) => path.join(data, p)))
    for (const n of names(d)) if (/^Cookies(-journal)?\.(kept|was)$/.test(n)) try { const f = path.join(d, n); if (n.endsWith('.kept') || same(f)) unlinkSync(f); } catch { /* tried again at the next start */ }
};
export function mendIfCut(data: string, br: string): number {
  const mark = path.join(data, MOVED); let list: string[] = [], blind = false;
  try { list = readFileSync(mark, 'utf8').split('\n').filter((f) => /^\.\/(.+\/)?Cookies(-journal)?$/.test(f)); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { let parts: string[] = []; try { parts = readdirSync(path.join(data, 'Partitions')); } catch (x) { blind = (x as NodeJS.ErrnoException).code !== 'ENOENT'; } list = everyLogin(data, parts); } }
  const { back, left } = mendLogins(data, br, list);
  if (!left && !blind) try { rmSync(mark, { force: true }); } catch { /* all are back: the next start only looks once more */ }
  tidy(data); return back;
}

export const OLD_LOGINS = 'logins-before-lock';
/** The locked logins a going back took out of use: kept a week too, never deleted there and then. */
export const PUT_BY = 'logins-put-by';
const WEEK = 7 * 24 * 60 * 60_000;
/** The logins from before the lock, still there and not about to be deleted. */
export function keptLogins(br: string, now = Date.now()): boolean {
  try { return now - statSync(path.join(br, OLD_LOGINS)).mtimeMs < WEEK; } catch { return false; }
}
/** After a week the logins from before the lock go: they are the unlocked copy the lock is there to get rid of. A copy
 *  that was never finished goes at once (Samara is closed while one is made, so one seen here was left behind). */
export function dropOldLogins(br: string, now = Date.now()): boolean {
  const dir = path.join(br, OLD_LOGINS), by = path.join(br, PUT_BY);
  // Only a real folder, and in it only what was put there by name: a link would lead the cleaning somewhere else.
  try { if (lstatSync(by).isDirectory()) for (const d of readdirSync(by)) if (/^(\d{4}-\d\d-\d\d-|mended-)/.test(d) && now - lstatSync(path.join(by, d)).mtimeMs >= WEEK) rmSync(path.join(by, d), { recursive: true, force: true }); } catch { /* none, or not now */ }
  try {
    for (const n of readdirSync(br)) if (/^logins-before-lock\.part-\w{6}$/.test(n)) rmSync(path.join(br, n), { recursive: true, force: true });
    if (!existsSync(dir) || now - statSync(dir).mtimeMs < WEEK) return false;   // no age, no deleting
    const part = mkdtempSync(dir + '.part-'); renameSync(dir, path.join(part, 'x'));   // its name goes first: half deleted, it must never look kept
    rmSync(part, { recursive: true, force: true });
    return true;
  } catch { return false; }   // macOS would not: tried again at the next check
}

/** Shell, for both scripts that change Samara's insides. Samara is closed every time (`running` and
 *  `still_there` are theirs: is Samara open, and is the app in its place still the one this script is about).
 *  `keep_logins <new app>`: BEFORE a change that goes into the lock, the logins are copied aside. The folder gets its name
 *  only once every copy is made, and a failure stops the change, so "kept" always means whole.
 *  `ready_logins <app coming in>`: going back out of the lock, every kept login is copied beside its place; nothing changes
 *  yet, and it fails when they are gone (or the disk is full).
 *  `go_back`: the logins, then the app, each by renames that are whole at every moment: should the power go, Samara is
 *  there, and never an engine without the lock on locked logins (the locked one reads both kinds). 0: done. 1: it could
 *  not, and everything is as it was. 3: another going back is at it. 2: the undo failed too, so nothing may be opened: every file is still there (.was).
 *  `exchange <a> <b>`: two folders change places in one step of the Mac's own (renameatx_np, RENAME_SWAP). */
export const loginsShell = (data: string): string => `DATA=${data}; KEPT="$BR/${OLD_LOGINS}"; PUTBY="${PUT_BY}"; LOGINS=""; DONE=""; LINKED=""; KEEP=""; NOWL=""; NOWIS=""
NL='
'
# locked, open, or unknown (it could not be read, or is not whole): unknown never counts as either.
state() {
  local L; L="$(ls "$1/Contents/Resources" 2>/dev/null)" || { echo unknown; return 0; }
  case "$NL$L$NL" in *"\${NL}app.asar$NL"*) echo locked ;; *"\${NL}app$NL"*) echo open ;; *) echo unknown ;; esac
}
sealed() { [ "$(state "$1")" = locked ]; }
# Its program and every helper of it are there and may be run: one that cannot start never takes the place of one that does.
runs() {
  local IFS="$NL" P f; [ -x "$1/Contents/MacOS/Electron" ] && P="$(find "$1/Contents" -path '*/MacOS/*' -type f -print)" && [ -n "$P" ] || return 1
  for f in $P; do [ -x "$f" ] || return 1; done
}
# A login folder or file that only points somewhere else is not followed, and not passed over either; nor is one spelled in
# another case, which the Mac takes for the same: then there is no list. A look that fails is no list too.
login_files() { ( cd "$1" 2>/dev/null || exit 1; L="$(find . -maxdepth 3 \\( -type l \\( -path ./Network -o -path ./Partitions -o \\( -path './Partitions/*' ! -path './Partitions/*/*' \\) -o -name 'Cookies*' \\) -o -ipath ./network ! -path ./Network -o -ipath ./partitions ! -path ./Partitions -o -iname 'cookies*' ! -name 'Cookies*' -o -iname 'cookies-journal*' ! -name 'Cookies-journal*' -o -iname 'cookies*.was' ! -name 'Cookies*.was' -o -iname 'cookies*.kept' ! -name 'Cookies*.kept' \\) -print -o -type d ! -name . ! -path ./Network ! -path ./Partitions ! -path './Partitions/*' -prune)" || exit 1
  [ -z "$L" ] || exit 1; find . -maxdepth 3 -type d ! -name . ! -path ./Network ! -path ./Partitions ! -path './Partitions/*' -prune -o -type f \\( -name "Cookies$2" -o -name "Cookies-journal$2" \\) -print ); }
# Every Samara from before the guard that lies anywhere in the folder of the updates (kept to go back to, put away, made
# ready and forgotten) may not be run, looked at and not taken for granted: asked for before the logins are locked, and
# again when going back did not work. Known by its program and its code, never by a name: the older updates renamed them.
# Links are followed, an engine by itself has no Samara in it, and the one in its place (castLabs' check leaves a link to
# it) is not a spare. The guard only knows a copy that really is in this folder, so one that is elsewhere counts as without
# it, and a place where copies are kept may not be a link. A look that fails is a no.
rest() {
  local IFS="$NL" L f c r
  L="$(find -H "$BR" -maxdepth 2 -type l \\( -ipath "$BR/rollback*" -o -ipath "$BR/old*" -o -ipath "$BR/staged*" \\) -print)" && [ -z "$L" ] || return 1
  L="$(find -L "$BR" -ipath '*/MacOS/Electron' -print)" || return 1
  for f in $L; do
    c="\${f%/*/*}"; [ ! "$c" -ef "$APP/Contents" ] || continue
    [ ! -e "$c/Resources/app.asar" ] || continue
    # 3: no Samara in it at all. 0: it is really in this folder, where the guard looks (spare). 1: it is not, or nobody can say.
    r=0; /usr/bin/perl -MCwd=realpath -e 'my ($c, $br) = @ARGV; if (!stat "$c/Resources/app") { exit($!{ENOENT} ? 3 : 1); }
      my ($a, $b) = (realpath($c), realpath($br)); exit(defined $a && defined $b && index($a, "$b/") == 0 && lc($a) !~ m{^\\Q\\L$b\\E/engines/} ? 0 : 1);' "$c" "$BR" || r=$?
    [ "$r" != 3 ] || continue
    [ "$r" != 0 ] || ! grep -q 'const spare = ' "$c/Resources/app/src/maclock.ts" 2>/dev/null || continue
    chmod a-x "$f" 2>/dev/null || true
    /usr/bin/perl -e 'my @s = stat $ARGV[0]; exit(@s && !($s[2] & 0111) ? 0 : 1)' "$f" || return 1
  done
  # Nor may one be running that was started from here before that: it would go on, and it knows nothing of the lock.
  /usr/bin/perl -e 'my ($any, $on) = (0, 0); open(my $p, "-|", "/bin/ps", "-axww", "-o", "command=") or exit 2;
    while (<$p>) { $any = 1; $on = 1 if m{^\\Q$ARGV[0]\\E/.*/MacOS/}i; } close($p) or exit 2; exit($any && !$on ? 0 : 1);' "$BR" || return 1
}
# Every way into the lock, an update or a going back: the one that leaves will wait among the updates, so it has the guard
# itself, and no other one there can be run. An update asked for before a going back could find an older one in its place.
into_lock() { grep -q 'const spare = ' "$APP/Contents/Resources/app/src/maclock.ts" 2>/dev/null && rest; }
# Nobody still watches over an update from before this one: the watch of a version from before the lock puts the one before
# back by itself, without the logins and without asking whether it still may. Not to be told is a no.
alone() { /usr/bin/perl -e '${WATCH}' "$DIR" $$; }
fit() { runs "$1" && codesign --verify --deep "$1" >/dev/null 2>&1 && case "$(state "$1")" in open|locked) ;; *) return 1 ;; esac; }
# What is in each of the files, in one fixed order.
sums() { ( cd "$1" && IFS="$NL" && shasum -a 256 $(printf '%s\\n' "$2" | sort) </dev/null ); }
copy_logins() {
  local IFS="$NL" f
  # Always a new file: one that is there already could be a second name of his login, and would take it along.
  for f in $3; do mkdir -p "$2/$(dirname "$f")" && rm -f "$2/$f$4" && [ ! -e "$2/$f$4" ] && [ ! -L "$2/$f$4" ] && cp -p "$1/$f" "$2/$f$4" || return 1; done
}
drop_kept() { local IFS="$NL" f; for f in $KEEP; do rm -f "$DATA/$f.kept"; done; }
keep_logins() {
  case "$(state "$APP") $(state "$1")" in "open locked") ;; "open open"|"locked locked"|"locked open") return 0 ;; *) return 1 ;; esac
  # Left by a going back that had finished: not to be taken for logins that wait to come back.
  NOWL="$(login_files "$DATA" .was)" || return 1
  put_by || return 1
  NOWL="$(login_files "$DATA" .was)" && [ -z "$NOWL" ] || return 1
  KEEP="$(login_files "$DATA" "")" || return 1
  # A folder of its own each time: nothing that is there already is cleared for it, whatever its name.
  local N PART; PART="$(mktemp -d "$KEPT.part-XXXXXX")" && [ -d "$PART" ] || return 1
  copy_logins "$DATA" "$PART" "$KEEP" "" && sums "$PART" "$KEEP" > "$PART/sums" && printf '%s' "$DATA" > "$PART/whole" && N="$(stat -f %i "$PART")" && [ -n "$N" ] && put_by_kept && mv "$PART" "$KEPT" && [ "$(stat -f %i "$KEPT")" = "$N" ] && return 0   # it, not one inside an earlier one
  rm -rf "$PART"; return 1
}
# The ones kept the time before are not deleted for the new ones: they go to the same folder, and keep their own week.
put_by_kept() {
  local TO
  [ -e "$KEPT" ] || return 0
  [ ! -L "$BR/$PUTBY" ] && mkdir -p "$BR/$PUTBY" && chmod 700 "$BR/$PUTBY" && TO="$(mktemp -d "$BR/$PUTBY/$(date +%Y-%m-%d-%H%M%S)-XXXXXX")" && [ -d "$TO" ] && mv "$KEPT" "$TO/before-lock" && { touch -r "$TO/before-lock" "$TO" || true; }   # the week they had, not a new one
}
# The locked ones out of use (.was) leave the profile, each time for a folder of their own that is kept a week.
put_by() {
  local IFS="$NL" f g TO; [ -n "$NOWL" ] || return 0
  [ ! -L "$BR/$PUTBY" ] || return 1
  mkdir -p "$BR/$PUTBY" && chmod 700 "$BR/$PUTBY" && TO="$(mktemp -d "$BR/$PUTBY/$(date +%Y-%m-%d-%H%M%S)-XXXXXX")" && [ -d "$TO" ] || return 1
  for f in $NOWL; do g="\${f%.was}"; mkdir -p "$TO/$(dirname "$g")" && mv "$DATA/$g.was" "$TO/$g" || return 1; done
}
# One rename, one delete, by a helper that does nothing once this script has died: Samara may have his logins open by then.
step_out() { /usr/bin/perl -e 'exit 1 if getppid() != $ARGV[2]; exit(rename($ARGV[0], $ARGV[1]) ? 0 : 1)' "$1" "$2" $$; }
gone() { /usr/bin/perl -e 'exit 1 if getppid() != $ARGV[1]; exit(unlink($ARGV[0]) || $!{ENOENT} ? 0 : 1)' "$1" $$; }
# The one put by (.was) takes its place back. Two names of the same file: only the second name goes.
was_back() {
  # Only a plain "not there" is not there: anything else stops the undo, before a journal could go back alone.
  /usr/bin/perl -e 'my ($at, $me) = @ARGV; my $was = "$at.was"; exit 1 if getppid() != $me;
    my @w = stat $was; if (!@w) { exit 1 if !$!{ENOENT}; my @a = stat $at; exit(@a ? 0 : 1); }
    my @a = stat $at; exit 1 if !@a && !$!{ENOENT};
    if (@a && $a[0] == $w[0] && $a[1] == $w[1]) { unlink $was; exit 0; }   # it is in its place, which is what counts
    exit(rename($was, $at) ? 0 : 1);' "$DATA/$1" $$
}
ready_logins() {
  LOGINS=""
  # One that was just put in and cannot be read now is what it was then (NOWIS; still_there saw it is that one). A locked
  # one may come back whatever is here: it reads both kinds of logins. An open one never does without knowing.
  local A; A="$(state "$APP")"; [ "$A" != unknown ] || A="\${NOWIS:-unknown}"
  case "$A $(state "$1")" in "locked open") ;; "open open"|"locked locked"|"open locked"|"unknown locked") return 0 ;; *) return 1 ;; esac
  [ -d "$KEPT" ] && [ -d "$DATA" ] || return 1
  local IFS="$NL" WASL
  # A going back cut short is mended by Samara itself as it starts (mendLogins), never here: it may have been used since.
  WASL="$(login_files "$DATA" .was)" && [ -z "$WASL" ] || return 1
  KEEP="$(login_files "$KEPT" "")" && NOWL="$(login_files "$DATA" "")" || return 1
  # Said to be whole when it was made (it may be empty: a new profile has no logins yet), and of this very profile.
  [ "$(cat "$KEPT/whole" 2>/dev/null)" = "$DATA" ] || return 1
  # And each is still the very one that was kept.
  local SUMS; SUMS="$(sums "$KEPT" "$KEEP")" && [ "$(cat "$KEPT/sums" 2>/dev/null)" = "$SUMS" ] || return 1
  # A kept one that is the login of now under a second name is not the one from before the lock.
  /usr/bin/perl -e 'my $k = shift; my $d = shift; my (%now, $kept); for (@ARGV) { if ($_ eq "--") { $kept = 1; next; } my @s = stat(($kept ? $k : $d) . "/$_") or exit 1;
    if ($kept) { exit 1 if $now{"$s[0] $s[1]"}; } else { $now{"$s[0] $s[1]"} = 1; } }' "$KEPT" "$DATA" $NOWL -- $KEEP || return 1
  copy_logins "$KEPT" "$DATA" "$KEEP" .kept || { drop_kept; return 1; }
  LOGINS=ready
}
put_logins() {
  [ "$LOGINS" = ready ] || return 0
  local IFS="$NL" f
  DONE=""; LINKED=""
  # The second names are free, asked one by one: undoing may only ever put back what was put there now.
  /usr/bin/perl -e 'for (@ARGV) { exit 1 if lstat("$_.was") || !$!{ENOENT}; }' $(for f in $NOWL; do printf '%s\\n' "$DATA/$f"; done) || { drop_kept; return 1; }
  # On the disk before the first login moves, so a cut at any moment after it is seen at the next start (mendIfCut).
  # Always a new file (noclobber): the name could be a second one of a login. Nothing waits yet, so an earlier one may go.
  { rm -f "$DATA/${MOVED}" && ( set -C; printf '%s\\n' "$NOWL" > "$DATA/${MOVED}" ) && sync; } || { rm -f "$DATA/${MOVED}"; drop_kept; return 1; }
  # Nothing is deleted here, not even a second name, so a helper that outlives this script has nothing to delete either.
  # First out of the way, in one rename each: the journals, then the logins made since the lock that no kept one replaces
  # (an engine without it could not read them). A login file that is replaced gets a second name (no copy, so a full disk
  # is no matter), and the kept one takes its place.
  local J; for J in yes no; do for f in $NOWL; do
    case "$f" in *-journal) [ $J = yes ] || continue ;; *) [ $J = no ] || continue ;; esac
    # Written down first: a step that was done but said it was not is undone too.
    LINKED="$LINKED$NL$f"
    case "$J$NL$KEEP$NL" in no*"$NL$f$NL"*) ln "$DATA/$f" "$DATA/$f.was" ;; *) step_out "$DATA/$f" "$DATA/$f.was" ;; esac || { undo_logins; return $?; }
  done; done
  # A kept journal only once its own login file is in: beside a locked one it could be played into it.
  for J in no yes; do for f in $KEEP; do
    case "$f" in *-journal) [ $J = yes ] || continue ;; *) [ $J = no ] || continue ;; esac
    DONE="$DONE$NL$f"; mv -f "$DATA/$f.kept" "$DATA/$f" || { undo_logins; return $?; }
  done; done
}
undo_logins() {
  [ "$LOGINS" = ready ] || return 1
  local IFS="$NL" f
  # Where nothing was before, the kept one goes; then each locked one takes its place back.
  for f in $DONE; do case "$NL$NOWL$NL" in *"$NL$f$NL"*) ;; *) gone "$DATA/$f" || return 2 ;; esac; done
  # A login file before its journal, as in mendLogins: a journal back too early would be taken for a stale one there.
  for f in $LINKED; do case "$f" in *-journal) ;; *) was_back "$f" || return 2 ;; esac; done
  for f in $LINKED; do case "$f" in *-journal) was_back "$f" || return 2 ;; esac; done
  drop_kept; return 1
}
exchange() {
  [ -d "$1" ] && [ -d "$2" ] || return 1
  local A B N; A="$(stat -f %i "$1")" && B="$(stat -f %i "$2")" && [ -n "$A" ] && [ -n "$B" ] || return 1
  # Not when this script has died meanwhile (it is not its parent any more): Samara may be opening by then.
  /usr/bin/perl -e 'exit 1 if getppid() != $ARGV[2]; exit(syscall(488, -2, $ARGV[0], -2, $ARGV[1], 2) == 0 ? 0 : 1)' "$1" "$2" $$ 2>/dev/null && return 0
  # It may have done it and died before saying so: which one is there now decides.
  N="$(stat -f %i "$1")" || return 2
  [ "$N" != "$B" ] || return 0
  [ "$N" = "$A" ] && return 1
  return 2
}
# One at a time, his click or the watch after an update: the Mac's own lock (flock, on descriptor 9). Every helper inherits
# it, so it is held until the last of them has ended, even when this script has died. The note beside it (moving, in the profile)
# tells a Samara that starts to look at the lock (moving, above). go_back answers 3 when another one is at it, or was.
# Around every change of the app in its place, forward (macupdate.ts) and back: taken before the last look at what is there.
HELD=no
hold() {
  [ "$HELD" = no ] || return 0
  exec 9>>"$DATA/moving.lock" || return 1
  /usr/bin/perl -e 'open(my $f, ">>&=9") or exit 2; exit(flock($f, 6) ? 0 : 1)' || { exec 9>&-; return 1; }
  # Never a folder with something in it: that is not our note.
  { { rm -f "$DATA/moving" 2>/dev/null || rmdir "$DATA/moving"; } && rm -f "$DATA/moved-at" && ( set -C; : > "$DATA/moved-at" ) && echo $$ > "$DATA/moving"; } || { exec 9>&-; return 1; }
  HELD=yes
}
# Always before Samara is opened: it would inherit the lock, and would close again at the note.
# The time first: a Samara that began to start before this moment closes again (early).
let_go() { [ "$HELD" = yes ] || return 0; ! touch "$DATA/moved-at" || rm -f "$DATA/moving" || true; exec 9>&-; HELD=no; }
# Every login that may have moved is in its place, looked at and not taken for granted: nothing to mend at the next start.
settled() {
  local IFS="$NL"; [ "$LOGINS" = ready ] || return 0
  /usr/bin/perl -e 'for my $f (@ARGV) { my @w = stat "$f.was"; if (!@w) { exit 1 if !$!{ENOENT}; next; }
    my @a = stat $f; exit 1 unless @a && $a[0] == $w[0] && $a[1] == $w[1]; }' $(for f in $NOWL; do printf '%s\\n' "$DATA/$f"; done) || return 0
  rm -f "$DATA/${MOVED}" || true
}
go_back() { local r=0; hold || return 3; if still_there; then change_back || { r=$?; rest || true; }; settled; else r=3; fi; let_go; return $r; }
change_back() {
  local OLDC="$BR/rollback/Samara.app/Contents" NOWC="$APP/Contents" IFS="$NL" f r=0
  [ -d "$OLDC" ] && [ -d "$NOWC" ] || return 1
  # After an update too: the new one may only have been closed by hand in its first minute, and is fine.
  # One from before the guard rests while it waits (restOld): going back is the one that wakes it, and only from a Samara
  # that is open. While the logins are locked it is never woken, so a cut at any moment leaves none that could open them.
  if [ -f "$OLDC/MacOS/Electron" ] && [ ! -x "$OLDC/MacOS/Electron" ]; then
    [ "$(state "$APP")" = open ] || { echo "The one before is from before the lock and stays at rest."; return 1; }
    chmod 755 "$OLDC/MacOS/Electron" || return 1
  fi
  fit "$BR/rollback/Samara.app" || { echo "The one before is damaged and would not start."; return 1; }
  local NOWS; NOWS="$(state "$APP")"; [ "$NOWS" != unknown ] || NOWS="\${NOWIS:-unknown}"
  case "$NOWS $(state "$BR/rollback/Samara.app")" in
    "open locked") into_lock || { echo "An older Samara could still be opened."; return 1; } ;;
    "unknown locked") rest || { echo "An older Samara could still be opened."; return 1; } ;;
    "open open"|"locked open"|"locked locked") ;;
    *) return 1 ;;
  esac
  ready_logins "$BR/rollback/Samara.app" || return $?
  if running; then drop_kept; return 1; fi
  put_logins || return $?
  # Once more, right before the change: it may have been damaged while the logins were moved.
  fit "$BR/rollback/Samara.app" || { undo_logins; return $?; }
  exchange "$NOWC" "$OLDC" || r=$?
  [ "$r" != 2 ] || return 2
  [ "$r" = 0 ] || { undo_logins; return $?; }
  [ "$LOGINS" != ready ] || put_by || true
  return 0
}
WAS=unknown; case "$(state "$APP")" in locked) WAS=yes ;; open) WAS=no ;; esac`;
