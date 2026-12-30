// Spotify's Web API for Samara Player (a port of Samara's src/spotify.ts): what plays on his account and where, the keys
// on that device, his devices, moving the music, the album cover, and the PKCE sign-in (his own Spotify developer app's
// Client ID, back to 127.0.0.1:47835/callback, the address that app already allows). The sign-in is SHARED with Samara:
// it lives in Samara's own spotify.json on this Mac, readable by him only.
import Foundation
import Network
import CryptoKit

let spotifyRedirect = "http://127.0.0.1:47835/callback"
// streaming, and the two Spotify's player will not start without, are for playing here (Speaker.swift)
let spotifyScope = "streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state user-read-currently-playing"
let signInHint = "Sign in from the player’s ··· menu"

/** What the sign-in's own page may do. Its button sends him on to Spotify, and Chrome holds that hop to form-action too: with only 'self' the button does nothing. */
let signInPageRules = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.spotify.com"

enum SpotifyFail: Error { case none, signin, device, premium, rate(Double), api(String) }

private func isClientId(_ s: String) -> Bool { s.count == 32 && s.allSatisfy { $0.isHexDigit && !$0.isUppercase } }

/**
 * Samara's state folder on this Mac, where both players keep their files (Samara's src/dirs.ts macAppName): the old
 * folder, named after the retired companion, while it is there; else "Samara". The old name is built from pieces, like
 * dirs.ts does, because this repo keeps it out of its text (test/scrub.test.ts).
 */
let stateDir: URL = {
    if let e = ProcessInfo.processInfo.environment["SAMARA_PLAYER_STATE"], !e.isEmpty { return URL(fileURLWithPath: e) }
    let support = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
    let old = support.appendingPathComponent(["A", "ang"].joined())
    return FileManager.default.fileExists(atPath: old.path) ? old : support.appendingPathComponent("Samara")
}()

func readJSONFile(_ url: URL) -> Any? {
    guard let d = try? Data(contentsOf: url), d.count < 200_000 else { return nil }
    return try? JSONSerialization.jsonObject(with: d)
}

/** Written whole (a temp file, then moved), so a crash never leaves half a file. ownerOnly: 0600. */
@discardableResult func writeJSONFile(_ url: URL, _ v: Any, ownerOnly: Bool = false) -> Bool {
    guard let d = try? JSONSerialization.data(withJSONObject: v, options: [.prettyPrinted, .sortedKeys]) else { return false }
    try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    let tmp = url.appendingPathExtension("tmp-\(ProcessInfo.processInfo.processIdentifier)")
    guard FileManager.default.createFile(atPath: tmp.path, contents: d, attributes: ownerOnly ? [.posixPermissions: 0o600] : nil) else { return false }
    do { _ = try FileManager.default.replaceItemAt(url, withItemAt: tmp); return true } catch { try? FileManager.default.removeItem(at: tmp); return false }
}

@MainActor final class Spotify {
    private struct Tokens { var clientId: String; var refreshToken: String; var accessToken: String?; var expiresAt: Double?; var scope: String? }
    private let file: URL
    private var t: Tokens?
    private let session: URLSession

    init(file: URL) {
        self.file = file
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 15
        session = URLSession(configuration: c)
    }

    private func load() -> Tokens? {
        if let t = t { return t }
        // read fresh each time we have none: Samara may have signed in meanwhile
        guard let j = readJSONFile(file) as? JSON, let id = j["clientId"] as? String, isClientId(id),
              let rt = j["refreshToken"] as? String, rt.count > 10, rt.count < 2000 else { return nil }
        t = Tokens(clientId: id, refreshToken: rt, accessToken: j["accessToken"] as? String, expiresAt: finite(j["expiresAt"]), scope: j["scope"] as? String)
        return t
    }
    var connected: Bool { load() != nil }
    var clientId: String? { load()?.clientId ?? (readJSONFile(file) as? JSON)?["clientId"] as? String }

    private func save() {
        guard let t = t else { return }
        var j: JSON = ["clientId": t.clientId, "refreshToken": t.refreshToken]
        if let a = t.accessToken { j["accessToken"] = a }
        if let e = t.expiresAt { j["expiresAt"] = e }
        if let s = t.scope { j["scope"] = s }
        writeJSONFile(file, j, ownerOnly: true)
    }
    private func forget(keeping id: String?) {
        t = nil
        writeJSONFile(file, id.map { ["clientId": $0] } ?? [:], ownerOnly: true)
    }
    func keep(clientId: String, refresh: String, access: String, expiresIn: Double, scope: String?) {
        t = Tokens(clientId: clientId, refreshToken: refresh, accessToken: access, expiresAt: nowMs() + expiresIn * 1000 - 60_000, scope: scope)
        save()
    }

    /** For playing here. A sign-in from before the player could play has to be made again: .signin. */
    func playToken() async throws -> String {
        guard let tk = load() else { throw SpotifyFail.none }
        if tk.scope == nil { t?.expiresAt = 0 }     // an older file does not say; a fresh token does
        let a = try await token()
        guard mayStream(t?.scope ?? "") else { throw SpotifyFail.signin }
        return a
    }

    private var refreshing: Task<String, Error>?
    /** One refresh at a time: the poller and the playing page can both find the token old. */
    private func token() async throws -> String {
        guard let tk = load() else { throw SpotifyFail.none }
        if let a = tk.accessToken, (tk.expiresAt ?? 0) > nowMs() { return a }
        if let r = refreshing { return try await r.value }
        let r = Task { @MainActor in try await self.refresh(tk) }
        refreshing = r
        defer { refreshing = nil }
        return try await r.value
    }
    /** The sign-in kept now, when it is not `old` any more. */
    private func newer(than old: Tokens) -> Tokens? {
        if let m = t, m.refreshToken != old.refreshToken { return m }
        let was = t
        t = nil
        if let n = load(), n.refreshToken != old.refreshToken { return n }
        t = was
        return nil
    }
    private func refresh(_ old: Tokens) async throws -> String {
        var tk = old
        let body = form(["grant_type": "refresh_token", "refresh_token": tk.refreshToken, "client_id": tk.clientId])
        let (data, r) = try await post("https://accounts.spotify.com/api/token", body)
        // signed in anew while this was asked (here, or in Samara, which shares the file): the newer one stays
        if let n = newer(than: old) {
            if let a = n.accessToken, (n.expiresAt ?? 0) > nowMs() { return a }
            return try await refresh(n)
        }
        let j = (try? JSONSerialization.jsonObject(with: data)) as? JSON ?? [:]
        guard r.statusCode == 200, let access = j["access_token"] as? String else {
            if j["error"] as? String == "invalid_grant" {
                forget(keeping: tk.clientId); throw SpotifyFail.signin
            }
            throw SpotifyFail.api("Spotify would not refresh the sign-in (\(r.statusCode)).")
        }
        tk.accessToken = access
        tk.expiresAt = nowMs() + (finite(j["expires_in"]) ?? 3600) * 1000 - 60_000
        if let rt = j["refresh_token"] as? String, !rt.isEmpty { tk.refreshToken = rt }   // PKCE sign-ins rotate it
        if let s = j["scope"] as? String { tk.scope = s }
        t = tk
        save()
        return access
    }

    private func call(_ method: String, _ path: String, body: JSON? = nil, again: Bool = true) async throws -> Any? {
        let auth = try await token()
        var q = URLRequest(url: URL(string: "https://api.spotify.com/v1" + path)!)
        q.httpMethod = method
        q.setValue("Bearer \(auth)", forHTTPHeaderField: "Authorization")
        if let b = body { q.setValue("application/json", forHTTPHeaderField: "Content-Type"); q.httpBody = try? JSONSerialization.data(withJSONObject: b) }
        else if method != "GET" { q.httpBody = Data() }
        let (data, resp) = try await session.data(for: q)
        let r = resp as! HTTPURLResponse
        let j = data.isEmpty ? nil : try? JSONSerialization.jsonObject(with: data)
        let message = ((j as? JSON)?["error"] as? JSON)?["message"] as? String ?? ""
        switch r.statusCode {
        case 429:
            let ra = Double(r.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 30
            throw SpotifyFail.rate(min(3600, ra > 0 ? ra : 30))
        case 401:
            // turned down: refresh once and try again; turned down after that too, the sign-in is forgotten (Client ID kept)
            // (a late answer to an older token says nothing about the one kept now)
            if t?.accessToken == auth { t?.expiresAt = 0 }
            if again { return try await call(method, path, body: body, again: false) }
            if let k = t, k.accessToken != auth { throw SpotifyFail.api("Spotify turned an older sign-in down.") }
            forget(keeping: t?.clientId ?? clientId)
            throw SpotifyFail.signin
        case 403: throw SpotifyFail.premium
        case 404 where message.lowercased().contains("device"): throw SpotifyFail.device
        case 200..<300: return j
        default: throw SpotifyFail.api("Spotify said \(r.statusCode): \(message.prefix(160))")
        }
    }

    /** GET /me/player, or nil when nothing plays anywhere (204). */
    func playback() async throws -> JSON? {
        let j = try await call("GET", "/me/player?additional_types=episode") as? JSON
        return j?["device"] != nil ? j : nil
    }
    func devices() async throws -> [JSON] { (try await call("GET", "/me/player/devices") as? JSON)?["devices"] as? [JSON] ?? [] }
    /** One key on that device (an empty id: whatever device is playing). */
    func control(_ c: PlayerCmd, playing: Bool, device: String) async throws {
        let d = isDeviceId(device) ? "device_id=\(device)" : ""   // ids are letters, digits, - and _ only
        switch c {
        case .plain("toggle"): _ = try await call("PUT", "/me/player/\(playing ? "pause" : "play")?\(d)")
        case .plain("play"): _ = try await call("PUT", "/me/player/play?\(d)")
        case .plain("pause"): _ = try await call("PUT", "/me/player/pause?\(d)")
        case .plain("next"): _ = try await call("POST", "/me/player/next?\(d)")
        case .plain("prev"): _ = try await call("POST", "/me/player/previous?\(d)")
        case .seek(let v): _ = try await call("PUT", "/me/player/seek?position_ms=\(max(0, Int((v * 1000).rounded())))&\(d)")
        case .volume(let v): _ = try await call("PUT", "/me/player/volume?volume_percent=\(max(0, min(100, Int((v * 100).rounded()))))&\(d)")
        default: return
        }
    }
    func transfer(_ device: String) async throws { _ = try await call("PUT", "/me/player", body: ["device_ids": [device], "play": true]) }

    /** An album cover from Spotify's image host, as a data URL (the page loads nothing from the web). */
    func cover(_ raw: String) async -> String? {
        guard let u = URL(string: raw), u.scheme == "https", let h = u.host,
              h == "scdn.co" || h.hasSuffix(".scdn.co") || h == "spotifycdn.com" || h.hasSuffix(".spotifycdn.com") else { return nil }
        guard let (d, r) = try? await session.data(from: u), (r as? HTTPURLResponse)?.statusCode == 200, d.count > 2, d.count <= 400_000 else { return nil }
        let type = d[0] == 0x89 && d[1] == 0x50 ? "png" : d[0] == 0xff && d[1] == 0xd8 ? "jpeg" : nil
        return type.map { "data:image/\($0);base64,\(d.base64EncodedString())" }
    }

    private func post(_ url: String, _ body: String) async throws -> (Data, HTTPURLResponse) {
        var q = URLRequest(url: URL(string: url)!)
        q.httpMethod = "POST"
        q.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        q.httpBody = body.data(using: .utf8)
        let (d, r) = try await session.data(for: q)
        return (d, r as! HTTPURLResponse)
    }

    // ------------------------------------------------------------ signing in

    /** A sign-in in his browser, back to 127.0.0.1:47835. No Client ID yet: the first page asks for it. */
    func signIn(open: (URL) -> Void) async throws {
        let door = SignInDoor(clientId: clientId.flatMap { isClientId($0) ? $0 : nil })
        let (code, id, verifier) = try await door.run(open: open)
        let (data, r) = try await post("https://accounts.spotify.com/api/token",
                                       form(["grant_type": "authorization_code", "code": code, "redirect_uri": spotifyRedirect, "client_id": id, "code_verifier": verifier]))
        let j = (try? JSONSerialization.jsonObject(with: data)) as? JSON ?? [:]
        guard r.statusCode == 200, let rt = j["refresh_token"] as? String else { throw SpotifyFail.api("Spotify would not finish the sign-in (\(r.statusCode)).") }
        keep(clientId: id, refresh: rt, access: j["access_token"] as? String ?? "", expiresIn: finite(j["expires_in"]) ?? 3600,
             scope: j["scope"] as? String)
    }
}

func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }
func form(_ f: [String: String]) -> String {
    // strict form encoding: only letters, digits and -._~ go as they are
    var ok = CharacterSet.alphanumerics.intersection(CharacterSet(charactersIn: Unicode.Scalar(0)...Unicode.Scalar(127)))
    ok.insert(charactersIn: "-._~")
    let enc = { (s: String) in s.addingPercentEncoding(withAllowedCharacters: ok) ?? "" }
    return f.sorted { $0.key < $1.key }.map { enc($0.key) + "=" + enc($0.value) }.joined(separator: "&")
}
private func b64url(_ d: Data) -> String { d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
private func randomBytes(_ n: Int) -> Data { Data((0..<n).map { _ in UInt8.random(in: 0...255) }) }

/**
 * The sign-in's way back: a tiny web door on 127.0.0.1:47835 for this one sign-in. Only this sign-in's state is taken;
 * it closes after the answer or 5 minutes. (Samara's signIn, in Network.framework.)
 */
@MainActor final class SignInDoor {
    private var clientId: String?
    private var verifier = "", state = ""
    private let nonce = randomBytes(16).map { String(format: "%02x", $0) }.joined()
    private var listener: NWListener?
    private var done: CheckedContinuation<(String, String, String), Error>?

    init(clientId: String?) { self.clientId = clientId }

    private func authorizeURL(_ id: String) -> String {
        verifier = b64url(randomBytes(48))
        state = randomBytes(16).map { String(format: "%02x", $0) }.joined()
        let challenge = b64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        return "https://accounts.spotify.com/authorize?" + form(["client_id": id, "response_type": "code", "redirect_uri": spotifyRedirect,
                                                                 "code_challenge_method": "S256", "code_challenge": challenge, "state": state, "scope": spotifyScope])
    }

    func run(open: (URL) -> Void) async throws -> (String, String, String) {
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: 47835)
        params.allowLocalEndpointReuse = true
        let l: NWListener
        do { l = try NWListener(using: params) } catch { throw SpotifyFail.api("Samara Player could not listen for the sign-in.") }
        listener = l
        l.newConnectionHandler = { [weak self] c in Task { @MainActor in self?.serve(c) } }
        l.start(queue: .main)
        let first = clientId.map { authorizeURL($0) } ?? "http://127.0.0.1:47835/start?n=\(nonce)"
        open(URL(string: first)!)
        let timer = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 300 * 1_000_000_000)
            self?.finish(.failure(SpotifyFail.api("The Spotify sign-in was not finished in time.")))
        }
        defer { timer.cancel(); listener?.cancel(); listener = nil }
        return try await withCheckedThrowingContinuation { done = $0 }
    }

    private func finish(_ r: Result<(String, String, String), Error>) {
        guard let d = done else { return }
        done = nil
        d.resume(with: r)
    }

    private func page(_ words: String, form: Bool = false, bad: Bool = false) -> String {
        var s = "<!doctype html><meta charset=\"utf-8\"><title>Spotify for Samara Player</title><body style=\"font:16px system-ui;background:#1a1009;color:#f1e4cc;display:grid;place-items:center;height:90vh;margin:0\"><main style=\"max-width:440px\"><p>\(words)</p>"
        if form {
            s += "<form method=\"get\" action=\"/start\"><input type=\"hidden\" name=\"n\" value=\"\(nonce)\"><label>Client ID<br><input name=\"id\" autofocus size=\"36\" maxlength=\"32\" pattern=\"[0-9a-fA-F]{32}\" required style=\"font:16px monospace;padding:6px;margin:6px 0\"></label>"
            if bad { s += "<p style=\"color:#ff9a8a\">That is not a Client ID: 32 letters and digits, from your app on developer.spotify.com.</p>" }
            s += "<br><button style=\"font:16px system-ui;padding:6px 16px\">Sign in to Spotify</button></form>"
        }
        return s + "</main>"
    }

    private func serve(_ c: NWConnection) {
        c.start(queue: .main)
        c.receive(minimumIncompleteLength: 1, maximumLength: 16_384) { [weak self] data, _, _, _ in
            Task { @MainActor in self?.answer(c, data.flatMap { String(data: $0, encoding: .utf8) } ?? "") }
        }
    }

    private func reply(_ c: NWConnection, _ status: String, _ headers: [String: String], _ body: String) {
        var h = "HTTP/1.1 \(status)\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: \(body.utf8.count)\r\n"
        for (k, v) in headers { h += "\(k): \(v)\r\n" }
        c.send(content: Data((h + "\r\n" + body).utf8), completion: .contentProcessed { _ in c.cancel() })
    }
    private func html(_ c: NWConnection, _ body: String, _ status: String = "200 OK") {
        reply(c, status, ["Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": signInPageRules], body)
    }

    private func answer(_ c: NWConnection, _ req: String) {
        let target = req.split(separator: " ").dropFirst().first.map(String.init) ?? "/"
        let u = URLComponents(string: "http://127.0.0.1:47835" + target)
        let q = Dictionary((u?.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { a, _ in a })
        switch u?.path ?? "" {
        case "/start":
            guard q["n"] == nonce else { html(c, page("This sign-in page has gone. Start again from the music player."), "404 Not Found"); return }
            let given = (q["id"] ?? "").trimmingCharacters(in: .whitespaces).lowercased()
            if given.isEmpty { html(c, page("Samara Player needs your Spotify app’s Client ID once. It is on developer.spotify.com, under your app’s settings.", form: true)); return }
            guard isClientId(given) else { html(c, page("Samara Player needs your Spotify app’s Client ID once.", form: true, bad: true)); return }
            clientId = given
            reply(c, "302 Found", ["Location": authorizeURL(given)], "")
        case "/callback" where !state.isEmpty:
            let mine = q["state"] == state, code = q["code"] ?? ""
            let ok = mine && !code.isEmpty
            html(c, page(ok ? "Spotify is signed in. You can close this tab." : "That sign-in did not go through. Try again from the music player."))
            guard mine else { return }   // not ours: keep waiting for ours
            if ok, let id = clientId { finish(.success((code, id, verifier))) }
            else { finish(.failure(SpotifyFail.api(q["error"] == "access_denied" ? "Spotify sign-in was cancelled." : "Spotify did not sign in."))) }
        default:
            reply(c, "404 Not Found", [:], "")
        }
    }
}
