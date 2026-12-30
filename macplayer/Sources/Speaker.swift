// The part that plays: this Mac as a device in Spotify's own list, so he taps "Samara Player" on his phone and it plays
// here with the Spotify app closed (his ask, 2026-12-30). It is Spotify's Web Playback SDK in a page that is never
// shown (Pages/speaker.html); this file keeps that page alive and turns what it says into the player's now-playing.
import AppKit
import WebKit
import Network

@MainActor final class Speaker: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    /** ready: in Spotify's list. signin: the sign-in was made before the player could play. premium: Spotify says no. */
    enum State: Equatable { case off, starting, ready, signin, premium }

    private(set) var state = State.off
    private(set) var deviceId = ""
    var onNow: (SpeakerNow?) -> Void = { _ in }
    var onState: (State) -> Void = { _ in }

    private let files: PageFiles
    private let token: () async throws -> String
    /** Whether Spotify's list still has this device. nil: could not ask. */
    private let listed: (String) async -> Bool?
    private var view: WKWebView?
    /** Never shown. WebKit starts no sound for a page that is in no window: the song's clock runs, and nothing is heard. */
    private let room = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 80, height: 40), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
    private var retry = Backoff()
    private var timer: Timer?, check: Timer?
    private var now: SpeakerNow?
    private var misses = 0
    private var lost = false            // Spotify's page said it is no longer in the list
    private var turn = 0                // which wait is the latest: one that was called off never runs, even if already on its way
    private let net = NWPathMonitor()
    private var online = true
    private var awake: NSObjectProtocol?
    private static let volumeKey = "speakerVolume"

    init(files: PageFiles, token: @escaping () async throws -> String, listed: @escaping (String) async -> Bool?) {
        self.files = files; self.token = token; self.listed = listed
        super.init()
        room.isReleasedWhenClosed = false
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(woke), name: NSWorkspace.didWakeNotification, object: nil)
        net.pathUpdateHandler = { [weak self] p in let ok = p.status == .satisfied; Task { @MainActor in self?.network(ok) } }
        net.start(queue: .main)
    }

    // ------------------------------------------------------------ on, off, and back again

    /** Into Spotify's list (again). */
    func start() {
        drop()
        set(.starting)
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(files, forURLScheme: pageScheme)
        c.websiteDataStore = .nonPersistent()
        c.mediaTypesRequiringUserActionForPlayback = []     // tapped on the phone: nobody clicks here
        c.userContentController.add(SpeakerEar(self), name: "speaker")
        let vol = UserDefaults.standard.object(forKey: Self.volumeKey) as? Double ?? 0.5
        c.userContentController.addUserScript(WKUserScript(source: "window.speakerVolume = \(max(0, min(1, vol)));", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let v = WKWebView(frame: NSRect(x: 0, y: 0, width: 80, height: 40), configuration: c)
        v.navigationDelegate = self
        room.contentView = v
        v.load(URLRequest(url: URL(string: "\(pageScheme)://app/speaker.html")!))
        view = v
        after(30) { [weak self] in if self?.state == .starting { self?.again() } }
    }
    func stop() { drop(); set(.off) }

    private func drop() {
        timer?.invalidate(); timer = nil
        check?.invalidate(); check = nil
        view?.navigationDelegate = nil
        view?.configuration.userContentController.removeAllScriptMessageHandlers()
        view?.stopLoading()
        room.contentView = nil
        view = nil
        turn += 1
        deviceId = ""; misses = 0; lost = false
        heard(nil)
    }
    private func set(_ s: State) { if s == state { return }; state = s; if debugTalk { NSLog("playing here: %@", "\(s)") }; onState(s) }
    private func after(_ s: Double, _ f: @escaping @MainActor () -> Void) {
        timer?.invalidate()
        turn += 1
        let mine = turn
        timer = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in guard let me = self else { return }; Task { @MainActor in if me.turn == mine { f() } } }
    }
    /** Lost: a fresh page, sooner at first, then up to every 5 minutes. Offline: when the network is back. */
    private func again() {
        guard state == .starting || state == .ready else { return }
        drop()
        set(.starting)
        if online { after(retry.next()) { [weak self] in self?.start() } }
    }
    @objc private func woke() {
        guard state == .starting || state == .ready else { return }
        retry = Backoff()
        drop(); set(.starting)
        after(3) { [weak self] in self?.start() }     // the Wi-Fi needs a moment
    }
    private func network(_ ok: Bool) {
        let was = online
        online = ok
        guard ok, !was, state == .starting || state == .ready else { return }
        retry = Backoff()
        // Spotify's page often finds its own way back: only a page that did not is made again
        after(8) { [weak self] in Task { @MainActor in await self?.look(strict: true) } }
    }
    /** Every 5 minutes while nothing plays here: is it still in Spotify's list? Twice not: in again. */
    private func look(strict: Bool = false) async {
        if strict && (state == .starting || lost) { start(); return }
        guard state == .ready, strict || now == nil else { return }
        let id = deviceId, mine = turn
        let there = await listed(id)
        guard mine == turn, id == deviceId, state == .ready, strict || now == nil else { return }     // it came back meanwhile
        if there == nil {     // could not ask: soon again after a lost network, else at the next look
            if strict { after(15) { [weak self] in Task { @MainActor in await self?.look(strict: true) } } }
            return
        }
        misses = there == true ? 0 : misses + 1
        if misses >= (strict ? 1 : 2) { again() }
    }

    // ------------------------------------------------------------ keys

    func key(_ c: PlayerCmd) {
        switch c {
        case .plain(let op): js("speaker.key(op, 0)", ["op": op])
        case .seek(let v): js("speaker.key('seek', v)", ["v": v])
        case .volume(let v): js("speaker.key('volume', v)", ["v": v])
        }
    }
    /** His phone moved the volume: Spotify's page has no word for that, so it is looked at while the player is seen. */
    func glance() { if now != nil { js("speaker.look()", [:]) } }

    private func js(_ s: String, _ a: [String: Any]) {
        view?.callAsyncJavaScript("await " + s, arguments: a, in: nil, in: .page) { r in
            if case .failure(let e) = r { NSLog("Samara Player: a key did not reach Spotify's page: %@", e.localizedDescription) }
        }
    }

    // ------------------------------------------------------------ what the page says

    nonisolated func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == pageScheme, let o = m.body as? JSON, let t = o["t"] as? String else { return }
        let from = m.webView
        Task { @MainActor in if from === self.view { self.said(t, o) } }     // a page already dropped says nothing
    }
    private func said(_ t: String, _ o: JSON) {
        if debugTalk { NSLog("the playing page says %@", t) }
        switch t {
        case "token": giveToken()
        case "ready":
            guard let id = o["id"] as? String, isDeviceId(id) else { return }
            timer?.invalidate(); timer = nil; turn += 1; lost = false
            deviceId = id; retry = Backoff(); misses = 0
            set(.ready)
            check?.invalidate()
            check = Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in guard let s = self else { return }; Task { @MainActor in await s.look() } }
            check?.tolerance = 30
        case "notready":
            lost = true
            after(15) { [weak self] in self?.again() }     // "ready" within 15 s calls this off
        case "state":
            guard let n = SpeakerNow(o) else { return }
            if let v = n.volume { UserDefaults.standard.set(v, forKey: Self.volumeKey) }
            heard(n)
        case "gone": heard(nil)
        case "error": failed(o["kind"] as? String ?? "", o["words"] as? String ?? "")
        default: break
        }
    }
    private func giveToken() {
        let v = view
        Task { @MainActor in
            do {
                let t = try await token()
                guard v === view else { return }
                js("speaker.token(t)", ["t": t])
            } catch SpotifyFail.signin { if v === view { drop(); set(.signin) } }
            catch SpotifyFail.none { if v === view { stop() } }
            catch { if v === view { after(1) { [weak self] in self?.again() } } }
        }
    }
    private func failed(_ kind: String, _ words: String) {
        NSLog("Samara Player: Spotify's page said %@ %@", kind, words)
        switch kind {
        case "authentication_error" where words.lowercased().contains("scope"): drop(); set(.signin)
        case "account_error": drop(); set(.premium)
        case "authentication_error", "initialization_error": again()
        default: break     // one song that would not play: Spotify moves on by itself
        }
    }
    private func heard(_ n: SpeakerNow?) {
        now = n
        // playing with the window covered must not be slowed down by macOS; the Mac may still go to sleep as it always does
        if n?.playing == true { if awake == nil { awake = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Playing music") } }
        else if let a = awake { ProcessInfo.processInfo.endActivity(a); awake = nil }
        onNow(n)
    }

    // ------------------------------------------------------------ the page itself

    nonisolated func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(speakerMayLoad(a.request.url, mainFrame: a.targetFrame?.isMainFrame ?? true) ? .allow : .cancel)
    }
    nonisolated func webViewWebContentProcessDidTerminate(_ w: WKWebView) { Task { @MainActor in if w === self.view { self.again() } } }
    nonisolated func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { Task { @MainActor in if w === self.view { self.again() } } }
}

/** WebKit keeps its message handlers strongly; this breaks the loop. */
private final class SpeakerEar: NSObject, WKScriptMessageHandler {
    weak var to: Speaker?
    init(_ to: Speaker) { self.to = to }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { to?.userContentController(c, didReceive: m) }
}
