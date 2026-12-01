// Window dragging from the parts of the titlebar area the page leaves empty; a double click there does what a double
// click on a title bar does. Everywhere else the clicks go to the page.
//
// WebKit has no CSS `app-region`. In the title bar's row of a full-size content view macOS gives a click to the web
// view, but drags the window itself when the pointer moves, wherever it started, the page's controls included (measured
// on macOS 27.2). A view over the page cannot change that: AppKit hands the row's mouse-downs to the web view without
// asking the views above it (measured: an AppKit view there never got a hit test), and a SwiftUI drag gesture never
// gets the click. So the window's mouse events are looked at first (MouseMonitor).
//
// Which point is free is the page's to say (owner, 2026-12-01; PagePointer.swift): the pointer's point in the area goes
// to the page as it moves, as AppKit has it (`nil` once it left the area, the window or its key status, or the area
// went, as while the page is covered; where it is now once the window moved under it), and again to each new document
// and each new bridge in one (`giveAgain`). A mouse-down in the area at a point the page answered with no control for
// starts the window's drag and never reaches the page; any other is the page's, also when it moves: the window is not
// movable while the pointer is in the area at such a point (`isMovable`, set as the pointer moves, drags or is released
// and as the area or the answer change: macOS decides before the app sees the mouse-down; only then, since a window
// that is not movable also ignores Window › Center and the tiling commands, so it is movable again when the window
// stops being key or a menu opens). A point the page has not answered for yet counts as a control: a click there is
// never lost to a drag, at most a drag waits for the answer. What the page answered is a frame and the answer's way old
// at most: a control painted in that time can lose a press to a drag. In full screen, where a window does not move,
// every click goes to the page and the page is asked nothing.
import AppKit

@MainActor
final class TitlebarDrag {
	private weak var window: NSWindow?
	private var monitor: MouseMonitor?
	private lazy var observers = Observers(self)
	/// The window's exits: one through its top edge onto the desktop has no move of the window after it.
	private var exits: NSTrackingArea?
	/// Whom AppKit tells of the exits: nobody; the monitor sees them first.
	private let exitOwner = NSResponder()
	/// The pointer as the page hears of it, and its answers.
	let pointer: PagePointer
	/// The titlebar area, in the page's viewport; none while the page is covered (the window drags as any).
	var area: CGRect = .zero {
		didSet {
			guard area != oldValue else { return }
			pointer.give(pointerInArea())
			followPointer()
		}
	}
	/// Where the pointer is in the page while the window is key and not in full screen, else `nil`: the window's.
	var pointerNow: () -> CGPoint?

	/// Drags `window` from the free parts of its titlebar area, the page told of the pointer through `send` (which
	/// returns the number it gave it).
	init(window: NSWindow, send: @escaping (CGPoint?) -> Int) {
		self.window = window
		pointer = PagePointer(send: send)
		pointerNow = { [weak window] in
			guard let window, window.isKeyWindow, !window.styleMask.contains(.fullScreen) else { return nil }
			return window.pagePoint(window.mouseLocationOutsideOfEventStream)
		}
		window.acceptsMouseMovedEvents = true
		// The pointer's moves, also while a button is down (a drag may leave the area), the releases and the exits.
		let events: NSEvent.EventTypeMask = [
			.leftMouseDown, .mouseMoved, .leftMouseDragged, .leftMouseUp, .rightMouseDragged, .rightMouseUp,
			.otherMouseDragged, .otherMouseUp, .mouseExited,
		]
		monitor = MouseMonitor(events) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
		let exits = NSTrackingArea(
			rect: .zero, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: exitOwner, userInfo: nil)
		window.contentView?.addTrackingArea(exits)
		self.exits = exits
		for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification, NSWindow.didMoveNotification] {
			observers.observe(name, object: window) { drag in
				drag.pointer.give(drag.pointerInArea())
				drag.followPointer()
			}
		}
		observers.observe(NSMenu.didBeginTrackingNotification, object: nil) { drag in
			drag.menus += 1
			drag.followPointer()
		}
		observers.observe(NSMenu.didEndTrackingNotification, object: nil) { drag in
			drag.menus = max(0, drag.menus - 1)
			drag.followPointer()
		}
	}

	/// Menus tracking now: while one does, a Window menu command may move the window.
	private var menus = 0

	/// Stops dragging the window.
	func stop() {
		monitor?.stop()
		observers.removeAll()
		if let exits { window?.contentView?.removeTrackingArea(exits) }
		exits = nil
		pointer.give(nil)
		window?.isMovable = true
	}

	/// Takes the page's answer about the pointer.
	func take(_ answer: PointerAnswer) {
		pointer.take(answer)
		followPointer()
	}

	/// Gives the page the pointer again, where it is now: a new document, or a new bridge in it, has not heard of it.
	func giveAgain() {
		pointer.giveAgain(pointerInArea())
		followPointer()
	}

	/// The monitor's look at `event`: `nil` once it started the window's drag, else the event to let through.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, event.window === window, event.type != .mouseExited, window.isKeyWindow,
			!window.styleMask.contains(.fullScreen), let point = window.pagePoint(event.locationInWindow)
		else {
			// Elsewhere, in full screen, or out of the window: an exit's point may still be on the window's edge, and
			// no move may follow it (onto the desktop), so where the pointer is now counts.
			pointer.give(pointerInArea())
			followPointer()
			return event
		}
		let inArea = area.contains(point)
		pointer.give(inArea ? point : nil)
		// Only a point in the area is given: one outside it is never free. Also on a release or a drag: no answer comes
		// for a pointer that left the area.
		let free = pointer.isFree(at: point)
		window.isMovable = menus > 0 || free || !inArea
		guard event.type == .leftMouseDown, free else { return event }
		if event.clickCount == 2 { window.performTitleBarDoubleClick() } else { window.performDrag(with: event) }
		return nil
	}

	/// The window movable or not for where the pointer is now (an answer may have come, or the area moved): not movable
	/// only while the window is key, no menu tracks, and the pointer is in the area at a point that is not free.
	private func followPointer() {
		guard let window else { return }
		guard menus == 0, let point = pointerNow() else {
			window.isMovable = true
			return
		}
		window.isMovable = pointer.isFree(at: point) || !area.contains(point)
	}

	/// The pointer's point now if it is in the area.
	private func pointerInArea() -> CGPoint? {
		guard let point = pointerNow(), area.contains(point) else { return nil }
		return point
	}
}

extension NSWindow {
	/// What a double click on a title bar does, as the person set it in System Settings, as far as public API reaches:
	/// "Fill" (no public action) zooms, as "Zoom" does.
	func performTitleBarDoubleClick() {
		switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
		case "Minimize": performMiniaturize(nil)
		case "None": break
		default: performZoom(nil)
		}
	}
}
