// The page's own mouse events can't be trusted here: WebKit only passes hovering to a window that is active, and the
// player never is. A click still says "the mouse came in" and nothing ever says it left. So the window watches instead.
import AppKit

/** Holds the page, and says when the mouse comes onto the player and when it leaves, active or not. */
final class MouseWatch: NSView {
    var changed: (_ inside: Bool) -> Void = { _ in }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.filter { $0.owner === self }.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
    }
    override func mouseEntered(with event: NSEvent) { changed(true) }
    override func mouseExited(with event: NSEvent) { changed(false) }
}
