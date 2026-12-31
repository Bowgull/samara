// Samara's update engine on the Mac (2026-10-29): the script his UPDATE key runs for a release from GitHub.
// The same steps as the PC-made script (src/Core/src/macsetup.ts, build_app and the swap), only Samara's own part, and
// from a bundle this Samara already checked against his release seal. Made here, by the running Samara, never fetched.
//
//   prepare  the new Samara made beside the old one, in the background (a clone of this one, the new code put in;
//            or, for a new engine, castLabs' engine already signed for video, with this Samara's own insides put in)
//   swap     Restart now (or overnight): Samara closes, the insides change places, the old ones kept in rollback/,
//            Samara opens again; if the new one does not start, the old one goes back by itself.
import { nameHere, idHere, macHome } from './dirs.ts';
import { loginsShell } from './maclock.ts';

/** bundle: Samara's new code (a sealed release), or '' when only the engine changes. engine: castLabs' Electron.app,
 *  already checked against its seal and signed for video (evs.ts), when the engine changes. One script either way. */
export interface MacUpdate { bundle: string; version: string; commit: string; engine?: { app: string; version: string; locked?: boolean };
  /** The folder it is made in: 'staged' (the one Restart now puts in), or 'staged-next' (sheet 114: a newer one made
   *  behind the ready one, which keeps its key; it moves to 'staged' once it is ready). */
  stage?: 'staged' | 'staged-next';
  /** Where and as what (2026-11-25, dirs.ts): his existing folder and the app's old name and id on a Mac that had the
   *  old Samara, so the Keychain still opens his logins. Tests pass their own. */
  where?: { dir: string; name: string; id: string } }
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function macUpdateScript(o: MacUpdate): string {
  const e = o.engine;
  const w = o.where ?? { dir: macHome(), name: nameHere(), id: idHere() };
  if (!/^[A-Za-z]+$/.test(w.name) || !/^[a-z.]+$/.test(w.id)) throw new Error('not a name');
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(o.version) || !/^[0-9a-f]{12,40}$/.test(o.commit)) throw new Error('not a release');
  if (o.bundle ? !o.bundle.endsWith('.tgz') : !e) throw new Error('not a release');
  if (e && (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(e.version) || !e.app.endsWith('/Electron.app'))) throw new Error('not an engine');
  const slot = o.stage ?? 'staged';
  if (slot !== 'staged' && slot !== 'staged-next') throw new Error('not a stage');
  const installed = JSON.stringify({ version: o.version, commit: o.commit.slice(0, 12), status: 'trial', from: 'github', ...(e ? { engine: e.version } : {}) });
  const stage = e ? `${o.version}+${e.version}${e.locked ? '+locked' : ''}` : o.version;
  return `#!/bin/bash
# Samara ${o.version} from GitHub, sealed with his release key. Written by Samara itself (src/Shell/src/macupdate.ts).
set -e
PHASE="$1"; VERSION=${q(stage)}; BUNDLE=${q(o.bundle)}; ENGINE=${q(e?.app ?? '')}; EV=${q(e?.version ?? '')}; LOCK=${e?.locked ? 'yes' : 'no'}
DIR=${q(w.dir)}; BR="$DIR/browser"; APP="$HOME/Applications/Samara.app"
RB="$BR/rollback"; STAGE="$BR/${slot}"; NODE_DIR="$DIR/node"
LSR=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
case "$PHASE" in prepare|swap) ;; *) echo "prepare or swap"; exit 2 ;; esac
# Opening Samara again (2026-10-30, seen on his Mac on Oct 29: \`open -a\` answered -600 "procNotFound" while the old
# Samara was still closing, and with \`set -e\` the script stopped there: Samara stayed closed for hours and the check
# below never ran). Tried a few times, then the app's own program is started directly; never fatal.
# Only a plain "none" (1) means closed: when the Mac cannot say, it counts as running and nothing is moved.
running() { local r=0; pgrep -f "Applications/Samara.app/Contents/MacOS/" >/dev/null 2>&1 || r=$?; [ "$r" != 1 ]; }
launch() {
  # open -a can answer yes while it only woke the old Samara as it closed: it counts once Samara is seen running.
  for i in 1 2 3 4 5; do open -a "$APP" >/dev/null 2>&1 && { for j in 1 2 3 4 5 6 7 8 9 10; do running && return 0; sleep 1; done; }; sleep $i; done
  BIN="$APP/Contents/MacOS/$(ls "$APP/Contents/MacOS" 2>/dev/null | head -1)"
  [ -x "$BIN" ] && { nohup "$BIN" >/dev/null 2>&1 & disown; return 0; }
  echo "Samara could not be opened again."; return 0
}
# Deletes an old copy of Samara for good (2026-11-20).
# macOS 13's App Management can refuse to delete inside an app bundle (2026-10-30: "rm: ... Permission denied"), while
# moving the folder is still allowed: a copy it refuses waits in browser/old and is deleted again on every update.
# THE ONE RULE (2026-12-30): no copy of Samara is deleted until the one in use has run well for a minute. Until then an old
# copy only moves into browser/old. "trying" is there from right before a new one goes in until Samara (markGood) takes it
# away; anything that cannot be read counts as not proven.
OLD="$BR/old"
GOOD=no
# Marked good, in a record that is whole (one line, from { to }): one cut off half way says nothing.
good_now() { local J; J="$(cat "$BR/installed.json" 2>/dev/null)" || return 1; case "$J" in '{'*'"status":"good"'*'}') ;; *) return 1 ;; esac; }
proven() {
  # While a new one is being put in: not before the watch below has seen it marked good.
  local L; [ "$PHASE" != swap ] || [ "$GOOD" = yes ] || return 1
  L="$(ls -a "$BR" 2>/dev/null)" || return 1
  case $'\\n'"$L"$'\\n' in *$'\\ntrying\\n'*) return 1 ;; *$'\\ninstalled.json\\n'*) ;; *) return 1 ;; esac
  good_now
}
retire() {
  [ -e "$1" ] || return 0
  # Its place is empty first, in one step: one half deleted must never be taken for a whole one (the power can go).
  local T="$OLD/$2 $(date +%Y-%m-%d-%H%M%S)-$$"
  mkdir -p "$OLD" && mv "$1" "$T" 2>/dev/null || true
  [ -e "$1" ] && return 1
  proven || return 0
  rm -rf "$T" 2>/dev/null || true
  if [ ! -e "$T" ]; then rmdir "$OLD" 2>/dev/null || true; return 0; fi
  echo "macOS would not let Samara delete an old copy; it waits in $OLD and is tried again on the next update."; return 0
}
clear_old() { [ -d "$OLD" ] && proven || return 0; rm -rf "$OLD" 2>/dev/null || echo "Old copies still wait in $OLD (macOS would not let Samara delete them)."; return 0; }
# The staged folder belongs to one script at a time (flock on descriptor 8, inherited by every helper like the one in
# maclock.ts): the one that makes a new Samara there, or the one that puts it in.
hold_stage() {
  mkdir -p "$BR" && exec 8>>"$STAGE.lock" || return 1   # a new Mac has no folder yet
  /usr/bin/perl -e 'open(my $f, ">>&=8") or exit 2; exit(flock($f, 6) ? 0 : 1)' || { exec 8>&-; return 1; }
}
let_stage() { exec 8>&-; }
# The app that was in use before ($OLDIN, its number on the disk) goes to rollback, from wherever it waits: the staged
# place it changed into, or browser/old when a newer one was being made there since. Anything else is left alone.
keep_old() {
  local d; [ -n "$OLDIN" ] || return 1
  for d in "$STAGE" "$OLD"/*; do
    [ "$(stat -f %i "$d/Samara.app/Contents" 2>/dev/null)" = "$OLDIN" ] || continue
    retire "$RB/Samara.app" previous || true
    mkdir -p "$RB/Samara.app" && [ ! -e "$RB/Samara.app/Contents" ] && mv "$d/Samara.app/Contents" "$RB/Samara.app/Contents"; return $?
  done; return 1
}
[ "$PHASE" = "swap" ] && trap 'let_stage; let_go; launch' EXIT
# Phase 1 (2026-11-24): signing fails closed. His own identity, else an ad-hoc signature; neither, and the update stops.
sign_app() { codesign --force --deep -s "Samara on this Mac" "$1" >/dev/null 2>&1 || codesign --force --deep -s - "$1" >/dev/null 2>&1; }
node_bin() { if [ -x "$NODE_DIR/bin/node" ]; then echo "$NODE_DIR/bin/node"; else command -v node; fi; }
${loginsShell(`"$HOME/Library/Application Support/${w.name}"`)}
npm_bin() { if [ -x "$NODE_DIR/bin/npm" ]; then echo "$NODE_DIR/bin/npm"; else command -v npm; fi; }

if [ "$PHASE" = "prepare" ]; then
  # Held until this is all done: what is made here never changes under an update that puts it in, nor the other way round.
  hold_stage || { echo "That folder is still in use by another update; tried again later."; exit 1; }
  WAS=unknown; case "$(state "$APP")" in locked) WAS=yes ;; open) WAS=no ;; esac
  [ -z "$BUNDLE" ] || [ -f "$BUNDLE" ] || { echo "The release bundle is missing."; exit 1; }
  [ -z "$ENGINE" ] || [ -f "$ENGINE/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/Electron Framework.sig" ] || { echo "The new engine is not signed for video."; exit 1; }
  # A copy staged before (an update he never pressed, or one that failed half way) is deleted (retire, above). The
  # version mark goes first, so a half-made copy can never be swapped in (2026-10-30: a refused delete once left a
  # half-made copy labelled ready).
  # Locked once, locked for good: a locked login cannot be read by an engine without the lock (maclock.ts).
  [ "$WAS" != unknown ] || { echo "Samara could not be read; tried again later."; exit 1; }
  [ "$WAS" = yes ] && [ -n "$ENGINE" ] && [ "$LOCK" = no ] && { echo "This engine is not locked and his logins are; this Samara stays as it is."; exit 1; }
  [ "$WAS" = yes ] && LOCK=yes
  rm -f "$STAGE/version"
  clear_old
  retire "$STAGE" staged
  [ -e "$STAGE" ] && { echo "An older staged copy could not be moved out of the way."; exit 1; }
  mkdir -p "$STAGE"; NEWAPP="$STAGE/Samara.app"
  if [ -n "$ENGINE" ]; then
    # A new engine: castLabs' own app (signed for video), with this Samara's insides (its code and libraries) put in,
    # and the same name and identity as before, so his logins, history and default-browser choice carry over.
    ditto "$ENGINE" "$NEWAPP"; RES="$NEWAPP/Contents/Resources"; mkdir -p "$RES/app"
    [ "$WAS" = yes ] || ditto "$APP/Contents/Resources/app" "$RES/app"
    printf '%s' "castlabs-$EV" > "$RES/samara-engine"
    PL="$NEWAPP/Contents/Info.plist"; PB=/usr/libexec/PlistBuddy
    $PB -c "Set :CFBundleName ${w.name}" -c "Set :CFBundleIdentifier ${w.id}" "$PL"
    $PB -c "Set :CFBundleDisplayName Samara" "$PL" >/dev/null 2>&1 || $PB -c "Add :CFBundleDisplayName string Samara" "$PL"
    $PB -c "Delete :CFBundleURLTypes" "$PL" >/dev/null 2>&1 || true
    $PB -c "Add :CFBundleURLTypes array" -c "Add :CFBundleURLTypes:0 dict" -c "Add :CFBundleURLTypes:0:CFBundleURLName string Web site URL" -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string http" -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:1 string https" "$PL"
  else
    # A copy-on-write clone of the Samara here (instant on the Mac's disk): the engine, the icon and the signature stay.
    cp -cR "$APP" "$NEWAPP" 2>/dev/null || ditto "$APP" "$NEWAPP"
    RES="$NEWAPP/Contents/Resources"
  fi
  if [ "$WAS" = yes ]; then
    # Only from a Samara nobody changed since it was signed here: a changed one gives nothing to the next, which is then
    # made whole from the sealed release and fresh libraries.
    if codesign --verify --deep "$APP" >/dev/null 2>&1; then
    OPEN="$APP/Contents/Resources/samara-asar.ts"
    "$(node_bin)" --no-warnings "$OPEN" unpack "$APP/Contents/Resources/app.asar" "$RES/app" || { echo "Samara's sealed code could not be opened."; exit 1; }
    elif [ -n "$BUNDLE" ]; then mkdir -p "$RES/app"; echo "This Samara's files were changed; the new one is made from the release alone."
    else echo "This Samara's files were changed; a new engine waits for the next release."; exit 1; fi
    rm -f "$RES/app.asar"
  fi
  OLDLOCK="$(shasum -a 256 "$RES/app/package-lock.json" 2>/dev/null | cut -d' ' -f1)"
  if [ -n "$BUNDLE" ]; then
    rm -rf "$RES/app/src" "$RES/app/pages" "$RES/app/drm" "$RES/app/claude-link"
    tar -xzf "$BUNDLE" -C "$RES/app"
  fi
  NEWLOCK="$(shasum -a 256 "$RES/app/package-lock.json" | cut -d' ' -f1)"
  if [ "$OLDLOCK" != "$NEWLOCK" ] || [ ! -d "$RES/app/node_modules" ]; then
    NPM="$(npm_bin)"; [ -n "$NPM" ] || { echo "No npm on this Mac to install the browser's libraries."; exit 1; }
    ( cd "$RES/app" && PATH="$(dirname "$NPM"):$PATH" "$NPM" ci --omit=dev --ignore-scripts --no-audit --no-fund --cache "$DIR/npm-cache" >"$DIR/npm-browser.log" 2>&1 ) || { echo "Installing the browser's libraries failed."; grep -i error "$DIR/npm-browser.log" | head -6; exit 1; }
  fi
  # Samara's lantern, each size its own pixel art (as the Mac setup makes it), when the release carries it.
  SI="$RES/app/pages/art/samara"; IS="$BR/samara.iconset"
  if [ -f "$SI/samara-unlit-1024.png" ]; then
    rm -rf "$IS"; mkdir -p "$IS"
    for s in 16 32 128 256 512; do d=$((s*2)); cp "$SI/samara-unlit-$s.png" "$IS/icon_$s"x"$s.png"; cp "$SI/samara-unlit-$d.png" "$IS/icon_$s"x"$s@2x.png"; done
    iconutil -c icns "$IS" -o "$RES/electron.icns" >/dev/null 2>&1 || true
  fi
  if [ "$LOCK" = yes ]; then
    cp "$RES/app/src/asar.ts" "$RES/samara-asar.ts"
    SEAL="$("$(node_bin)" --no-warnings "$RES/samara-asar.ts" pack "$RES/app" "$RES/app.asar")" && [ "\${#SEAL}" = 64 ] || { echo "Samara's code could not be sealed."; exit 1; }
    # Sealed code is not a lock by itself: the switches in the engine that was really copied are read too.
    "$(node_bin)" --no-warnings --input-type=module -e 'const { pathToFileURL } = await import("node:url"); const m = await import(pathToFileURL(process.argv[1]).href); process.exit(m.isLocked(process.argv[2]) ? 0 : 1);' "$RES/app/src/maclock.ts" "$NEWAPP/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework" || { echo "The engine in the new Samara is not locked; this Samara stays as it is."; exit 1; }
    rm -rf "$RES/app"; PL="$NEWAPP/Contents/Info.plist"; PB=/usr/libexec/PlistBuddy
    $PB -c "Delete :ElectronAsarIntegrity" "$PL" >/dev/null 2>&1 || true
    $PB -c "Add :ElectronAsarIntegrity dict" -c "Add :ElectronAsarIntegrity:Resources/app.asar dict" -c "Add :ElectronAsarIntegrity:Resources/app.asar:algorithm string SHA256" -c "Add :ElectronAsarIntegrity:Resources/app.asar:hash string $SEAL" "$PL"
  fi
  # castLabs' video signature first, then the Mac's own (castLabs' order): the video one is already in the engine.
  # A copy that cannot be signed, or whose signature does not check out, is never swapped in: the old Samara stays.
  sign_app "$NEWAPP" || { echo "The new Samara could not be signed; this Samara stays as it is."; exit 1; }
  codesign --verify --deep "$NEWAPP" >/dev/null 2>&1 || { echo "The new Samara's signature did not check out; this Samara stays as it is."; exit 1; }
  # A new engine: castLabs' own check on the finished Samara, which must be a real video signature, not the development
  # one every castLabs engine arrives with (2026-10-31: 44.9.3 went in with only that, so Netflix and Prime refuse it).
  if [ -n "$ENGINE" ]; then
    VMP="$("$DIR/evs/bin/python3" -m castlabs_evs.vmp -n verify-pkg "$STAGE" 2>&1)" && ! printf '%s' "$VMP" | grep -qi "development only" \
      || { echo "The new Samara is not signed for video."; printf '%s\n' "$VMP" | tail -2; exit 1; }
  fi
  # Not an app macOS should know: the Dock could take it for his Samara and show a second one.
  touch "$BR/.metadata_never_index"; "$LSR" -u "$NEWAPP" >/dev/null 2>&1 || true
  runs "$NEWAPP" || { echo "The new Samara would not start; it is made again later."; exit 1; }
  printf '%s' "$VERSION" > "$STAGE/version"
  echo "Ready: $VERSION"; exit 0
fi

# swap
# What is ready is whole, and fits the Samara that is here: looked at now, and again under the lock right before the change.
fits() {
  [ -d "$STAGE/Samara.app/Contents" ] && [ "$(cat "$STAGE/version" 2>/dev/null)" = "$VERSION" ] || { echo "Nothing ready to put in."; return 1; }
  runs "$STAGE/Samara.app" || { echo "The one that is ready would not start; this Samara stays as it is."; return 1; }
  case "$(state "$APP")" in locked) WAS=yes ;; open) WAS=no ;; *) echo "Samara could not be read, so nothing was changed."; return 1 ;; esac
  if [ "$WAS" = yes ] || [ "$LOCK" = yes ]; then sealed "$STAGE/Samara.app" || { echo "The one that is ready is not locked; this Samara stays as it is."; return 1; }; fi
}
OLDIN="$(stat -f %i "$APP/Contents")" && [ -n "$OLDIN" ] || { echo "Samara could not be read, so nothing was changed."; exit 1; }
fits || exit 1
intolock() { [ "$WAS" = no ] && ! [ "$(state "$STAGE/Samara.app")" = open ]; }
! intolock || alone || { echo "The update before this one is still being looked after; try again in a few minutes."; exit 1; }
osascript -e 'quit app id "${w.id}"' >/dev/null 2>&1 || true
# A busy Mac can take more than 20 s to close it. Its insides are never moved while it still runs: asked, then told.
for i in $(seq 1 120); do running || break; sleep 0.5; done
if running; then pkill -TERM -f "Applications/Samara.app/Contents/MacOS/" 2>/dev/null || true; for i in $(seq 1 20); do running || break; sleep 0.5; done; fi
if running; then pkill -KILL -f "Applications/Samara.app/Contents/MacOS/" 2>/dev/null || true; sleep 1; fi
running && { echo "Samara did not close, so this Samara stays as it is."; exit 1; }
hold || { echo "Samara is being changed already, so this Samara stays as it is."; exit 1; }
hold_stage || { echo "The new one is still being made ready, so this Samara stays as it is."; exit 1; }
[ "$(stat -f %i "$APP/Contents")" = "$OLDIN" ] || { echo "Another Samara was put in meanwhile, so it stays as it is."; exit 1; }
fits || exit 1
case "$(state "$STAGE/Samara.app")" in locked) NOWLOCK=yes ;; open) NOWLOCK=no ;; *) echo "The one that is ready cannot be read; this Samara stays as it is."; exit 1 ;; esac
# Only what is INSIDE Samara.app changes places, never the folder: the Dock's pin follows the folder.
# Into the lock only when no version from before the guard can be opened by hand on the locked logins.
[ "$NOWLOCK" = no ] || [ "$WAS" = yes ] || alone || { echo "The update before this one is still being looked after; this Samara stays as it is."; exit 1; }
[ "$NOWLOCK" = no ] || { if [ "$WAS" = yes ]; then rest; else into_lock; fi; } || { echo "An older Samara that is kept could not be put to rest, so this Samara stays as it is."; exit 1; }
keep_logins "$STAGE/Samara.app" || { echo "His logins could not be kept safe, so this Samara stays as it is."; exit 1; }
running && { echo "Samara was opened again, so this Samara stays as it is."; exit 1; }
# What goes in is known now, or it does not go in: going back later must not depend on reading it then.
NOWIS="$(state "$STAGE/Samara.app")"; case "$NOWIS" in open|locked) ;; *) echo "The one that is ready cannot be read; this Samara stays as it is."; exit 1 ;; esac
touch "$BR/trying" || { echo "Samara could not be read, so nothing was changed."; exit 1; }
# In one step (maclock.ts), so there is a whole Samara here at every moment, even if the power goes.
exchange "$APP/Contents" "$STAGE/Samara.app/Contents" || { echo "The new Samara could not be put in; this Samara stays as it is."; exit 1; }
NEWIN="$(stat -f %i "$APP/Contents" 2>/dev/null)" || true
# The one before is in the staged place now, so that is not a new one any more. It is deleted from there only once it is
# kept in rollback: when it cannot be moved it stays where it is, and is moved again if the new one does not start.
rm -f "$STAGE/version" || true; KEPTOLD=no
if keep_old && [ -d "$RB/Samara.app/Contents" ]; then KEPTOLD=yes; retire "$STAGE" staged || true; else echo "The one before could not be kept to go back to; it waits in $STAGE."; fi
rm -f "$BR/installed.prev.json" "$BR/installed.json.new"; cp "$BR/installed.json" "$BR/installed.prev.json" 2>/dev/null || rm -f "$BR/installed.prev.json"
printf '%s' ${q(installed)} > "$BR/installed.json.new" && mv -f "$BR/installed.json.new" "$BR/installed.json"
"$LSR" -u "$RB/Samara.app" >/dev/null 2>&1 || true; "$LSR" -f "$APP" >/dev/null 2>&1 || true
[ -n "$BUNDLE" ] && rm -f "$BUNDLE"
trap - EXIT
let_stage; let_go
launch
echo "Update done: $VERSION. Samara is opening again."
# The new Samara marks itself good once it has run a minute. The old one goes back only when the new one really failed:
# it started and then died, or it never started at all in four minutes (2026-10-30, his Mac: under heavy load it took
# about 50 s to appear, the old check looked at 40 s, saw nothing, and put a working update back).
seen=0
for t in 20 20 20 20 20 20 30 30 30 30; do
  sleep $t
  good_now && { GOOD=yes; clear_old; running || launch; exit 0; }
  if running; then seen=1; continue; fi
  [ "$seen" = 1 ] && break
done
# Good or not, he is never left without Samara: a good install that is not running is opened again.
good_now && { GOOD=yes; clear_old; running || launch; exit 0; }
running && exit 0
if [ "$KEPTOLD" = no ] || [ -d "$RB/Samara.app/Contents" ]; then
  # The app and the logins together (go_back): an older engine never opens the locked ones. When it cannot be done, the
  # new one stays, tried once more, and nothing is lost.
  # Run by go_back once no other going back can be at it: only then may the one before still be moved to rollback.
  still_there() {
    [ -n "$NEWIN" ] && [ "$(stat -f %i "$APP/Contents")" = "$NEWIN" ] || return 1
    [ "$KEPTOLD" = yes ] || { hold_stage && keep_old && KEPTOLD=yes; } || echo "The one before could still not be moved; nothing was deleted: look in $STAGE and $OLD."
    let_stage
  }
  r=0; go_back || r=$?
  [ "$r" != 3 ] || { echo "He went back himself meanwhile; nothing more to do."; exit 0; }
  if [ "$r" = 1 ] && ! running; then sleep 5; r=0; go_back || r=$?; fi
  [ "$r" != 2 ] || { echo "The new Samara did not start and the old one could not be put back whole. Nothing was deleted: look in $BR/rollback and $KEPT."; exit 1; }
  [ "$r" = 0 ] || { echo "The new Samara did not start, and the old one could not be put back, so it stays as it was. The logins from before are safe."; launch; exit 1; }
  echo "The new Samara did not start; putting the old one back."
  retire "$RB/Samara.app" previous || true
  if [ -f "$BR/installed.prev.json" ]; then mv "$BR/installed.prev.json" "$BR/installed.json"; else rm -f "$BR/installed.json"; fi
  [ -n "$BUNDLE" ] && echo ${q(o.version)} >> "$BR/failed-updates.txt"
  [ -n "$EV" ] && echo "$EV" >> "$BR/failed-engines.txt"
  launch
fi
exit 0
`;
}
