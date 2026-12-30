// Samara Player: Samara's mini player on its own, a small native Mac app (2026-12-28, his picks: Swift, just the player,
// no Dock icon, nothing else running; launched from Spotlight, the terminal or the link samara://player; closing it quits it). It shares Samara's
// Spotify sign-in and the player's choices (Samara's player.json and spotify.json on this Mac).
import AppKit

@MainActor final class App: NSObject, NSApplicationDelegate {
    private var player: PlayerWindow!
    nonisolated override init() { super.init() }

    func applicationDidFinishLaunching(_ n: Notification) {
        guard let pages = Bundle.main.resourceURL?.appendingPathComponent("pages"), FileManager.default.fileExists(atPath: pages.path) else {
            NSLog("Samara Player: its pages are missing from the app; rebuild it with macplayer/build.sh")
            NSApp.terminate(nil); return
        }
        let files = PageFiles(root: pages)
        player = PlayerWindow(files: files, music: Music(files: files))
        player.onClosed = { NSApp.terminate(nil) }     // closing the player is closing the app
        player.open()
    }
    /** Opened again (Spotlight, `open -a`, Samara's Dock menu) while it runs: the player comes forward. */
    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows: Bool) -> Bool { player.open(); return false }
    /**
     * A link: `open samara://player` (his pick, 2026-12-28) opens the player, or brings it forward. Only that one link
     * is known; anything else after samara:// does nothing. (A link that starts the app arrives as it opens the player.)
     */
    func application(_ a: NSApplication, open urls: [URL]) {
        for u in urls where u.scheme?.lowercased() == "samara" && u.host?.lowercased() == "player" { player?.open() }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
