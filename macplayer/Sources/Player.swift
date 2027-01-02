// Samara Player's two windows (a port of Samara's src/miniplayer.ts): the player and its own ··· menu. Both show
// Samara's own pages (pages/miniplayer.html, pages/playermenu.html), copied in whole when the app is built, so the look
// is Samara's to the pixel. The page talks through `window.player`, the same doors Samara's preload gives it
// (src/playerpreload.cjs), here carried by WebKit's message handler.
//
// The player never takes the keyboard (a non-activating panel that can't become key), so pressing Pause over a game
// never pulls the game out of focus. It floats, like Samara's on the Mac, and follows him onto every Space.
import AppKit
import WebKit

let foldResponse = 0.5, foldDamping = 0.825
private let minOpacity = 0.3
let pageScheme = "samara-player"
/** SAMARA_PLAYER_DEBUG=1: every message between the app and its pages goes to the log. */
let debugTalk = ProcessInfo.processInfo.environment["SAMARA_PLAYER_DEBUG"] != nil

// ---------------------------------------------------------------- the page's files and doors

/** Serves the copied pages folder on samara-player://app/, so the page's modules, fonts and art load as its own. */
final class PageFiles: NSObject, WKURLSchemeHandler {
    let root: URL
    init(root: URL) { self.root = root.standardizedFileURL }
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "png": "image/png", "woff2": "font/woff2",
                                "ttf": "font/ttf", "svg": "image/svg+xml", "json": "application/json", "gif": "image/gif", "webp": "image/webp"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app" else { return fail(task) }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        // only files inside the pages folder
        guard file.path.hasPrefix(root.path + "/") else { return fail(task) }
        var data: Data
        if file.lastPathComponent == "mac-see-through.css" {
            // not a file: on the Mac the player's corners are see-through (Samara inserts this same rule into its page)
            data = Data("html,body{background:transparent !important}".utf8)
        } else {
            guard let d = try? Data(contentsOf: file) else { return fail(task) }
            data = d
        }
        let ext = file.pathExtension.lowercased()
        if file.lastPathComponent == "miniplayer.html", let s = String(data: data, encoding: .utf8) {
            data = Data(s.replacingOccurrences(of: "</head>", with: "<link rel=\"stylesheet\" href=\"mac-see-through.css\">\n</head>").utf8)
        }
        let r = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                headerFields: ["Content-Type": Self.types[ext] ?? "application/octet-stream", "Cache-Control": "no-store"])!
        task.didReceive(r)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
    private func fail(_ task: WKURLSchemeTask) { task.didFailWithError(URLError(.fileDoesNotExist)) }
}

/** The page's `window.player`, exactly the preload's doors. Nothing else is given to the page. */
private let bridgeJS = """
(() => {
  const subs = Object.create(null);
  const on = (ch) => (fn) => { (subs[ch] = subs[ch] || []).push(fn); return () => { subs[ch] = subs[ch].filter((f) => f !== fn); }; };
  const post = (ch, v) => window.webkit.messageHandlers.player.postMessage({ ch, v: v === undefined ? null : v });
  Object.defineProperty(window, '__playerEmit', { value: (ch, v) => { for (const f of (subs[ch] || []).slice()) { try { f(v); } catch (e) { post('page:error', ch + ': ' + String((e && e.stack) || e).slice(0, 600)); } } } });
  const num = (x) => Number(x) || 0;
  // the page's own scripts (modules) have all run by DOMContentLoaded: only then is it told anything
  document.addEventListener('DOMContentLoaded', () => post('page:loaded'), { once: true });
  window.player = Object.freeze({
    onMedia: on('player:media'), onUi: on('player:ui'), onAwake: on('player:awake'), onNote: on('player:note'), onLyrics: on('player:lyrics'),
    onMouse: on('player:mouse'), onRoom: on('player:room'), roomed: (n) => post('player:roomed', num(n)),
    ready: () => post('player:ready'),
    cmd: (op, value) => post('player:cmd', typeof value === 'number' ? { op: String(op), value } : { op: String(op) }),
    menu: (r) => post('player:menu', r && typeof r === 'object' ? { x: num(r.x), y: num(r.y), width: num(r.width), height: num(r.height) } : null),
    onMenu: on('player:menushow'),
    menuSize: (w, h) => post('player:menusize', { w: num(w), h: num(h) }),
    menuPick: (kind, value) => post('player:menupick', { kind: String(kind), value: typeof value === 'boolean' ? value : String(value ?? '') }),
    shade: () => post('player:shade'), pin: () => post('player:pin'), opacity: (n) => post('player:opacity', Number(n)),
    resize: (edge) => post('player:resize', String(edge)),
    drag: (a) => post('player:drag', a && typeof a === 'object' ? { phase: String(a.phase), dx: num(a.dx), dy: num(a.dy) } : null),
    close: () => post('player:close'),
  });
})();
"""

/** A click on a window that isn't in front still lands (the player is never the key window). */
final class PageView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/** One page in one window: its doors in, and a queue for what is said before it has loaded. */
@MainActor final class Page: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    let view: PageView
    private var loaded = false
    private var queued: [(String, Any)] = []
    var heard: (String, Any?) -> Void = { _, _ in }
    /** The page has run its scripts (it draws right after). */
    var onLoaded: () -> Void = {}

    init(file: String, files: PageFiles) {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(files, forURLScheme: pageScheme)
        c.userContentController.addUserScript(WKUserScript(source: bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.suppressesIncrementalRendering = true
        view = PageView(frame: .zero, configuration: c)
        super.init()
        c.userContentController.add(WeakHandler(self), name: "player")
        view.setValue(false, forKey: "drawsBackground")
        view.navigationDelegate = self
        view.load(URLRequest(url: URL(string: "\(pageScheme)://app/\(file)")!))
    }

    nonisolated func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        // only the page's own top frame speaks
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == pageScheme,
              let o = m.body as? JSON, let ch = o["ch"] as? String else { return }
        let v = o["v"] is NSNull ? nil : o["v"]
        if ch == "page:error" { NSLog("Samara Player page error: %@", v as? String ?? "?"); return }
        if ch == "page:loaded" { Task { @MainActor in self.flush() }; return }
        if debugTalk { NSLog("page says %@", ch) }
        Task { @MainActor in self.heard(ch, v) }
    }
    private func flush() {
        loaded = true
        onLoaded()
        let q = queued; queued = []
        for (ch, v) in q { send(ch, v) }
    }
    // the page never leaves its own files
    nonisolated func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(a.request.url?.scheme == pageScheme ? .allow : .cancel)
    }

    func send(_ ch: String, _ v: Any) {
        if debugTalk { NSLog("app says %@%@", ch, loaded ? "" : " (held until the page loads)") }
        guard loaded else { queued.append((ch, v)); return }
        guard JSONSerialization.isValidJSONObject([v]), let d = try? JSONSerialization.data(withJSONObject: v, options: [.fragmentsAllowed]),
              let js = String(data: d, encoding: .utf8) else { NSLog("Samara Player: could not send %@ to the page", ch); return }
        view.evaluateJavaScript("window.__playerEmit(\(jsString(ch)), \(js))", completionHandler: nil)
    }
}

private func jsString(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\"" }

/** WebKit keeps its message handlers strongly; this breaks the loop. */
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var to: WKScriptMessageHandler?
    init(_ to: WKScriptMessageHandler) { self.to = to }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { to?.userContentController(c, didReceive: m) }
}

// ---------------------------------------------------------------- screen sums (Samara keeps its place top-left, y down)

/** The Mac's screen sums are bottom-up from the first screen; Samara's (Electron's) are top-down. These turn one into the other. */
enum Flip {
    static var h0: CGFloat { NSScreen.screens.first?.frame.height ?? 0 }
    /** A top-down point (Samara's x, y of a window's top-left) to the Mac's window origin, for a window `h` tall. */
    static func origin(x: CGFloat, y: CGFloat, h: CGFloat) -> NSPoint { NSPoint(x: x, y: h0 - y - h) }
    /** A Mac frame to Samara's top-left x, y. */
    static func topLeft(_ f: NSRect) -> (x: CGFloat, y: CGFloat) { (f.minX, h0 - f.maxY) }
    /** A Mac rect (screen) to a top-down rect. */
    static func down(_ r: NSRect) -> NSRect { NSRect(x: r.minX, y: h0 - r.maxY, width: r.width, height: r.height) }
    static func up(_ r: NSRect) -> NSRect { NSRect(x: r.minX, y: h0 - r.maxY, width: r.width, height: r.height) }
}

// ---------------------------------------------------------------- the player

/**
 * The Mac ignores a cursor set by an app that isn't in front, and the player never is, so the edges would never show
 * their resize arrows. This is WindowServer's own switch for that; it is private, so it is looked up, and without it only the arrows are missing.
 */
private func cursorsWhileBehind() {
    typealias Main = @convention(c) () -> Int32
    typealias Setter = @convention(c) (Int32, Int32, CFString, CFTypeRef) -> Int32
    let all = UnsafeMutableRawPointer(bitPattern: -2)   // RTLD_DEFAULT
    guard let m = dlsym(all, "CGSMainConnectionID"), let f = dlsym(all, "CGSSetConnectionProperty") else { return }
    let me = unsafeBitCast(m, to: Main.self)()
    _ = unsafeBitCast(f, to: Setter.self)(me, me, "SetsCursorInBackground" as CFString, kCFBooleanTrue)
}

final class PlayerPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

@MainActor final class PlayerWindow: NSObject, NSWindowDelegate, PlayerSink {
    private let files: PageFiles
    private let music: Music
    private let prefsFile = stateDir.appendingPathComponent("player.json")
    private var prefs: PlayerPrefs
    private var window: PlayerPanel?
    private var page: Page?
    private var pinned = false
    private var opacity = 1.0
    private var drag: (origin: NSPoint, mouse: NSPoint)?
    private var fold: (from: NSRect, to: NSRect, t0: Date, timer: Timer)?
    private var pull: (from: NSRect, at: NSRect, mouse: NSPoint, edge: String, watcher: Any, ended: Bool)?
    private enum Room { case no, opening, open, shutting }
    private var roomy = Room.no, roomAsk = 0, roomThen: (() -> Void)?, stand: NSImageView?, pullWatch: Timer?
    /** Screen pixels to one of the page's, and to one art pixel. */
    private var zoom: CGFloat { prefs.big ? 1.5 : 1 }
    private var unit: CGFloat { 2 * zoom }
    private var size: NSSize { NSSize(width: CGFloat(prefs.w) * unit, height: CGFloat(prefs.h) * unit) }
    private var now: JSON?
    private var note: String?
    private var sign = "ok"
    private var devs: [JSON]?
    private var devErr: String?
    private var lyrKey = ""
    private var lyrSeen: [String: Lyrics?] = [:]
    private var lyrRetry: Timer?
    private var watched: Bool?
    let menu: MenuWindow
    var onClosed: () -> Void = {}

    init(files: PageFiles, music: Music) {
        self.files = files
        self.music = music
        prefs = PlayerPrefs(readJSONFile(prefsFile))
        menu = MenuWindow(files: files)
        super.init()
        menu.state = { [weak self] in self?.menuState() ?? [:] }
        menu.picked = { [weak self] kind, v in self?.picked(kind, v) }
        menu.openChanged = { [weak self] _ in self?.sendUi() }
        music.player = self
        sign = music.signInState
    }

    var isOpen: Bool { window != nil }

    /** Open it, or bring it forward where it is. */
    func open() {
        if let w = window { w.orderFrontRegardless(); return }
        prefs = PlayerPrefs(readJSONFile(prefsFile))   // Samara may have moved it or changed a choice
        let w = PlayerPanel(contentRect: NSRect(origin: spot(), size: size),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        w.isOpaque = false
        w.backgroundColor = .clear
        w.hasShadow = true
        w.hidesOnDeactivate = false
        w.isReleasedWhenClosed = false
        w.level = .floating
        w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        w.title = "Music"
        w.delegate = self
        cursorsWhileBehind()
        let p = Page(file: "miniplayer.html", files: files)
        p.heard = { [weak self] ch, v in self?.hear(ch, v) }
        // the shadow follows the wood's rounded edge once the page has drawn it (it is worked out from what is shown)
        p.onLoaded = { [weak w] in DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { w?.invalidateShadow() } }
        p.view.frame = NSRect(origin: .zero, size: size)
        p.view.pageZoom = zoom
        p.view.autoresizingMask = [.width, .height]
        let holder = MouseWatch(frame: p.view.frame)     // the page sits in it, with room for its stand-in (startPull)
        holder.changed = { [weak p] inside in p?.send("player:mouse", inside) }
        holder.addSubview(p.view)
        w.contentView = holder
        window = w; page = p
        w.orderFrontRegardless()
        NotificationCenter.default.addObserver(self, selector: #selector(seen), name: NSWindow.didChangeOcclusionStateNotification, object: w)
        watch()
    }

    func close() {
        guard let w = window else { return }
        drag = nil
        dropPull()
        if let f = fold { w.setFrame(f.to, display: false) }
        stopFold()
        savePlace()
        menu.close()
        NotificationCenter.default.removeObserver(self, name: NSWindow.didChangeOcclusionStateNotification, object: w)
        w.orderOut(nil)
        w.contentView = nil
        window = nil; page = nil
        watch()
        onClosed()
    }

    // ------------------------------------------------------------ what the page says

    private func hear(_ ch: String, _ v: Any?) {
        switch ch {
        case "player:ready": push()
        case "player:cmd": if let c = PlayerCmd.check(v) { music.cmd(c) }
        case "player:menu": openMenu(v as? JSON)
        case "player:shade": menu.close(); setShade(!prefs.shade)
        case "player:pin": setPinned(!pinned)
        case "player:opacity": if let n = finite(v) { opacity = max(minOpacity, min(1, n)); window?.alphaValue = opacity; sendUi() }
        case "player:drag": dragged(v as? JSON)
        case "player:roomed": if let n = finite(v), Int(n) == roomAsk { let f = roomThen; roomThen = nil; f?() }
        case "player:resize": if let e = v as? String { startPull(e) }
        case "player:close": close()
        default: break
        }
    }

    private func openMenu(_ r: JSON?) {
        guard let w = window, let r = r, pull == nil else { return }
        let z = zoom, n = { (k: String) in (CGFloat(finite(r[k]) ?? 0) * z).rounded() }
        let player = Flip.down(w.frame)
        let key = NSRect(x: player.minX + n("x"), y: player.minY + n("y"), width: n("width"), height: n("height"))
        if menu.toggle(key: key, player: player) { devs = nil; devErr = nil; music.devices() }
    }

    private func dragged(_ a: JSON?) {
        guard let w = window, let a = a else { return }
        // measured by the Mac's own mouse, not the page's numbers: those change with the page's zoom
        let m = NSEvent.mouseLocation
        switch a["phase"] as? String {
        case "start": guard pull == nil else { return }; finishFold(); drag = (w.frame.origin, m)
        case "move": if let s = drag { w.setFrameOrigin(NSPoint(x: (s.origin.x + m.x - s.mouse.x).rounded(), y: (s.origin.y + m.y - s.mouse.y).rounded())) }
        case "end", "cancel": drag = nil; savePlace(); menu.close()
        default: break
        }
    }

    // ------------------------------------------------------------ any size, by its edges and corners (sheet 127)

    private func startPull(_ edge: String) {
        guard let w = window, let v = page?.view, pull == nil, ["n", "s", "e", "w", "ne", "nw", "se", "sw"].contains(edge), NSEvent.pressedMouseButtons & 1 == 1 else { return }
        finishFold()
        menu.close()
        guard let watcher = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDragged, .leftMouseUp], handler: { [weak self] e in
            let up = e.type == .leftMouseUp, m = NSEvent.mouseLocation     // where it is now, not when its turn comes
            Task { @MainActor in self?.pulled(m); if up { self?.endPull() } }
            return e
        }) else { return }
        // the button let go somewhere the Mac never told us about: the pull still ends
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] t in
            if NSEvent.pressedMouseButtons & 1 == 1 { return }
            t.invalidate()
            guard let s = self else { return }
            Task { @MainActor in s.endPull() }
        }
        RunLoop.main.add(t, forMode: .common)
        pullWatch?.invalidate(); pullWatch = t
        let f = w.frame, west = edge.contains("w"), north = edge.contains("n")
        pull = (f, f, NSEvent.mouseLocation, edge, watcher, false)
        guard west || north else { return }
        // The Mac moves a window a moment before the page in it redraws, so pulling the left or the top made the far side
        // tremble. For those the window takes all the room it could need, see-through, and holds still while the page
        // moves and sizes the player in it. A picture of the player stands in while the window changes.
        let rw = max(f.width, 400 * unit), rh = max(f.height, 280 * unit)
        let big = NSRect(x: west ? f.maxX - rw : f.minX, y: north ? f.minY : f.maxY - rh, width: rw, height: rh)
        standIn(f)
        roomy = .opening
        w.setFrame(big, display: false)
        stand?.frame = f.offsetBy(dx: -big.minX, dy: -big.minY)
        v.frame = NSRect(origin: .zero, size: big.size)
        room(f.size) { [weak self] in
            guard let s = self else { return }
            s.showPage()
            s.roomy = .open
            if let p = s.pull { s.room(p.at.size); if p.ended { s.shutRoom() } }
        }
    }
    private func pulled(_ m: NSPoint) {
        guard let p = pull, !p.ended, let w = window else { return }
        let r = PlayerSize.pulled(p.from, edge: p.edge, dx: m.x - p.mouse.x, dy: m.y - p.mouse.y, unit: unit).frame
        if r == p.at { return }
        pull?.at = r
        switch roomy {
        case .no: w.setFrame(r, display: true)
        case .open: room(r.size); w.invalidateShadow()
        case .opening, .shutting: break
        }
    }
    private func endPull() {
        guard let p = pull, !p.ended else { return }
        NSEvent.removeMonitor(p.watcher)
        pullWatch?.invalidate(); pullWatch = nil
        pull?.ended = true
        if roomy == .no { settle() } else if roomy == .open { shutRoom() }     // still opening: it shuts once it is open
    }
    /** Back to a window just the player's size: the page is let finish drawing, its picture stands in, the window changes. */
    private func shutRoom() {
        guard let p = pull else { return }
        roomy = .shutting
        room(p.at.size) { [weak self] in
            guard let s = self, let w = s.window, let v = s.page?.view else { return }
            s.standIn(p.at)
            w.setFrame(p.at, display: false)
            s.stand?.frame = NSRect(origin: .zero, size: p.at.size)
            v.frame = NSRect(origin: .zero, size: p.at.size)
            s.room(nil) { [weak self] in self?.showPage(); self?.roomy = .no; self?.settle() }
        }
    }
    /** The pull is over: what it came to is kept. */
    private func settle() {
        guard let p = pull else { return }
        pull = nil
        let was = prefs
        prefs.w = Int((p.at.width / unit).rounded()); prefs.h = Int((p.at.height / unit).rounded())
        prefs.shade = prefs.h < PlayerSize.folded
        // pulled down to a strip: it unfolds to what it was; a strip pulled wider unfolds that wide
        if !prefs.shade { prefs.backW = prefs.w; prefs.backH = prefs.h }
        else if !was.shade { prefs.backW = was.w; prefs.backH = was.h }
        else if prefs.w != was.w { prefs.backW = prefs.w }
        savePlace()
        sendUi()
        settleShadow()
    }
    /** Closing in the middle of a pull: no waiting for the page. */
    private func dropPull() {
        guard let p = pull, let w = window else { return }
        if !p.ended { NSEvent.removeMonitor(p.watcher) }
        pullWatch?.invalidate(); pullWatch = nil
        roomThen = nil; roomy = .no
        showPage()
        w.setFrame(p.at, display: false)
        settle()
    }
    /** Tells the page how big to draw the player in the window's room, by which corner (nil: the whole window again), and hears when it is drawn. */
    private func room(_ s: NSSize?, then: (() -> Void)? = nil) {
        guard let pg = page, let e = pull?.edge else { return }
        roomAsk += 1
        let n = roomAsk
        if let t = then {
            roomThen = t
            // a page that never answers must not leave the window wide open
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in guard let s = self, s.roomAsk == n, let f = s.roomThen else { return }; s.roomThen = nil; f() }
        }
        let v = pg.view.frame.size
        var o: JSON = ["n": n, "vw": Double(v.width / zoom), "vh": Double(v.height / zoom)]
        if let s = s { o["w"] = Double(s.width / zoom); o["h"] = Double(s.height / zoom); o["right"] = e.contains("w"); o["bottom"] = e.contains("n") }
        pg.send("player:room", o)
    }
    /** A picture of the player exactly where it is (`at`, on screen), over the page, which is unseen until showPage(). */
    private func standIn(_ at: NSRect) {
        guard let w = window, let v = page?.view, let host = w.contentView else { return }
        stand?.removeFromSuperview()
        if let i = CGWindowListCreateImage(Flip.down(at), .optionIncludingWindow, CGWindowID(w.windowNumber), [.boundsIgnoreFraming, .bestResolution]) {
            let s = NSImageView(frame: at.offsetBy(dx: -w.frame.minX, dy: -w.frame.minY))
            s.image = NSImage(cgImage: i, size: at.size)
            s.imageScaling = .scaleAxesIndependently
            host.addSubview(s)
            stand = s
            v.alphaValue = 0
        }
    }
    private func showPage() { page?.view.alphaValue = 1; stand?.removeFromSuperview(); stand = nil }
    /** The shadow is worked out from what is drawn, and the page draws a moment after the window changes. */
    private func settleShadow() { DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in self?.window?.invalidateShadow() } }

    private func setBig(_ on: Bool) {
        guard on != prefs.big, pull == nil else { return }
        finishFold()
        prefs.big = on
        guard let w = window else { return }
        page?.view.pageZoom = zoom
        w.setFrame(inside(NSRect(x: w.frame.minX, y: w.frame.maxY - size.height, width: size.width, height: size.height)), display: true)
        savePlace()
        sendUi()
        settleShadow()
    }

    private func picked(_ kind: String, _ v: Any?) {
        switch kind {
        case "picture": if let s = v as? String, pictures.contains(s) { prefs.picture = s } else { return }
        case "bars": if let b = v as? Bool { prefs.bars = b } else { return }
        case "lyrics": if let b = v as? Bool { prefs.lyrics = b } else { return }
        case "idle": if let b = v as? Bool { prefs.idle = b } else { return }
        case "big": if let b = v as? Bool { setBig(b) } else { return }
        case "device": if let s = v as? String { music.transfer(s) }; return
        case "signin": music.signIn(); return
        default: return
        }
        savePrefs()
        sendUi()
        if kind == "lyrics" { lyrics() }
    }

    private func setPinned(_ on: Bool) {
        pinned = on
        // Samara's Mac rule: it always floats; pinned lifts it over everything
        window?.level = on ? .screenSaver : .floating
        sendUi()
    }

    // ------------------------------------------------------------ full <-> shade, on a spring, in whole pixels

    private func setShade(_ on: Bool) {
        guard on != prefs.shade, pull == nil, let w = window else { return }
        stopFold()
        if on { prefs.backW = prefs.w; prefs.backH = prefs.h }
        // a strip is never narrower than its own parts
        (prefs.w, prefs.h) = on ? (max(100, prefs.w), PlayerSize.strip) : (prefs.backW, prefs.backH)
        prefs.shade = on
        savePrefs()
        sendUi()
        let from = w.frame, to = inside(NSRect(x: from.minX, y: from.maxY - size.height, width: size.width, height: size.height))
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { w.setFrame(to, display: true); savePlace(); settleShadow(); return }
        let t = Timer(timeInterval: 1.0 / 60, repeats: true) { [weak self] _ in guard let s = self else { return }; Task { @MainActor in s.foldStep() } }
        RunLoop.main.add(t, forMode: .common)
        fold = (from, to, Date(), t)
        foldStep()
    }
    private func foldStep() {
        guard let f = fold, let w = window else { stopFold(); return }
        let t = Date().timeIntervalSince(f.t0)
        let k = CGFloat(springAt(t, response: foldResponse, zeta: foldDamping))
        if t > 1.2 || (t > 0.3 && abs(1 - k) < 0.002) { finishFold(); return }
        // the width at once, the height on the spring, in whole art pixels; the top moves only if the screen's bottom is near
        let h = max(CGFloat(PlayerSize.strip) * unit, ((f.from.height + (f.to.height - f.from.height) * k) / unit).rounded() * unit)
        let top = (f.from.maxY + (f.to.maxY - f.from.maxY) * min(1, k)).rounded()
        let r = NSRect(x: f.to.minX, y: top - h, width: f.to.width, height: h)
        if w.frame != r { w.setFrame(r, display: true) }
    }
    private func stopFold() { fold?.timer.invalidate(); fold = nil }
    /** Straight to where the fold was going. */
    private func finishFold() {
        guard let f = fold, let w = window else { return }
        w.setFrame(f.to, display: true)
        stopFold()
        savePlace()
        settleShadow()
    }

    // ------------------------------------------------------------ seen or not

    @objc private func seen() {
        guard let w = window else { return }
        page?.send("player:awake", w.occlusionState.contains(.visible))
        watch()
    }
    /** Spotify is asked anything only while the player can be seen. */
    private func watch() {
        let on = window?.isVisible == true && window?.occlusionState.contains(.visible) == true
        if on == watched { return }
        watched = on
        music.watch(on)
    }

    // ------------------------------------------------------------ what the page is told (PlayerSink)

    func media(_ m: JSON) {
        guard m["t"] as? String == "media.now" else { return }
        let prev = now
        if !(m["app"] is String) { var x = m; x["thumb"] = NSNull(); now = x }
        else {
            var x = prev ?? [:]
            for (k, v) in m { x[k] = v }
            if m["thumb"] == nil { x["thumb"] = prev?["thumb"] ?? NSNull() }
            now = x
        }
        page?.send("player:media", m["thumb"] == nil && prev != nil ? m : (now ?? m))
        lyrics()
    }
    func setNote(_ t: String?) {
        note = t.flatMap { $0.isEmpty ? nil : String($0.prefix(80)) }
        page?.send("player:note", note.map { $0 as Any } ?? NSNull())
    }
    func setDevices(_ list: [JSON], error: String?) { devs = list; devErr = error; menu.refresh() }
    func setSignIn(_ s: String) { if s == sign { return }; sign = s; menu.refresh() }

    private func ui() -> JSON {
        ["picture": prefs.picture, "bars": prefs.bars, "lyrics": prefs.lyrics, "idle": prefs.idle, "menu": menu.isOpen, "shade": prefs.shade,
         "pinned": pinned, "opacity": opacity, "big": prefs.big, "through": false]
    }
    private func sendUi() { page?.send("player:ui", ui()) }
    private func menuState() -> JSON {
        let cover: Any = (now?["thumb"] as? String).map { $0 as Any } ?? NSNull()
        let devices: Any = devs.map { $0 as Any } ?? NSNull(), devicesError: Any = devErr.map { $0 as Any } ?? NSNull()
        return ["picture": prefs.picture, "bars": prefs.bars, "lyrics": prefs.lyrics, "idle": prefs.idle, "big": prefs.big, "cover": cover,
                "devices": devices, "devicesError": devicesError, "signIn": sign != "ok", "signingIn": sign == "waiting"]
    }
    private func push() {
        sendUi()
        if let n = now { page?.send("player:media", n) }
        if let t = note { page?.send("player:note", t) }
        if !lyrKey.isEmpty, let l = lyrSeen[lyrKey] { sendLyrics(lyrKey, l, failed: false) }
    }

    // ------------------------------------------------------------ lyrics: only while switched on, one ask per song

    private func sendLyrics(_ key: String, _ l: Lyrics?, failed: Bool) {
        let lines: Any = l?.lines.map { $0.map { ["t": $0.t, "text": $0.text] as JSON } } ?? NSNull()
        page?.send("player:lyrics", ["key": key, "lines": lines, "instrumental": l?.instrumental == true, "timed": l?.timed != false, "failed": failed, "done": true] as JSON)
    }
    private func lyrics() {
        let title = now?["title"] as? String ?? "", artist = now?["artist"] as? String ?? ""
        let key = prefs.lyrics && !title.isEmpty && !artist.isEmpty ? lyricsKey(artist: artist, title: title) : ""
        if key == lyrKey { return }
        lyrKey = key
        if key.isEmpty { page?.send("player:lyrics", ["key": "", "lines": NSNull(), "instrumental": false, "done": true] as JSON); return }
        lyrRetry?.invalidate(); lyrRetry = nil
        if let seen = lyrSeen[key] { sendLyrics(key, seen, failed: false); return }
        page?.send("player:lyrics", ["key": key, "lines": NSNull(), "instrumental": false, "done": false] as JSON)
        let album = now?["album"] as? String, duration = finite(now?["duration"])
        Task { @MainActor in
            let r = await fetchLyrics(title: title, artist: artist, album: album, duration: duration, get: liveGetter())
            switch r {
            case .error:
                // LRCLIB could not be reached: said so, and asked again in 30 s while it is still this song
                if lyrKey == key {
                    sendLyrics(key, nil, failed: true)
                    lyrRetry = Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { [weak self] _ in
                        guard let s = self else { return }
                        Task { @MainActor in guard s.lyrKey == key else { return }; s.lyrKey = ""; s.lyrics() }
                    }
                }
            case .none, .found:
                var l: Lyrics? = nil
                if case .found(let x) = r { l = x }
                if lyrSeen.count > 200 { lyrSeen.removeAll() }
                lyrSeen[key] = .some(l)
                if lyrKey == key { sendLyrics(key, l, failed: false) }
            }
        }
    }

    // ------------------------------------------------------------ where it goes (shared with Samara's player.json)

    /** The nearest place where all of it is on the screen it is mostly on. */
    private func inside(_ r: NSRect) -> NSRect {
        let a = (NSScreen.screens.max { l, m in let x = l.frame.intersection(r), y = m.frame.intersection(r); return x.width * x.height < y.width * y.height } ?? NSScreen.main ?? NSScreen.screens[0]).visibleFrame
        // taller or wider than the screen: its top left, where the keys to shrink it are
        return NSRect(x: max(a.minX, min(a.maxX - r.width, r.minX)), y: min(a.maxY - r.height, max(a.minY, r.minY)), width: r.width, height: r.height)
    }
    private func spot() -> NSPoint {
        if let x = prefs.x, let y = prefs.y {
            let r = NSRect(origin: Flip.origin(x: CGFloat(x), y: CGFloat(y), h: size.height), size: size)
            if NSScreen.screens.contains(where: { $0.frame.intersects(r) }) { return inside(r).origin }
        }
        // the Mac: top right (the Dock is at the bottom)
        let area = (NSScreen.screens.first ?? NSScreen.main!).visibleFrame
        return NSPoint(x: area.maxX - size.width - 24, y: area.maxY - 24 - size.height)
    }
    private func savePlace() {
        guard let w = window, drag == nil, pull == nil, fold == nil else { return }
        let tl = Flip.topLeft(w.frame)
        prefs.x = Int(tl.x.rounded()); prefs.y = Int(tl.y.rounded())
        savePrefs()
    }
    private func savePrefs() {
        // keep whatever else Samara wrote there
        var j = readJSONFile(prefsFile) as? JSON ?? [:]
        for (k, v) in prefs.json { j[k] = v }
        writeJSONFile(prefsFile, j)
    }

    func windowDidMove(_ n: Notification) { savePlace() }
}

// ---------------------------------------------------------------- its own menu (the ··· key)

final class MenuPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

/**
 * The menu is its own small see-through window under the ··· key (above the player when the screen's bottom is near,
 * beside it when neither fits). It takes the keyboard while up (Esc closes it) and goes when he clicks away or picks.
 */
@MainActor final class MenuWindow: NSObject, NSWindowDelegate {
    private let files: PageFiles
    private var win: MenuPanel?
    private var page: Page?
    private var pending = false
    private var shownAt = Date.distantPast, closedAt = Date.distantPast
    private var key: NSRect?, player: NSRect?
    var state: () -> JSON = { [:] }
    var picked: (String, Any?) -> Void = { _, _ in }
    var openChanged: (Bool) -> Void = { _ in }

    init(files: PageFiles) { self.files = files }
    var isOpen: Bool { win?.isVisible == true || pending }

    private func ensure() -> (MenuPanel, Page) {
        if let w = win, let p = page { return (w, p) }
        let w = MenuPanel(contentRect: NSRect(x: 0, y: 0, width: 320, height: 360), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        w.isOpaque = false
        w.backgroundColor = .clear
        w.hasShadow = false
        w.hidesOnDeactivate = false
        w.isReleasedWhenClosed = false
        w.level = .screenSaver
        w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        w.delegate = self
        let p = Page(file: "playermenu.html", files: files)
        p.heard = { [weak self] ch, v in self?.hear(ch, v) }
        p.view.autoresizingMask = [.width, .height]
        p.view.frame = w.contentView!.bounds
        w.contentView = p.view
        win = w; page = p
        return (w, p)
    }

    /** The ··· key and the player (top-down screen rects). Opens under the key, or closes it. True when it opens. */
    func toggle(key k: NSRect, player pl: NSRect) -> Bool {
        // a click on ··· while the menu is up first takes its focus away (it closes on that): that click must not reopen it
        if isOpen || Date().timeIntervalSince(closedAt) < 0.3 { close(); return false }
        key = k; player = pl
        let (w, p) = ensure()
        pending = true
        // WebKit doesn't draw a page in a window that is off screen, so the menu could never measure itself: it goes on
        // screen unseen, under the key, until it has said its size
        w.alphaValue = 0.01
        w.setFrameTopLeftPoint(NSPoint(x: k.minX, y: Flip.h0 - k.maxY))
        w.orderFrontRegardless()
        p.send("player:menushow", state())
        return true
    }
    func refresh() { guard isOpen else { return }; page?.send("player:menushow", state()) }

    private func hear(_ ch: String, _ v: Any?) {
        switch ch {
        case "player:menusize": sized(v as? JSON)
        case "player:menupick":
            guard let m = v as? JSON else { return }
            close()
            picked(m["kind"] as? String ?? "", m["value"])
        default: break
        }
    }

    private func sized(_ r: JSON?) {
        guard let w = win, let k = key, let pl = player, let r = r, pending || w.isVisible else { return }
        let mw = min(480, max(120, CGFloat(finite(r["w"]) ?? 0).rounded())), mh = min(640, max(60, CGFloat(finite(r["h"]) ?? 0).rounded()))
        let screen = NSScreen.screens.first { Flip.down($0.frame).contains(NSPoint(x: k.midX, y: k.midY)) } ?? NSScreen.main ?? NSScreen.screens[0]
        let a = Flip.down(screen.visibleFrame)
        let gap: CGFloat = 2
        // its right edge under the key's right edge; below the player, else above it, else beside it
        let x = max(a.minX, min(a.maxX - mw, k.maxX - mw + 6))
        var at = NSPoint(x: x, y: pl.maxY + gap)
        if at.y + mh > a.maxY {
            at = NSPoint(x: x, y: pl.minY - gap - mh)
            if at.y < a.minY {
                let left = pl.minX - gap - mw, right = pl.maxX + gap
                let sx = left >= a.minX ? left : right + mw <= a.maxX ? right : x
                at = NSPoint(x: sx, y: max(a.minY, min(a.maxY - mh, k.minY)))
            }
        }
        w.setFrame(Flip.up(NSRect(x: at.x.rounded(), y: at.y.rounded(), width: mw, height: mh)), display: true)
        if pending {
            pending = false
            shownAt = Date()
            w.alphaValue = 1
            w.makeKeyAndOrderFront(nil)
            openChanged(true)
        }
    }

    func windowDidResignKey(_ n: Notification) { if Date().timeIntervalSince(shownAt) > 0.12 { close() } }

    func close() {
        let was = isOpen
        pending = false
        if let w = win, w.isVisible { w.orderOut(nil); closedAt = Date() }
        if was { page?.send("player:menushow", NSNull()); openChanged(false) }
    }
}
