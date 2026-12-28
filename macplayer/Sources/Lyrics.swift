// The player's lyrics from LRCLIB (lrclib.net, free and open, no account), a port of Samara's src/lyrics.ts fetch:
// the exact match first, then its search; every ask tried three times (LRCLIB is often busy); the title also tried
// plain; "could not reach it" told apart from "it has none", so a busy moment is asked again later.
import Foundation

enum LyricsResult: Equatable { case found(Lyrics), none, error }

typealias Getter = (URL) async -> (status: Int, body: Any?)?

private let ua = "Samara Player (https://github.com/Bowgull/samara)"

func liveGetter() -> Getter {
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 9
    let s = URLSession(configuration: c)
    return { url in
        var q = URLRequest(url: url)
        q.setValue(ua, forHTTPHeaderField: "User-Agent")
        q.setValue(ua, forHTTPHeaderField: "Lrclib-Client")
        guard let (d, r) = try? await s.data(for: q), let h = r as? HTTPURLResponse else { return nil }
        return (h.statusCode, try? JSONSerialization.jsonObject(with: d))
    }
}

func fetchLyrics(title: String, artist: String, album: String?, duration: Double?, get: Getter, tries: Int = 3, pause: [Double] = [1.2, 3.0]) async -> LyricsResult {
    if title.isEmpty || artist.isEmpty { return .none }
    let dur = (duration ?? 0) > 0 ? duration! : 0
    var reached = false
    /** One address, tried up to `tries` times: the JSON, NSNull for "not there" (404), nil when it never answered. */
    func ask(_ url: URL) async -> Any? {
        for i in 0..<tries {
            if i > 0 { try? await Task.sleep(nanoseconds: UInt64(pause[min(i - 1, pause.count - 1)] * 1e9)) }
            guard let r = await get(url) else { continue }          // timed out or no network: try again
            if r.status == 200 { reached = true; return r.body ?? NSNull() }
            if r.status == 404 { reached = true; return NSNull() }
            // busy (429 / 5xx): try again
        }
        return nil
    }
    func url(_ path: String, _ q: [String: String]) -> URL { URL(string: "https://lrclib.net/api/\(path)?" + form(q))! }
    var best: Lyrics? = nil
    var titles = [title]
    let plain = plainTitle(title)
    if plain != title { titles.append(plain) }
    for t in titles {
        var q = ["track_name": t, "artist_name": artist]
        if let a = album, !a.isEmpty { q["album_name"] = a }
        if dur > 0 { q["duration"] = String(Int(dur.rounded())) }
        best = better(best, readLyrics(await ask(url("get", q)), duration: dur))
        if let b = best, b.timed || b.instrumental { return .found(b) }
        if let found = await ask(url("search", ["track_name": t, "artist_name": artist])) as? [Any] {
            // the closest in length (within 5 s when the length is known), timed ones first
            let near = found.prefix(20).compactMap { o -> (Lyrics, Double)? in
                guard let l = readLyrics(o, duration: dur), l.lines != nil else { return nil }
                let d = dur > 0 ? abs((finite((o as? JSON)?["duration"]) ?? .infinity) - dur) : 0
                return d <= 5 ? (l, d) : nil
            }.sorted { ($0.0.timed ? 0 : 1, $0.1) < ($1.0.timed ? 0 : 1, $1.1) }.first
            best = better(best, near?.0)
            if best?.timed == true { return .found(best!) }
        }
    }
    if let b = best { return .found(b) }
    return reached ? .none : .error
}
