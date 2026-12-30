# Samara Player (Mac)

Samara's mini player as its own small native Mac app: just the player, no browser window, no Dock icon. Closing it quits it.

- **Same look, to the pixel.** It shows Samara's own player pages (`pages/miniplayer.html`, `pages/playermenu.html`) in a Swift window. The build copies them in, so change them in `pages/` and rebuild.
- **Same music.** Spotify on this Mac (AppleScript), and through Spotify's Web API anything else on the account: phone, PC, speakers, TV. Steering other devices needs Premium.
- **It plays, too.** While it is open and the Mac is awake, "Samara Player" is in Spotify's device list on the phone: tap it and the music plays on this Mac, with the Spotify app closed. It is Spotify's own Web Playback SDK in a page that is never shown. Needs Premium, and is for personal use only (Spotify's terms).
- **Any size** (sheet 127). Pull any edge or corner; it stops where you let go. Parts leave as it shrinks, down to just the cover, and the picture and bars take the room as it grows. Double-click folds it to the strip and back. *Big letters* in the ··· menu draws everything half as big again. Where things go at each size is `pages/player/sizes.js`; the PC's player keeps its one size.
- **One player.** It shares Samara's `player.json` (picture, bars, lyrics, idle, place, size, fold) and `spotify.json` (the sign-in) on this Mac. Once it is installed, Samara's own "Music player" (the Dock menu, the tools key, the ☰ menu) opens it on the Mac (`src/macplayerapp.ts`). The PC keeps Samara's own player.

## Build

Needs only Apple's Command Line Tools (`xcode-select --install`).

```sh
macplayer/build.sh        # self-test, build, install to ~/Applications
macplayer/build.sh test   # only the self-test
```

## Open it

- Spotlight: type `Samara Player`
- Its link, from the terminal or anywhere a link works: `open samara://player`

The first time, macOS asks whether Samara Player may control Spotify. Say OK, or it can only show your other devices.

## Pieces

| File | What it is | Ported from |
|---|---|---|
| `Sources/main.swift` | the app: open the player, bring it forward when opened again | |
| `Sources/Player.swift` | the player and menu windows, the page's doors (`window.player`), the fold's spring | `src/miniplayer.ts`, `src/playerpreload.cjs` |
| `Sources/Feed.swift` | Spotify on this Mac, the Web API poller, the one now-playing stream | `src/macspotify.ts`, `src/connect.ts`, `src/musicwire.ts` |
| `Sources/Speaker.swift`, `Pages/speaker.*` | playing on this Mac: the hidden page, and getting back into Spotify's list after sleep or a lost network | |
| `Sources/Spotify.swift` | the Web API, covers, the PKCE sign-in on 127.0.0.1:47835 | `src/spotify.ts` |
| `Sources/Lyrics.swift` | lyrics from LRCLIB | `src/lyrics.ts` |
| `Sources/Logic.swift` | the plain rules (settings, keys, parsing) | `src/playercmd.ts`, `src/connect.ts`, `src/lyrics.ts` |
| `Tests/main.swift` | the self-test: Samara's own test cases for those rules | `test/*.test.ts` |

`SAMARA_PLAYER_DEBUG=1` logs every message between the app and its pages.
