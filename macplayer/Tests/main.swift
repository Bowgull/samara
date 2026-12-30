// Samara Player's self-test: the same cases as Samara's own tests (test/lyrics.test.ts, connect.test.ts,
// miniplayer.test.ts) for the rules ported to Swift. Run by build.sh before every build; any failure stops the build.
import Foundation

var failed = 0, passed = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
    if ok { passed += 1 } else { failed += 1; print("FAIL (line \(line)): \(what)") }
}

// typed ways in, so the test literals are plain JSON
func prefs(_ j: JSON) -> PlayerPrefs { PlayerPrefs(j) }
func key(_ j: JSON) -> PlayerCmd? { PlayerCmd.check(j) }

// ---------------------------------------------------------------- settings
check(PlayerPrefs(nil) == prefs([:]), "no file gives the defaults")
let d = PlayerPrefs(nil)
check(d.picture == "cover" && d.bars && !d.shade && !d.lyrics && d.idle && d.x == nil, "defaults: cover, bars on, full, lyrics off, idle on")
let old = prefs(["vis": "scene", "scene": "rain"])
check(old.picture == "rain" && old.bars, "an old file's scene is read in")
check(!prefs(["vis": "off"]).bars, "an old file's vis off turns the bars off")
check(prefs(["picture": "nope"]).picture == "cover", "an unknown picture falls back to the cover")
let placed = prefs(["x": 10.4, "y": 20.6, "shade": true, "idle": false])
check(placed.x == 10 && placed.y == 21 && placed.shade && !placed.idle, "place, fold and idle are kept")
check(prefs(["x": true, "y": 3]).x == nil, "a Bool is not a place")

// ---------------------------------------------------------------- the fold's spring
check(springAt(0, response: 0.5, zeta: 0.825) == 0, "spring starts at 0")
check(abs(springAt(2, response: 0.5, zeta: 0.825) - 1) < 0.001, "spring settles at 1")
check((0...40).map { springAt(Double($0) * 0.03, response: 0.5, zeta: 0.825) }.max()! > 1, "spring overshoots a touch")

// ---------------------------------------------------------------- the page's keys
check(key(["op": "toggle"]) == .plain("toggle"), "plain keys pass")
check(key(["op": "toggle", "value": 1]) == nil, "a plain key with a value is refused")
check(key(["op": "seek", "value": 61.27]) == .seek(61.3), "seek is rounded to a tenth")
check(key(["op": "seek", "value": -1]) == nil, "a seek before the start is refused")
check(key(["op": "volume", "value": 0.555]) == .volume(0.56), "volume rounded to a hundredth")
check(key(["op": "volume", "value": 2]) == nil, "volume over 1 is refused")
check(key(["op": "rm -rf"]) == nil, "an unknown key is refused")
check(PlayerCmd.check("toggle") == nil, "a bare string is refused")

// ---------------------------------------------------------------- Spotify on this Mac
let ln = readSpotifyLine("Song\tArtist\tAlbum\tplaying\t12,5\t241000\t64\thttps://i.scdn.co/image/x\n")
check(ln == LocalNow(title: "Song", artist: "Artist", album: "Album", status: "playing", position: 12.5, duration: 241, volume: 0.64, art: "https://i.scdn.co/image/x"), "the AppleScript line is read")
check(readSpotifyLine("a\tb\tc") == nil, "a short line is nothing")
check(readSpotifyLine("a\tb\tc\tkplaying\t1\t2\t3\thttp://x")?.status == "stopped" && readSpotifyLine("a\tb\tc\tx\t1\t2\t3\thttp://x")?.art == "", "odd state and a non-https cover are dropped")
check(scriptFor(.plain("toggle")) == "tell application \"Spotify\" to playpause", "toggle is playpause")
check(scriptFor(.plain("prev")) == "tell application \"Spotify\" to previous track", "prev")
check(scriptFor(.seek(30)) == "tell application \"Spotify\" to set player position to 30.0", "seek")
check(scriptFor(.volume(0.5)) == "tell application \"Spotify\" to set sound volume to 50", "volume")

// ---------------------------------------------------------------- Spotify Connect
check(deviceKind("Smartphone") == "phone" && deviceKind("CastAudio") == "speaker" && deviceKind("GameConsole") == "tv" && deviceKind("Automobile") == "car" && deviceKind(nil) == "other", "device kinds fold into six")
let pb: JSON = ["is_playing": true, "progress_ms": 61000, "device": ["id": "abc_1", "name": "Pixel", "type": "Smartphone", "volume_percent": 40] as JSON,
                "item": ["id": "t1", "name": "Tune", "duration_ms": 200000, "artists": [["name": "A"], ["name": "B"]],
                         "album": ["name": "LP", "images": [["url": "https://i.scdn.co/big", "width": 640] as JSON, ["url": "https://i.scdn.co/small", "width": 64] as JSON]] as JSON] as JSON]
let r = readPlayback(pb, now: 1000, hosts: ["My Mac"])!
check(r.deviceId == "abc_1" && r.deviceKind == "phone" && r.deviceVolume == 0.4 && !r.thisMac, "the device is read")
check(r.playing && r.track == "t1" && r.title == "Tune" && r.artist == "A, B" && r.album == "LP" && r.position == 61 && r.duration == 200 && r.at == 1000 && r.canSeek, "the song is read")
check(r.coverUrl == "https://i.scdn.co/big", "the 640 cover is picked")
check(readPlayback(["device": ["id": "x", "name": "My Mac", "type": "Computer"]], now: 0, hosts: ["my mac "])!.thisMac, "this Mac's own Spotify is known by name")
check(readPlayback(["device": ["id": "bad id!", "name": ""]], now: 0, hosts: [])!.deviceId == "" && readPlayback(["device": ["name": ""]], now: 0, hosts: [])!.deviceName == "Spotify", "an odd id is dropped, a nameless device is Spotify")
check(readPlayback(["x": 1], now: 0, hosts: []) == nil, "no device, nothing to show")
let macPlaying: JSON = ["app": "spotify", "status": "playing"], macPaused: JSON = ["app": "spotify", "status": "paused"], nothing: JSON = ["app": NSNull()]
var remote = r
check(chooseSource(local: macPlaying, remote: remote) == .mac, "this Mac playing wins")
check(chooseSource(local: macPaused, remote: remote) == .remote, "a playing device beats this Mac paused")
remote.playing = false
check(chooseSource(local: macPaused, remote: remote) == .mac, "both paused: this Mac")
check(chooseSource(local: nothing, remote: remote) == .remote, "only the device: the device")
remote.thisMac = true
check(chooseSource(local: nothing, remote: remote) == .none, "the remote that is this Mac is not a second source")
let devs = readDevices([["id": "a", "name": "Kitchen", "type": "Speaker", "is_active": true], ["id": "b", "is_restricted": true], ["id": "no good", "name": "x"], ["name": "no id"]])
check(devs.count == 1 && devs[0]["name"] as? String == "Kitchen" && devs[0]["kind"] as? String == "speaker" && devs[0]["active"] as? Bool == true, "devices: restricted and odd ones left out")

// ---------------------------------------------------------------- lyrics
check(parseLrc("[00:12.50] second\n[ar: someone]\n[00:01.00] first\n[01:02.3][01:30.00] chorus")
      == [LyricLine(t: 1, text: "first"), LyricLine(t: 12.5, text: "second"), LyricLine(t: 62.3, text: "chorus"), LyricLine(t: 90, text: "chorus")], "LRC lines are read in order")
check(parseLrc("just words") == nil && parseLrc("") == nil && parseLrc(42) == nil, "untimed text is not LRC")
let sp = spreadPlain("one\ntwo\n\nthree", duration: 100)!
check(sp.map(\.text) == ["one", "two", "three"] && sp[0].t == 6 && sp[1].t > sp[0].t && sp[2].t > sp[1].t && sp[2].t < 94, "untimed lyrics are spread over the song")
check(plainTitle("Something - Remastered 2009") == "Something" && plainTitle("Song (feat. Someone)") == "Song" && plainTitle("Live Forever") == "Live Forever", "titles are tried plain")

func wait(_ f: @escaping () async -> Void) {
    let s = DispatchSemaphore(value: 0)
    Task { await f(); s.signal() }
    s.wait()
}
wait {
    var asked: [String] = []
    let fake: Getter = { u in
        asked.append(u.absoluteString)
        return u.path.hasSuffix("/get") ? (404, nil) : (200, [["duration": 300, "syncedLyrics": "[00:01.00] far"] as JSON, ["duration": 241, "syncedLyrics": "[00:02.00] near"] as JSON])
    }
    let l = await fetchLyrics(title: "Maria También", artist: "Khruangbin", album: nil, duration: 241, get: fake, pause: [0, 0])
    check(l == .found(Lyrics(lines: [LyricLine(t: 2, text: "near")], instrumental: false, timed: true)), "LRCLIB: the search's closest length")
    check(asked.first?.hasPrefix("https://lrclib.net/api/get?") == true && asked.first?.contains("duration=241") == true, "LRCLIB: the exact match first")
    check(await fetchLyrics(title: "", artist: "x", album: nil, duration: nil, get: fake) == .none, "no title, no ask")
    let instr: Getter = { _ in (200, ["instrumental": true]) }
    check(await fetchLyrics(title: "a", artist: "b", album: nil, duration: nil, get: instr) == .found(Lyrics(lines: nil, instrumental: true, timed: false)), "instrumental")
    var n = 0
    let flaky: Getter = { _ in n += 1; return n < 3 ? nil : (200, ["syncedLyrics": "[00:03.00] at last"]) }
    check(await fetchLyrics(title: "a", artist: "b", album: nil, duration: nil, get: flaky, pause: [0, 0]) == .found(Lyrics(lines: [LyricLine(t: 3, text: "at last")], instrumental: false, timed: true)), "busy LRCLIB is asked again")
    let down: Getter = { _ in (503, nil) }
    check(await fetchLyrics(title: "a", artist: "b", album: nil, duration: nil, get: down, pause: [0, 0]) == .error, "never reached is an error, not none")
    let none: Getter = { _ in (404, nil) }
    check(await fetchLyrics(title: "a", artist: "b", album: nil, duration: nil, get: none, pause: [0, 0]) == .none, "404 everywhere is none")
}

// ---------------------------------------------------------------- the sign-in's form
check(form(["b": "a b+c&d=e/", "a": "x"]) == "a=x&b=a%20b%2Bc%26d%3De%2F", "form values are fully encoded")
check(signInPageRules.contains("form-action 'self' https://accounts.spotify.com"), "the sign-in page's button may go on to Spotify")
check(isDeviceId("abc-_9") && !isDeviceId("a b") && !isDeviceId(""), "device ids")

print(failed == 0 ? "selftest: all \(passed) passed" : "selftest: \(failed) failed, \(passed) passed")
exit(failed == 0 ? 0 : 1)
