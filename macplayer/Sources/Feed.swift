// What is playing, from two feeds, into the ONE `media.now` stream the page knows (ports of Samara's macspotify.ts,
// connect.ts ConnectPoller and MediaMux, and musicwire.ts). Spotify's own app on this Mac is read through AppleScript:
// instant and free, so while it plays it wins. Anything else on his account (phone, PC, speakers, TV) comes from the Web
// API every 5 s. Cheap on purpose (the Mac is old): nothing is asked while the player is hidden.
import AppKit

/** What the feeds tell the player. */
@MainActor protocol PlayerSink: AnyObject {
    func media(_ m: JSON)
    func setNote(_ t: String?)
    func setDevices(_ list: [JSON], error: String?)
    func setSignIn(_ s: String)     // ok | none | waiting
}

// ---------------------------------------------------------------- Spotify's app on this Mac

@MainActor final class MacSpotify {
    private static let readScript = [
        "tell application \"Spotify\"",
        "set t to current track",
        "return (name of t) & tab & (artist of t) & tab & (album of t) & tab & (player state as text) & tab & (player position as text) & tab & ((duration of t) as text) & tab & (sound volume as text) & tab & (artwork url of t)",
        "end tell",
    ]
    private var last: LocalNow?
    private var sentArt = ""
    private var running: Bool?
    private var timer: Timer?
    private var on = false
    private let send: (JSON) -> Void
    private let cover: (String) async -> String?
    init(send: @escaping (JSON) -> Void, cover: @escaping (String) async -> String?) { self.send = send; self.cover = cover }

    static var isRunning: Bool { !NSRunningApplication.runningApplications(withBundleIdentifier: "com.spotify.client").isEmpty }

    /**
     * AppleScript through /usr/bin/osascript, off the main thread (Samara's way): the window never waits on Spotify, nor
     * on macOS's one-time "control Spotify?" question. Gives up after 4 s.
     */
    static func osascript(_ lines: [String]) async -> String? {
        await withCheckedContinuation { (k: CheckedContinuation<String?, Never>) in
            let p = Process(), out = Pipe()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
            p.arguments = lines.flatMap { ["-e", $0] }
            p.standardOutput = out
            p.standardError = FileHandle.nullDevice
            let kill = DispatchWorkItem { if p.isRunning { p.terminate() } }
            p.terminationHandler = { q in
                kill.cancel()
                let d = out.fileHandleForReading.readDataToEndOfFile()
                k.resume(returning: q.terminationStatus == 0 ? String(data: d, encoding: .utf8) : nil)
            }
            do { try p.run(); DispatchQueue.global().asyncAfter(deadline: .now() + 4, execute: kill) } catch { k.resume(returning: nil) }
        }
    }

    func watch(_ v: Bool) {
        if v == on { return }
        on = v
        timer?.invalidate(); timer = nil
        if v { last = nil; sentArt = ""; running = nil; tick() }
    }
    func poke() { guard on else { return }; schedule(0.25) }
    private func schedule(_ s: Double) {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in guard let s = self else { return }; Task { @MainActor in s.tick() } }
        timer?.tolerance = 0.2
    }
    private func tick() {
        timer = nil
        guard on else { return }
        Task { @MainActor in
            await read()
            if on && timer == nil { schedule(1) }
        }
    }

    private func read() async {
        guard Self.isRunning else {
            // said once: Spotify is not open on this Mac
            if running != false || last != nil { running = false; last = nil; sentArt = ""; send(["t": "media.now", "v": 1, "app": NSNull()]) }
            return
        }
        running = true
        guard let line = await Self.osascript(Self.readScript), let now = readSpotifyLine(line) else { return }
        let was = last
        // only a change: a new track, play/pause, the volume, or a jump (2.5 s off where it should be by now)
        let expected = was.map { $0.status == "playing" ? $0.position + 1 : $0.position } ?? 0
        let changed = was == nil || was!.title != now.title || was!.artist != now.artist || was!.status != now.status
            || abs(was!.volume - now.volume) > 0.01 || abs(expected - now.position) > 2.5
        last = now
        if !changed { return }
        var m: JSON = ["t": "media.now", "v": 1, "app": "spotify", "spotify": true, "title": now.title, "artist": now.artist, "album": now.album,
                       "status": now.status, "position": now.position, "duration": now.duration, "at": nowMs(), "canSeek": true, "volume": now.volume]
        if now.art != sentArt {
            sentArt = now.art
            m["thumb"] = now.art.isEmpty ? NSNull() : (await cover(now.art)).map { $0 as Any } ?? NSNull()
        }
        send(m)
    }

    /** One key on this Mac's Spotify. False when Spotify is not running here. */
    func cmd(_ c: PlayerCmd) -> Bool {
        guard Self.isRunning else { return false }
        Task { @MainActor in _ = await Self.osascript([scriptFor(c)]); poke() }
        return true
    }
}

// ---------------------------------------------------------------- one stream (MediaMux)

@MainActor final class MediaMux {
    private var local: JSON?          // the latest from this Mac, cover kept
    private var localThumb: Any = NSNull()
    private(set) var remote: RemoteNow?
    private(set) var source: Source = .none
    private(set) var here: SpeakerNow?      // what this player itself plays
    private var hereCover: (track: String, data: Any) = ("", NSNull())
    private var coverFor = ""
    private var coverData: Any = NSNull()
    private let send: (JSON) -> Void
    init(send: @escaping (JSON) -> Void) { self.send = send }

    private var localNow: JSON? {
        guard var l = local else { return nil }
        if l["app"] is String { l["thumb"] = localThumb }
        return l
    }
    var localPlaying: Bool { here?.playing == true || local?["app"] is String && local?["status"] as? String == "playing" }

    func fromMac(_ m: JSON) {
        if !(m["app"] is String) { localThumb = NSNull() } else if let t = m["thumb"] { localThumb = t }
        local = m
        let s = chooseSource(local: localNow, remote: remote, here: here)
        if s != source { source = s; send(full()); return }
        if s == .mac { var x = m; x["source"] = "pc"; send(x) }
    }
    /** From this player itself. True when its cover is wanted. */
    func fromHere(_ n: SpeakerNow?) -> Bool {
        here = n
        let newTrack = n != nil && n!.track != hereCover.track
        if newTrack { hereCover = (n!.track, NSNull()) }
        let s = chooseSource(local: localNow, remote: remote, here: n)
        if s != source || s == .here { source = s; send(full()) }
        return newTrack && !n!.cover.isEmpty
    }
    func hereCover(track: String, _ data: String?) {
        guard track == hereCover.track else { return }
        hereCover.data = data.map { $0 as Any } ?? NSNull()
        if source == .here { send(full()) }
    }
    /** A fresh answer from Spotify. True when its cover is wanted. */
    func fromRemote(_ r: RemoteNow?) -> Bool {
        let was = remote
        remote = r
        let s = chooseSource(local: localNow, remote: r, here: here)
        let newTrack = r != nil && r!.track != coverFor
        if newTrack { coverFor = r!.track; coverData = NSNull() }
        if s != source { source = s; send(full()) }
        else if s == .remote, let r = r {
            var m = remoteMsg(r)
            if newTrack || was?.deviceId != r.deviceId { m["thumb"] = coverData }
            send(m)
        }
        return newTrack && r?.coverUrl != nil
    }
    func cover(track: String, _ data: String?) {
        guard track == coverFor else { return }
        coverData = data.map { $0 as Any } ?? NSNull()
        if source == .remote, let r = remote { var m = remoteMsg(r); m["thumb"] = coverData; send(m) }
    }
    func full() -> JSON {
        if source == .here, let n = here { return n.message(thumb: hereCover.data) }
        if source == .remote, let r = remote { var m = remoteMsg(r); m["thumb"] = coverData; return m }
        if source == .mac, var p = localNow { p["source"] = "pc"; p["device"] = NSNull(); return p }
        return ["t": "media.now", "v": 1, "app": NSNull(), "source": "none", "device": NSNull()]
    }
    private func remoteMsg(_ r: RemoteNow) -> JSON {
        ["t": "media.now", "v": 1, "app": "spotify", "spotify": true, "title": r.title, "artist": r.artist, "album": r.album,
         "status": r.playing ? "playing" : "paused", "position": r.position, "duration": r.duration, "at": r.at, "canSeek": r.canSeek,
         "volume": r.deviceVolume.map { $0 as Any } ?? NSNull(), "source": "remote", "device": ["name": r.deviceName, "kind": r.deviceKind]]
    }
}

// ---------------------------------------------------------------- when to ask Spotify (ConnectPoller)

@MainActor final class ConnectPoller {
    static let everyMs = 5000.0, maxBackoffMs = 60_000.0
    private var timer: Timer?
    private var busy = false, visible = false, macPlaying = false, dead = false
    private var failures = 0
    private let fetch: () async throws -> RemoteNow?
    private let onState: (RemoteNow?) -> Void
    private let onNote: (String?) -> Void
    init(fetch: @escaping () async throws -> RemoteNow?, onState: @escaping (RemoteNow?) -> Void, onNote: @escaping (String?) -> Void) {
        self.fetch = fetch; self.onState = onState; self.onNote = onNote
    }
    private var wanted: Bool { visible && !macPlaying && !dead }
    func setVisible(_ v: Bool) {
        if v && !visible { dead = false; failures = 0 }
        visible = v
        kick(0)
    }
    func setMacPlaying(_ p: Bool) { if p == macPlaying { return }; macPlaying = p; kick(p ? 0 : 300) }
    func soon(_ ms: Double = 700) { if wanted && !busy && failures == 0 { kick(ms) } }
    private func kick(_ ms: Double) { timer?.invalidate(); timer = nil; if wanted && !busy { later(ms) } }
    private func later(_ ms: Double) {
        timer = Timer.scheduledTimer(withTimeInterval: ms / 1000, repeats: false) { [weak self] _ in guard let s = self else { return }; Task { @MainActor in s.timer = nil; await s.run() } }
        timer?.tolerance = 0.3
    }
    func run() async {
        guard wanted, !busy else { return }
        busy = true
        var next = Self.everyMs
        do {
            let r = try await fetch()
            failures = 0
            onNote(nil)
            onState(r)
        } catch SpotifyFail.none {
            dead = true; onNote("Spotify isn’t connected (\(signInHint))"); onState(nil)
        } catch SpotifyFail.signin {
            dead = true; onNote("Spotify sign-in expired (\(signInHint))"); onState(nil)
        } catch SpotifyFail.rate(let s) {
            next = max(Self.everyMs, (s * 1000).rounded())
        } catch {
            failures += 1
            next = min(Self.maxBackoffMs, Self.everyMs * pow(2, Double(failures)))
            onNote("Can’t reach Spotify right now")
        }
        busy = false
        timer?.invalidate(); timer = nil
        if wanted { later(next) }
    }
}

// ---------------------------------------------------------------- the wiring (musicwire.ts)

@MainActor final class Music {
    let sp = Spotify(file: stateDir.appendingPathComponent("spotify.json"))
    private var mux: MediaMux!
    private var poller: ConnectPoller!
    private var local: MacSpotify!
    private var note: String?
    private var signing = false
    private var speaker: Speaker!
    private var glance: Timer?
    weak var player: PlayerSink?
    private let hosts = [Host.current().localizedName ?? "", ProcessInfo.processInfo.hostName.replacingOccurrences(of: ".local", with: "")]

    init(files: PageFiles) {
        mux = MediaMux { [weak self] m in self?.player?.media(m) }
        poller = ConnectPoller(
            fetch: { [weak self] in
                guard let self = self else { return nil }
                guard self.sp.connected else { throw SpotifyFail.none }
                var r = readPlayback(try await self.sp.playback(), now: nowMs(), hosts: self.hosts)
                if let id = r?.deviceId, !id.isEmpty, id == self.speaker.deviceId { r?.thisMac = true }     // that is this player
                return r
            },
            onState: { [weak self] r in
                guard let self = self else { return }
                if self.speaker.state == .off, self.sp.connected { self.speaker.start() }     // signed in from Samara meanwhile
                guard self.mux.fromRemote(r), let r = r, let url = r.coverUrl else { return }
                Task { @MainActor in self.mux.cover(track: r.track, await self.sp.cover(url)) }
            },
            onNote: { [weak self] t in
                guard let self = self else { return }
                self.say(t)
                self.player?.setSignIn(self.signInState)
            })
        local = MacSpotify(send: { [weak self] m in
            guard let self = self else { return }
            self.mux.fromMac(m)
            self.poller.setMacPlaying(self.mux.localPlaying)
        }, cover: { [weak self] u in await self?.sp.cover(u) })
        speaker = Speaker(files: files,
                          token: { [weak self] in guard let self = self else { throw SpotifyFail.none }; return try await self.sp.playToken() },
                          listed: { [weak self] id in (try? await self?.sp.devices())?.contains { $0["id"] as? String == id } })
        speaker.onNow = { [weak self] n in
            guard let self = self else { return }
            let cover = self.mux.fromHere(n)
            self.poller.setMacPlaying(self.mux.localPlaying)
            if cover, let n = n { Task { @MainActor in self.mux.hereCover(track: n.track, await self.sp.cover(n.cover)) } }
        }
        speaker.onState = { [weak self] _ in guard let self = self else { return }; self.player?.setSignIn(self.signInState) }
        if sp.connected { speaker.start() }
    }

    /** ok, none (the menu offers the sign-in) or waiting. An older sign-in that may not play here is asked for again. */
    var signInState: String { signing ? "waiting" : sp.connected && speaker.state != .signin ? "ok" : "none" }
    private func say(_ t: String?) { if t == note { return }; note = t; player?.setNote(t) }

    func watch(_ visible: Bool) {
        poller.setVisible(visible); local.watch(visible)
        glance?.invalidate()
        glance = visible ? Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in guard let s = self else { return }; Task { @MainActor in s.speaker.glance() } } : nil
        glance?.tolerance = 1
    }

    /** A key: this Mac's Spotify when that is what shows, else the device his account plays on. */
    func cmd(_ c: PlayerCmd) {
        if mux.source == .here { speaker.key(c); return }
        if mux.source == .mac, local.cmd(c) { return }
        guard let r = mux.remote else { return }
        Task { @MainActor in
            do { try await sp.control(c, playing: r.playing, device: r.deviceId); say(nil) }
            catch SpotifyFail.premium { say("Spotify only lets Premium be steered from here") }
            catch SpotifyFail.device { say("\(r.deviceName) isn’t answering") }
            catch { say("Can’t reach Spotify right now") }
            poller.soon()
        }
    }

    func devices() {
        guard sp.connected else { player?.setDevices([], error: "Spotify isn’t connected"); return }
        Task { @MainActor in
            do { player?.setDevices(readDevices(try await sp.devices()), error: nil) }
            catch { player?.setDevices([], error: "Can’t reach Spotify right now") }
        }
    }

    func transfer(_ id: String) {
        guard isDeviceId(id) else { return }
        Task { @MainActor in
            do { try await sp.transfer(id); say(nil); poller.soon(900) }
            catch SpotifyFail.premium { say("Spotify only lets Premium move playback") }
            catch { say("Couldn’t move the music there") }
        }
    }

    func signIn() {
        if signing { return }
        signing = true
        player?.setSignIn("waiting")
        Task { @MainActor in
            do {
                try await sp.signIn { NSWorkspace.shared.open($0) }
                say(nil)
                poller.setVisible(false); poller.setVisible(true)
                speaker.start()
            } catch SpotifyFail.api(let why) { say(String(why.prefix(80))) }
            catch { say("Spotify did not sign in.") }
            signing = false
            player?.setSignIn(signInState)
        }
    }
}
