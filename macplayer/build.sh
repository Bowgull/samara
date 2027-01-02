#!/bin/sh
# Builds Samara Player (Samara's mini player as its own small Mac app) and puts it in ~/Applications, where Spotlight
# finds it. Needs only Apple's Command Line Tools (xcode-select --install). The player's pages are copied in whole
# from ../pages, so the look is Samara's own: change them there, run this again.
#   ./build.sh          build, self-test, install
#   ./build.sh test     only the self-test
set -e
cd "$(dirname "$0")"
OUT=.build
mkdir -p "$OUT"
LOGIC="Sources/Logic.swift Sources/Lyrics.swift Sources/Spotify.swift Sources/MouseWatch.swift"

swiftc -O -o "$OUT/selftest" $LOGIC Tests/main.swift
"$OUT/selftest"
[ "$1" = test ] && exit 0

APP="$OUT/Samara Player.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/pages"
swiftc -O -target x86_64-apple-macos13.0 -o "$APP/Contents/MacOS/SamaraPlayer" Sources/*.swift
cp Info.plist "$APP/Contents/Info.plist"
# only what the two pages load: their html, scripts, css, fonts and art
P=../pages
for f in miniplayer.html miniplayer.js miniplayer.css playermenu.html playermenu.js playermenu.css playerstate.js cockpit.css browser.css menuwood.css; do
  cp "$P/$f" "$APP/Contents/Resources/pages/$f"
done
cp Pages/speaker.html Pages/speaker.js "$APP/Contents/Resources/pages/"     # the page that plays (never shown)
cp -R "$P/player" "$P/fonts" "$APP/Contents/Resources/pages/"
mkdir -p "$APP/Contents/Resources/pages/art"
cp -R "$P/art/browser" "$APP/Contents/Resources/pages/art/"
# Samara's lantern, from the Samara installed on this Mac (left plain if there is none)
ICON="$HOME/Applications/Samara.app/Contents/Resources/electron.icns"
[ -f "$ICON" ] && cp "$ICON" "$APP/Contents/Resources/SamaraPlayer.icns"
codesign --force --sign - "$APP" >/dev/null
rm -rf "$HOME/Applications/Samara Player.app"
ditto "$APP" "$HOME/Applications/Samara Player.app"
rm -rf "$APP"
echo "built and installed ~/Applications/Samara Player.app"
