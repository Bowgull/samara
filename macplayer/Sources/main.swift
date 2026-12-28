// Samara Player: Samara's mini player on its own, a small native Mac app (2026-12-28, his picks: Swift, just the player,
// no Dock icon, nothing else running; launched from Spotlight or the terminal; closing it quits it). It shares Samara's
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
        player = PlayerWindow(files: PageFiles(root: pages), music: Music())
        player.onClosed = { NSApp.terminate(nil) }     // closing the player is closing the app
        player.open()
    }
    /** Opened again (Spotlight, `open -a`, Samara's Dock menu) while it runs: the player comes forward. */
    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows: Bool) -> Bool { player.open(); return false }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
