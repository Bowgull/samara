// Samara Player's plain rules, with no windows and no network, so the self-test can check every one. Each is a port of
// the Samara code named beside it, kept to the same sums, so the Mac app and Samara's own player agree.
import CoreGraphics
import Foundation

typealias JSON = [String: Any]

// ---------------------------------------------------------------- the player's settings (src/playercmd.ts)

let scenes: Set<String> = ["campfire", "skate", "rain", "fishing"]
let pictures: Set<String> = scenes.union(["cover"])

struct PlayerPrefs: Equatable {
    var picture = "cover"
    var bars = true
    var shade = false
    var lyrics = false
    var idle = true
    var x: Int?
    var y: Int?
    // Sheet 127 (2026-12-30): any size, in art pixels; the size the strip unfolds to; and letters half as big again
    var w = 212, h = 104, backW = 212, backH = 104
    var big = false

    /** readPrefs: a missing or odd file gives the defaults; an old file (vis + scene) is read into the new two. */
    init(_ raw: Any?) {
        let o = raw as? JSON ?? [:]
        if let p = o["picture"] as? String, pictures.contains(p) { picture = p }
        else if o["vis"] as? String == "scene", let s = o["scene"] as? String, scenes.contains(s) { picture = s }
        if let b = o["bars"] as? Bool { bars = b } else { bars = o["vis"] as? String != "off" }
        shade = o["shade"] as? Bool == true
        lyrics = o["lyrics"] as? Bool == true
        idle = o["idle"] as? Bool != false
        if let px = finite(o["x"]), let py = finite(o["y"]) { x = Int(px.rounded()); y = Int(py.rounded()) }
        big = o["big"] as? Bool == true
        // no size kept (a file from before, or one Samara wrote): the old player, folded or not
        if let pw = finite(o["w"]), let ph = finite(o["h"]) { (w, h) = PlayerSize.clamp(pw, ph) } else { h = shade ? PlayerSize.strip : 104 }
        shade = h < PlayerSize.folded
        if let bw = finite(o["backW"]), let bh = finite(o["backH"]) { let b = PlayerSize.clamp(bw, bh); if b.h >= PlayerSize.folded { (backW, backH) = b } }
    }

    var json: JSON {
        var j: JSON = ["picture": picture, "bars": bars, "shade": shade, "lyrics": lyrics, "idle": idle, "w": w, "h": h, "backW": backW, "backH": backH, "big": big]
        if let x = x, let y = y { j["x"] = x; j["y"] = y }
        return j
    }
}

/** The sizes the player may have, in art pixels: the same sums as pages/player/sizes.js clamp(). */
enum PlayerSize {
    static let strip = 26, folded = 40          // the strip's height; anything under `folded` is a strip
    static func clamp(_ w: Double, _ h: Double) -> (w: Int, h: Int) {
        let cw = max(40, min(400, w.rounded()))
        let lo = cw < 100 ? 40.0 : 26.0, hi = cw < 96 ? min(280, (cw * 2.4).rounded()) : 280
        return (Int(cw), Int(max(lo, min(hi, h.rounded()))))
    }
    /** An edge or corner ("n", "se"...) moved by dx, dy (the Mac's way, y up); `unit` is screen pixels to an art pixel. The other side stays put. */
    static func pulled(_ f: CGRect, edge: String, dx: Double, dy: Double, unit: Double) -> (w: Int, h: Int, frame: CGRect) {
        let west = edge.contains("w"), north = edge.contains("n")
        let gw = west ? -dx : edge.contains("e") ? dx : 0, gh = north ? dy : edge.contains("s") ? -dy : 0
        let s = clamp((Double(f.width) + gw) / unit, (Double(f.height) + gh) / unit)
        let nw = CGFloat(Double(s.w) * unit), nh = CGFloat(Double(s.h) * unit)
        return (s.w, s.h, CGRect(x: west ? f.maxX - nw : f.minX, y: north ? f.minY : f.maxY - nh, width: nw, height: nh))
    }
}

/** A number that JSON really gave (not a Bool, not NaN). */
func finite(_ v: Any?) -> Double? {
    guard let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
    let d = n.doubleValue
    return d.isFinite ? d : nil
}

/** springAt: the fold's spring, 0..1 at t seconds (the page's and the sheet's sum). */
func springAt(_ t: Double, response: Double, zeta: Double) -> Double {
    if t <= 0 { return 0 }
    let w = 2 * Double.pi / response, wd = w * (1 - zeta * zeta).squareRoot()
    return 1 - exp(-zeta * w * t) * (cos(wd * t) + zeta / (1 - zeta * zeta).squareRoot() * sin(wd * t))
}

/** checkPlayerCmd: a key from the page, rebuilt or refused. op and an optional value. */
enum PlayerCmd: Equatable {
    case plain(String)          // play pause toggle next prev
    case seek(Double)
    case volume(Double)

    static func check(_ m: Any?) -> PlayerCmd? {
        guard let o = m as? JSON, let op = o["op"] as? String else { return nil }
        if ["play", "pause", "toggle", "next", "prev"].contains(op) { return o.count == 1 ? .plain(op) : nil }
        guard o.count == 2, let v = finite(o["value"]) else { return nil }
        if op == "seek" { return v >= 0 && v <= 24 * 3600 ? .seek((v * 10).rounded() / 10) : nil }
        if op == "volume" { return v >= 0 && v <= 1 ? .volume((v * 100).rounded() / 100) : nil }
        return nil
    }
}

let deviceIdOK = try! NSRegularExpression(pattern: "^[A-Za-z0-9_-]{1,128}$")
func isDeviceId(_ s: String) -> Bool { deviceIdOK.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil }

// ---------------------------------------------------------------- Spotify on this Mac (src/macspotify.ts)

struct LocalNow: Equatable {
    var title: String, artist: String, album: String, status: String
    var position: Double, duration: Double, volume: Double, art: String
}

/** readSpotify: one tab-separated line from the AppleScript read. */
func readSpotifyLine(_ line: String) -> LocalNow? {
    var s = line
    if s.hasSuffix("\n") { s.removeLast() }
    let p = s.components(separatedBy: "\t")
    if p.count < 8 { return nil }
    func num(_ x: String) -> Double { Double(x.replacingOccurrences(of: ",", with: ".")).flatMap { $0.isFinite ? $0 : nil } ?? 0 }
    let status = p[3] == "playing" ? "playing" : p[3] == "paused" ? "paused" : "stopped"
    let art = p[7].trimmingCharacters(in: .whitespaces)
    return LocalNow(title: String(p[0].prefix(200)), artist: String(p[1].prefix(200)), album: String(p[2].prefix(200)), status: status,
                    position: num(p[4]), duration: num(p[5]) / 1000, volume: max(0, min(1, num(p[6]) / 100)), art: art.hasPrefix("https://") ? art : "")
}

/** scriptFor: a key as AppleScript, numbers clamped again. */
func scriptFor(_ c: PlayerCmd) -> String {
    switch c {
    case .plain(let op):
        let say = ["play": "play", "pause": "pause", "toggle": "playpause", "next": "next track", "prev": "previous track"]
        return "tell application \"Spotify\" to \(say[op] ?? "playpause")"
    case .seek(let v): return "tell application \"Spotify\" to set player position to \(String(format: "%.1f", max(0, v)))"
    case .volume(let v): return "tell application \"Spotify\" to set sound volume to \(Int((max(0, min(1, v)) * 100).rounded()))"
    }
}

// ---------------------------------------------------------------- Spotify Connect (src/connect.ts)

func deviceKind(_ type: Any?) -> String {
    let t = (type as? String ?? "").lowercased()
    if t == "smartphone" || t == "tablet" { return "phone" }
    if t == "computer" { return "computer" }
    if ["speaker", "avr", "stb", "audiodongle", "castaudio"].contains(t) { return "speaker" }
    if ["tv", "castvideo", "gameconsole"].contains(t) { return "tv" }
    if t == "automobile" { return "car" }
    return "other"
}

struct RemoteNow {
    var deviceId: String, deviceName: String, deviceKind: String, deviceVolume: Double?, thisMac: Bool
    var playing: Bool, track: String, title: String, artist: String, album: String
    var position: Double, duration: Double, at: Double, canSeek: Bool
    var coverUrl: String?
}

private func str(_ x: Any?, _ max: Int = 200) -> String { (x as? String).map { String($0.prefix(max)) } ?? "" }

/** readPlayback: Spotify's /me/player answer as the player needs it. `hosts`: this Mac's names (Spotify names its device after the computer). */
func readPlayback(_ raw: Any?, now: Double, hosts: [String]) -> RemoteNow? {
    guard let j = raw as? JSON, let d = j["device"] as? JSON else { return nil }
    let it = j["item"] as? JSON
    let id = isDeviceId(str(d["id"], 128)) ? str(d["id"], 128) : ""
    var vol: Double? = nil
    if let v = finite(d["volume_percent"]), d["supports_volume"] as? Bool != false { vol = max(0, min(100, v)) / 100 }
    let kind = deviceKind(d["type"])
    let name = str(d["name"], 60)
    let plain = { (x: String) in x.trimmingCharacters(in: .whitespaces).lowercased() }
    let thisMac = kind == "computer" && !name.isEmpty && hosts.contains { !$0.isEmpty && plain($0) == plain(name) }
    let album = it?["album"] as? JSON, show = it?["show"] as? JSON
    let images = (album?["images"] as? [JSON]) ?? (it?["images"] as? [JSON]) ?? (show?["images"] as? [JSON]) ?? []
    let fit = images.filter { $0["url"] is String }.sorted { (finite($0["width"]) ?? 0) < (finite($1["width"]) ?? 0) }
    let cover = fit.first { (finite($0["width"]) ?? 0) >= 640 } ?? fit.last
    let artists: String
    if let a = it?["artists"] as? [JSON] { artists = a.map { str($0["name"]) }.filter { !$0.isEmpty }.joined(separator: ", ") } else { artists = str(show?["name"]) }
    let disallows = (j["actions"] as? JSON)?["disallows"] as? JSON
    var track = str(it?["id"], 64)
    if track.isEmpty { track = str(it?["uri"], 128) }
    if track.isEmpty { track = str(it?["name"]) }
    var albumName = str(album?["name"])
    if albumName.isEmpty { albumName = str(show?["name"]) }
    return RemoteNow(deviceId: id, deviceName: name.isEmpty ? "Spotify" : name, deviceKind: kind, deviceVolume: vol, thisMac: thisMac,
                     playing: j["is_playing"] as? Bool == true, track: track, title: str(it?["name"]), artist: artists, album: albumName,
                     position: max(0, (finite(j["progress_ms"]) ?? 0) / 1000), duration: max(0, (finite(it?["duration_ms"]) ?? 0) / 1000), at: now,
                     canSeek: disallows?["seeking"] as? Bool != true && it != nil, coverUrl: cover?["url"] as? String)
}

enum Source: String { case here, mac, remote, none }

/** chooseSource: this Mac when it plays; else a remote device that plays; else this Mac paused; else the remote, paused. On this Mac, the player itself (Speaker.swift) comes before Spotify's app. */
func chooseSource(local: JSON?, remote: RemoteNow?, here: SpeakerNow? = nil) -> Source {
    if here?.playing == true { return .here }
    let has = local?["app"] is String
    let playing = has && local?["status"] as? String == "playing"
    let rem = remote.flatMap { $0.thisMac ? nil : $0 }
    if playing { return .mac }
    if rem?.playing == true { return .remote }
    if here != nil { return .here }
    if has { return .mac }
    if let r = rem, !r.title.isEmpty { return .remote }
    return .none
}

/** readDevices (connect.ts): the menu's device list, restricted and odd ones left out. */
func readDevices(_ list: [JSON]) -> [JSON] {
    list.filter { d in (d["id"] as? String).map(isDeviceId) == true && d["is_restricted"] as? Bool != true }
        .prefix(12)
        .map { d in
            let n = str(d["name"], 60)
            return ["id": d["id"] as! String, "name": n.isEmpty ? "Spotify" : n, "kind": deviceKind(d["type"]), "active": d["is_active"] as? Bool == true]
        }
}

// ---------------------------------------------------------------- playing here (Speaker.swift)

/** What Spotify's page says is playing on this Mac, checked: it comes from a page off the web. */
struct SpeakerNow: Equatable {
    var track: String, title: String, artist: String, album: String, cover: String
    var playing: Bool, position: Double, duration: Double, at: Double, canSeek: Bool, volume: Double?

    init?(_ o: JSON) {
        guard let paused = o["paused"] as? Bool, let p = finite(o["position"]), let d = finite(o["duration"]) else { return nil }
        title = str(o["title"])
        track = str(o["track"], 128)
        if track.isEmpty { track = title }
        if track.isEmpty { return nil }
        artist = str(o["artist"]); album = str(o["album"]); cover = str(o["cover"], 500)
        playing = !paused
        duration = max(0, d)
        position = max(0, p)
        at = finite(o["at"]) ?? 0
        canSeek = o["canSeek"] as? Bool != false
        volume = finite(o["volume"]).map { max(0, min(1, $0)) }
    }

    /** As the player's page takes it: this Mac's own music, so no device is named. */
    func message(thumb: Any) -> JSON {
        ["t": "media.now", "v": 1, "app": "spotify", "spotify": true, "title": title, "artist": artist, "album": album,
         "status": playing ? "playing" : "paused", "position": position, "duration": duration, "at": at, "canSeek": canSeek,
         "volume": volume.map { $0 as Any } ?? NSNull(), "source": "pc", "device": NSNull(), "thumb": thumb]
    }
}

/** Seconds to wait before trying again: 5, 10, 20 ... 300. */
struct Backoff: Equatable {
    private var n = 0
    mutating func next() -> Double { defer { n += 1 }; return min(300, 5 * pow(2, Double(min(n, 10)))) }
}

/** The playing page stays itself; inside it, only Spotify's own player may load. */
func speakerMayLoad(_ u: URL?, mainFrame: Bool) -> Bool {
    guard let u = u else { return false }
    if mainFrame { return u.scheme == "samara-player" && u.host == "app" }
    return u.absoluteString == "about:blank" || (u.scheme == "https" && u.host == "sdk.scdn.co")
}

/** Whether a sign-in may play here (Spotify gives its permissions as one spaced line). */
func mayStream(_ scope: String) -> Bool { scope.split(separator: " ").contains("streaming") }

// ---------------------------------------------------------------- lyrics (src/lyrics.ts)

struct LyricLine: Equatable { var t: Double; var text: String }
struct Lyrics: Equatable { var lines: [LyricLine]?; var instrumental: Bool; var timed: Bool }

private let stampRe = try! NSRegularExpression(pattern: "\\[(\\d{1,3}):(\\d{1,2}(?:[.:]\\d{1,3})?)\\]")
private let tagRe = try! NSRegularExpression(pattern: "\\[[^\\]]*\\]")

/** parseLrc: "[01:02.34] words" lines into timed lines, in order. */
func parseLrc(_ text: Any?) -> [LyricLine]? {
    guard let s = text as? String, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
    var out: [LyricLine] = []
    for raw in s.components(separatedBy: .newlines) {
        let ns = raw as NSString
        let stamps = stampRe.matches(in: raw, range: NSRange(location: 0, length: ns.length))
        if stamps.isEmpty { continue }
        let words = tagRe.stringByReplacingMatches(in: raw, range: NSRange(location: 0, length: ns.length), withTemplate: "").trimmingCharacters(in: .whitespaces)
        for m in stamps {
            let mins = Double(ns.substring(with: m.range(at: 1))) ?? 0
            let secs = Double(ns.substring(with: m.range(at: 2)).replacingOccurrences(of: ":", with: ".")) ?? 0
            out.append(LyricLine(t: mins * 60 + secs, text: words))
        }
    }
    out.sort { $0.t < $1.t }
    if out.isEmpty { return nil }
    return out.prefix(2000).map { LyricLine(t: ($0.t * 100).rounded() / 100, text: String($0.text.prefix(200))) }
}

/** spreadPlain: untimed lyrics spread from 6% to 94% of the song; a blank line is a short pause. */
func spreadPlain(_ text: Any?, duration: Double) -> [LyricLine]? {
    guard let s = text as? String, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
    var rows = Array(s.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.prefix(2000))
    while let f = rows.first, f.isEmpty { rows.removeFirst() }
    while let l = rows.last, l.isEmpty { rows.removeLast() }
    if !rows.contains(where: { !$0.isEmpty }) { return nil }
    let d = duration > 20 ? duration : 180, from = d * 0.06, span = d * 0.88
    let weight = rows.reduce(0.0) { $0 + ($1.isEmpty ? 0.5 : 1) }
    var out: [LyricLine] = [], at = 0.0
    for r in rows {
        if !r.isEmpty { out.append(LyricLine(t: ((from + span * at / weight) * 100).rounded() / 100, text: String(r.prefix(200)))) }
        at += r.isEmpty ? 0.5 : 1
    }
    return out
}

/** plainTitle: the title without "- Remastered 2011", "(feat. X)", "[Live]" and the like. */
func plainTitle(_ title: String) -> String {
    var t = title
    let rules: [(String, NSRegularExpression.Options)] = [
        ("\\s*[(\\[](feat\\.?|ft\\.?|with|prod\\.?)\\s[^)\\]]*[)\\]]", [.caseInsensitive]),
        ("\\s*[(\\[][^)\\]]*(remaster|version|edit|mix|live|mono|stereo|deluxe|bonus|acoustic|demo)[^)\\]]*[)\\]]", [.caseInsensitive]),
        ("\\s+-\\s+.*(remaster|version|edit|mix|live|mono|stereo|deluxe|bonus|acoustic|demo|from\\s).*$", [.caseInsensitive]),
    ]
    for (p, o) in rules {
        let re = try! NSRegularExpression(pattern: p, options: o)
        t = re.stringByReplacingMatches(in: t, range: NSRange(t.startIndex..., in: t), withTemplate: "")
    }
    t = t.trimmingCharacters(in: .whitespaces)
    return t.isEmpty ? title : t
}

/** One LRCLIB answer read into lyrics (timed first, then untimed spread over the song). */
func readLyrics(_ o: Any?, duration: Double) -> Lyrics? {
    guard let r = o as? JSON else { return nil }
    if r["instrumental"] as? Bool == true { return Lyrics(lines: nil, instrumental: true, timed: false) }
    if let timed = parseLrc(r["syncedLyrics"]) { return Lyrics(lines: timed, instrumental: false, timed: true) }
    if let plain = spreadPlain(r["plainLyrics"], duration: finite(r["duration"]) ?? duration) { return Lyrics(lines: plain, instrumental: false, timed: false) }
    return nil
}

/** Timed beats untimed; untimed beats none. */
func better(_ a: Lyrics?, _ b: Lyrics?) -> Lyrics? {
    guard let a = a else { return b }
    guard let b = b else { return a }
    return a.timed || !b.timed ? a : b
}

/** The song's key for lyrics: one ask per song. */
func lyricsKey(artist: String, title: String) -> String { artist + "\u{1}" + title }
