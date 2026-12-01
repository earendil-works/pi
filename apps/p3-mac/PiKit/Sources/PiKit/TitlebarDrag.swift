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
// to the page as it moves over the window, key or not (owner, 2026-12-01, review round 7: else a press with a slight
// move on a page's control in a background window moved the window), as AppKit has it (`nil` once it left the area or
// the window, is on one of the window's buttons or under another window, or the area went, as while the page is
// covered; given as it enters, also with no move after; where it is now once the window moved under it or a menu
// closed), and again to each new document and each new bridge in one (`giveAgain`). A visit ends where it left: a drag
// or a release under another window ends it, and the pointer back at the same point is a new visit, asked anew. A
// mouse-down in the area at a point the page answered with no control for starts the window's drag and never reaches
// the page; any other is the page's, also when it moves: the window is not movable while the pointer is in the area at
// such a point (`isMovable`, set as the pointer moves, drags or is released and as the area or the answer change: macOS
// decides before the app sees the mouse-down; only then, since a window that is not movable also ignores Window ›
// Center and the tiling commands, so it is movable again when a menu opens). A press on a window button is AppKit's,
// also while the buttons fade and the area reaches under them (`NSWindow.windowButton(at:)`). A point the page has not
// answered for yet counts as a control: a click there is never lost to a drag, at most a drag waits for the answer.
// What the page answered is a frame and the answer's way old at most: a control painted in that time can lose a press
// to a drag. In full screen, where a window does not move, every click goes to the page and the page is asked nothing.
import AppKit

@MainActor
final class TitlebarDrag {
	private weak var window: NSWindow?
	private var monitor: MouseMonitor?
	private lazy var observers = Observers(self)
	/// The pointer's moves over the window also while it is not key, and its exits (one through the top edge onto the
	/// desktop has no move of the window after it).
	private var tracking: NSTrackingArea?
	/// Whom AppKit tells of them: nobody; the monitor sees them first.
	private let trackingOwner = NSResponder()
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
	/// Where the pointer is in the page while it is over the window (the window on top there) and the window is not in
	/// full screen, else `nil`: `pagePoint(atScreen:)` of the pointer's screen location.
	var pointerNow: () -> CGPoint? = { nil }
	/// The number of the window on top at a point of the screen.
	var topmost: (CGPoint) -> Int = { NSWindow.windowNumber(at: $0, belowWindowWithWindowNumber: 0) }

	/// What the monitor looks at: the pointer's moves, also while a button is down (a drag may leave the area), the
	/// releases, the entries (with no move after them, Astra, review round 9) and the exits.
	static let events: NSEvent.EventTypeMask = [
		.leftMouseDown, .mouseMoved, .leftMouseDragged, .leftMouseUp, .rightMouseDragged, .rightMouseUp, .otherMouseDragged,
		.otherMouseUp, .mouseEntered, .mouseExited,
	]

	/// Drags `window` from the free parts of its titlebar area, the page told of the pointer through `send` (which
	/// returns the number it gave it).
	init(window: NSWindow, send: @escaping (CGPoint?) -> Int) {
		self.window = window
		pointer = PagePointer(send: send)
		pointerNow = { [weak self] in self?.pagePoint(atScreen: NSEvent.mouseLocation) }
		window.acceptsMouseMovedEvents = true
		monitor = MouseMonitor(Self.events) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
		let tracking = NSTrackingArea(
			rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: trackingOwner,
			userInfo: nil)
		window.contentView?.addTrackingArea(tracking)
		self.tracking = tracking
		observers.observe(NSWindow.didMoveNotification, object: window) { drag in
			drag.pointer.give(drag.pointerInArea())
			drag.followPointer()
		}
		observers.observe(NSMenu.didBeginTrackingNotification, object: nil) { drag in
			drag.menus += 1
			drag.followPointer()
		}
		observers.observe(NSMenu.didEndTrackingNotification, object: nil) { drag in
			drag.menus = max(0, drag.menus - 1)
			// The pointer may have come over the bar while the menu tracked, which took its moves (Astra, review round
			// 9).
			if drag.menus == 0 { drag.pointer.give(drag.pointerInArea()) }
			drag.followPointer()
		}
	}

	/// Menus tracking now: while one does, a Window menu command may move the window.
	private var menus = 0

	/// Stops dragging the window.
	func stop() {
		monitor?.stop()
		observers.removeAll()
		if let tracking { window?.contentView?.removeTrackingArea(tracking) }
		tracking = nil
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

	/// The page's point for `location` on the screen, if the window is the one on top there and not in full screen.
	func pagePoint(atScreen location: CGPoint) -> CGPoint? {
		guard let window, !window.styleMask.contains(.fullScreen), topmost(location) == window.windowNumber else { return nil }
		return window.pagePoint(window.convertPoint(fromScreen: location))
	}

	/// The monitor's look at `event`: `nil` once it started the window's drag, else the event to let through.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, event.window === window, event.type != .mouseExited, !window.styleMask.contains(.fullScreen),
			let point = window.pagePoint(event.locationInWindow)
		else {
			// Elsewhere, in full screen, or out of the window: an exit's point may still be on the window's edge, and
			// no move may follow it (onto the desktop), so where the pointer is now counts.
			pointer.give(pointerInArea())
			followPointer()
			return event
		}
		// Below the bar no question to the window server (Astra, review round 9: one a move cost 0.1 ms).
		guard isPage(point) else {
			pointer.give(nil)
			window.isMovable = true
			return event
		}
		guard topmost(window.convertPoint(toScreen: event.locationInWindow)) == window.windowNumber else {
			// Under another window: a drag or a release comes to the window of its press wherever it is (Astra, review
			// round 8). The visit at the event's point ended, also when the pointer is back there by now: its answer
			// counts no more (Astra, review round 9), and where the pointer is now is a visit of its own.
			pointer.give(nil)
			pointer.give(pointerInArea())
			followPointer()
			return event
		}
		pointer.give(point)
		let free = pointer.isFree(at: point)
		window.isMovable = menus > 0 || free
		guard event.type == .leftMouseDown, free else { return event }
		if event.clickCount == 2 { window.performTitleBarDoubleClick() } else { window.performDrag(with: event) }
		return nil
	}

	/// The window movable or not for where the pointer is now (an answer may have come, or the area moved): not movable
	/// only while no menu tracks and the pointer is at a point of the page's that is not free.
	private func followPointer() {
		guard let window else { return }
		guard menus == 0, let point = pointerNow() else {
			window.isMovable = true
			return
		}
		window.isMovable = pointer.isFree(at: point) || !isPage(point)
	}

	/// The pointer's point now if it is the page's.
	private func pointerInArea() -> CGPoint? {
		guard let point = pointerNow(), isPage(point) else { return nil }
		return point
	}

	/// Whether `point` is the page's to answer for: in the area, on none of the window's buttons (a press there is
	/// theirs, also while they fade and the area reaches under them).
	private func isPage(_ point: CGPoint) -> Bool {
		area.contains(point) && window?.windowButton(at: point) != true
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
