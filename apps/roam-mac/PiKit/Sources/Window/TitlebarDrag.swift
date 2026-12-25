// Window dragging from the parts of the titlebar area the page marks for dragging (`--app-region: drag`) and answers
// free; a double click there does what a double click on a title bar does. Everywhere else the clicks go to the page.
//
// WebKit has no CSS `app-region`. In the title bar's row of a full-size content view macOS gives a click to the web
// view, but drags the window itself when the pointer moves, wherever it started, the page's controls included (measured
// on macOS 27.2). A view over the page cannot change that: AppKit hands the row's mouse-downs to the web view without
// asking the views above it (measured: an AppKit view there never got a hit test), and a SwiftUI drag gesture never
// gets the click. So the window's mouse events are looked at first (EventMonitor).
//
// Which point is free is the page's to say (owner, 2026-12-01; PagePointer.swift): the pointer's point in the area goes
// to the page as it moves over the window, key or not (owner, 2026-12-01, review round 7: else a press with a slight
// move on a page's control in a background window moved the window), as AppKit has it (`nil` once it left the area or
// the window, is on one of the window's buttons or under another window, a menu tracks, a sheet is on the window (a
// page dialog's holds the page's script, which answers nothing meanwhile: Opus, review round 23), or the area went, as
// while the page is covered; given as it enters, also with no move after; where it is now once the window moved or
// resized under it or a menu closed), and again after each `hello` the app sends and at each `bye` (`giveAgain`). A
// visit ends where it left: a drag or a release under another window ends it, so does another window's event away from
// it (a drag it captured), and the pointer back at the same point is a new visit, asked anew. A mouse-down in the area
// at a point the page answered with no control for starts the window's drag and never reaches the page; any other is
// the page's, also when it moves: the window is not movable while the pointer is in the area at such a point
// (`isMovable`, set as the pointer moves, drags or is released and as the area or the answer change: macOS decides
// before the app sees the mouse-down; only then, since a window that is not movable also ignores Window › Center and
// the tiling commands, so it is movable again while a menu tracks and while a key, which may be such a command's
// shortcut, is dispatched). A press on a window button is AppKit's, also while the buttons fade and the area reaches
// under them (`NSWindow.windowButton(at:)`), and so is one in the window's resize region at its top edge and corners,
// which the area reaches into (`NSWindow.resizeRegion(at:)`: a press there dragged the window instead of resizing
// it). A point the page has not answered for yet counts as a control: a click there is never lost to a drag, at most a
// drag waits for the answer. What the page answered is a frame and the answer's way old at most: a control painted in
// that time can lose a press to a drag. In full screen, where a window does not move, every click goes to the page and
// the page is asked nothing.

import AppKit

@MainActor
final class TitlebarDrag {
	private weak var window: NSWindow?
	private var monitor: EventMonitor?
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
			followPointer()
		}
	}
	/// Where the pointer is, as a point of the page, while the window is not in full screen, else `nil`; whether the
	/// window is on top there is for `topmost` to say.
	var pointerNow: () -> CGPoint? = { nil }
	/// The number of the window on top at a point of the screen.
	var topmost: (CGPoint) -> Int = { NSWindow.windowNumber(at: $0, belowWindowWithWindowNumber: 0) }

	/// What the monitor looks at: the pointer's moves, also while a button is down (a drag may leave the area), the
	/// releases, the entries (with no move after them, Astra, review round 9) and the exits; and the keys, whose
	/// shortcuts may be Window menu commands.
	static let events: NSEvent.EventTypeMask = [
		.leftMouseDown, .mouseMoved, .leftMouseDragged, .leftMouseUp, .rightMouseDragged, .rightMouseUp,
		.otherMouseDragged,
		.otherMouseUp, .mouseEntered, .mouseExited, .keyDown,
	]

	/// Drags `window` from the free parts of its titlebar area, the page told of the pointer through `pointer`.
	init(window: NSWindow, pointer: PagePointer) {
		self.window = window
		self.pointer = pointer
		pointerNow = { [weak window] in
			guard let window, !window.styleMask.contains(.fullScreen) else { return nil }
			return window.pagePoint(ofScreen: NSEvent.mouseLocation)
		}
		window.acceptsMouseMovedEvents = true
		// A sheet already on the window posted its begin before (Astra, review round 24).
		hasSheet = window.attachedSheet != nil
		monitor = EventMonitor(Self.events) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
		let tracking = NSTrackingArea(
			rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect],
			owner: trackingOwner,
			userInfo: nil)
		window.contentView?.addTrackingArea(tracking)
		self.tracking = tracking
		// A window moved, or resized at its top edge (its origin is its bottom-left corner: Astra, review round 14),
		// moves the page under a pointer at rest.
		for notification in [WindowNotification.didMove, .didResize] {
			observers.observe(notification, of: window) { $0.followPointer() }
		}
		observers.observe(.menuDidBeginTracking) { drag in
			// A menu takes the pointer's moves: the visit ends, and the pointer where the last menu left it is a new
			// one (Astra, review rounds 9 to 11).
			drag.menus += 1
			drag.followPointer()
		}
		observers.observe(.menuDidEndTracking) { drag in
			drag.menus = max(0, drag.menus - 1)
			drag.followPointer()
		}
		// The sheet is not attached yet as it begins (measured); as one ends, the one left under it is (Astra, review
		// round 25: a count missed one already there under a critical one).
		observers.observe(.willBeginSheet, of: window) { drag in
			drag.hasSheet = true
			drag.followPointer()
		}
		observers.observe(.didEndSheet, of: window) { drag in
			drag.hasSheet = drag.window?.attachedSheet != nil
			drag.followPointer()
		}
	}

	/// Menus tracking now: while one does, no point is the page's (the menu takes the pointer's moves), and the window
	/// is movable (a Window menu command may move it).
	private var menus = 0
	/// Whether a sheet is on the window: while one is, no point is the page's and the window is movable, as under a
	/// browser's dialog (a page dialog's sheet holds the page's script, which answers nothing until it ends).
	private var hasSheet = false

	/// Stops dragging the window.
	func stop() {
		monitor?.stop()
		observers.removeAll()
		if let tracking { window?.contentView?.removeTrackingArea(tracking) }
		tracking = nil
		pointer.give(nil)
		window?.isMovable = true
	}

	/// Takes the page's answer about the pointer, and gives the page the pointer where it is now: a point no longer the
	/// page's (covered by another window meanwhile) ends the visit, so a return to it is asked anew (Astra, review
	/// round 11).
	func take(_ answer: PointerAnswer) {
		pointer.take(answer)
		followPointer()
		scheduleRefreshIfFree()
	}

	/// Asks the page again while its last answer left the given point free, well inside that answer's
	/// freshness (PagePointer): a resting pointer's answer would otherwise go stale, and a press on a
	/// control painted since would be lost to a drag. The number taken when scheduled guards it: any
	/// point given since (a move, an exit) took a newer number and leaves this one's wake.
	private func scheduleRefreshIfFree() {
		guard let point = pointer.given, pointer.isFree(at: point), let ask = pointer.lastAsk else { return }
		Task { @MainActor [weak self] in
			try? await Task.sleep(for: .milliseconds(300))
			guard let self, pointer.lastAsk == ask, pointer.isFree(at: point) else { return }
			pointer.giveAgain(point)
		}
	}

	/// Gives the page the pointer again, where it is now: after a `hello` the page answers anew (ERNDL-1474, §6).
	func giveAgain() {
		let point = pointerOnPage()
		pointer.giveAgain(point)
		followMovable(point)
	}

	/// The monitor's look at `event`: `nil` once it started the window's drag, else the event to let through.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard event.type != .keyDown else {
			// A Window menu command by its shortcut (Fill, Center, Move & Resize) opens no menu, and AppKit disables it
			// on a window that is not movable (Opus, review round 15): movable while the key is dispatched (a drag is
			// decided at a mouse-down, which no key event holds), the pointer followed again right after.
			// Only a window that is not movable needs it (Opus, review round 16: else each key made a task).
			guard let window, !window.isMovable else { return event }
			window.isMovable = true
			Task { @MainActor [weak self] in self?.followPointer() }
			return event
		}
		guard let window, menus == 0, !hasSheet, event.window === window, !window.styleMask.contains(.fullScreen)
		else {
			followElsewhere(event)
			return event
		}
		guard event.type != .mouseExited, let point = window.pagePoint(event.locationInWindow) else {
			// Out of the window, also of one of its views (a window button, the web view): the visit ends, also when
			// the pointer is back by the time the app sees it (Astra, review round 10: else the old answer counted for
			// the return; another view's exit only costs a new answer). An exit's point may still be on the window's
			// edge, and no move may follow it (onto the desktop), so where the pointer is now counts.
			pointer.give(nil)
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
			followPointer()
			return event
		}
		pointer.give(point)
		let free = pointer.isFree(at: point)
		window.isMovable = free
		guard event.type == .leftMouseDown, free else { return event }
		if event.clickCount == 2 { window.performTitleBarDoubleClick() } else { window.performDrag(with: event) }
		return nil
	}

	/// Follows the pointer for an event elsewhere (another window's), in full screen, or while a menu tracks or a sheet
	/// is on the window.
	///
	/// Another window's event away from the pointer's point now (a drag it captured, dispatched after the pointer came
	/// back) tells the pointer was elsewhere meanwhile: the visit at that point ended (Astra, review round 12).
	private func followElsewhere(_ event: NSEvent) {
		let point = pointerOnPage()
		if let point, let window, let source = event.window, source !== window,
			window.pagePoint(ofScreen: source.convertPoint(toScreen: event.locationInWindow)) != point
		{
			pointer.give(nil)
		}
		pointer.give(point)
		followMovable(point)
	}

	/// Gives the page the pointer where it is now, if it is the page's, and sets the window movable for it.
	private func followPointer() {
		let point = pointerOnPage()
		pointer.give(point)
		followMovable(point)
	}

	/// The window movable or not for the pointer at `point` of the page's (`nil`: elsewhere, also while a menu tracks):
	/// not movable only at a point that is not free.
	private func followMovable(_ point: CGPoint?) {
		window?.isMovable = point.map(pointer.isFree(at:)) ?? true
	}

	/// The pointer's point now if it is the page's: none while a menu tracks (it takes the pointer's moves: Opus and
	/// Astra, review round 11) or a sheet is on the window, without reading it (Astra, review round 13); else read
	/// once, decided by the area first, the window server asked only for a point in it (Astra, review round 10).
	private func pointerOnPage() -> CGPoint? {
		guard menus == 0, !hasSheet, let window, let now = pointerNow(), isPage(now),
			let screen = window.screenPoint(ofPage: now), topmost(screen) == window.windowNumber
		else { return nil }
		return now
	}

	/// Whether `point` is the page's to answer for: in the area, on none of the window's buttons (a press there is
	/// theirs, also while they fade and the area reaches under them) and out of the window's resize region (a press
	/// there resizes the window).
	private func isPage(_ point: CGPoint) -> Bool {
		guard area.contains(point), let window else { return false }
		return !window.windowButton(at: point) && !window.resizeRegion(at: point)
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
