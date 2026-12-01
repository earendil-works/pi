// Window dragging from the parts of the titlebar area the page leaves empty; a double click there does what a double
// click on a title bar does. Everywhere else the clicks go to the page.
//
// WebKit has no CSS `app-region`. In the title bar's row of a full-size content view macOS gives a click to the web
// view, but drags the window itself when the pointer moves, wherever it started, the page's controls included (measured
// on macOS 27.2). A view over the page cannot change that: AppKit hands the row's mouse-downs to the web view without
// asking the views above it (measured: an AppKit view there never got a hit test), and a SwiftUI drag gesture never
// gets the click. So the window's mouse events are looked at first (MouseMonitor).
//
// Which point is free is the page's to say (owner, 2026-12-01): the pointer's point in the area goes to the page as it
// moves (`onPointer`, whole points; `nil` once it left the area, the window or its key status), and the page answers
// with the control under it (`answer`), again whenever that changes under a resting pointer. A mouse-down in the area
// at a point the latest answer is for and has no control there starts the window's drag and never reaches the page;
// any other is the page's, also when it moves: the window is not movable while the pointer is in the area at such a
// point (`isMovable`, set as the pointer moves and as the area or the answer change: macOS decides before the app sees
// the mouse-down; only then, since a window that is not movable also ignores Window › Center and the tiling commands,
// so it is movable again when the window stops being key or a menu opens). A point the page has not answered for yet
// counts as a control: a click there is never lost to a drag, at most a drag waits for the answer. In full screen,
// where a window does not move, every click goes to the page and the page is asked nothing.
import AppKit

/// The page's answer about the pointer (the bridge's `pointer`): at the point `at`, the control whose box is
/// `control`, or none.
struct PointerAnswer: Equatable {
	var at: CGPoint
	var control: CGRect?
}

@MainActor
final class TitlebarDrag {
	private weak var window: NSWindow?
	private var monitor: MouseMonitor?
	private lazy var observers = Observers(self)
	/// The titlebar area, in the page's viewport.
	var area: CGRect = .zero {
		didSet { followPointer() }
	}
	/// The page's latest answer about the pointer, for the current document.
	var answer: PointerAnswer? {
		didSet { followPointer() }
	}
	/// Gets the pointer's point in the titlebar area as it changes, `nil` once it left: for the page to answer.
	var onPointer: ((CGPoint?) -> Void)?
	/// The point given to `onPointer` last; `nil` while the pointer is not in the area.
	private var given: CGPoint?

	/// Drags `window` from the free parts of its titlebar area.
	init(window: NSWindow) {
		self.window = window
		window.acceptsMouseMovedEvents = true
		monitor = MouseMonitor([.leftMouseDown, .mouseMoved]) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
		for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification] {
			observers.observe(name, object: window) { drag in
				drag.givePointer()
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
		give(nil)
		window?.isMovable = true
	}

	/// Gives the pointer to `onPointer` again, if it is in the area: a new document answers for it.
	func askAgain() {
		if let given { onPointer?(given) }
	}

	private func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, event.window === window, window.isKeyWindow, !window.styleMask.contains(.fullScreen),
			let point = window.pagePoint(event.locationInWindow).map(Self.whole)
		else {
			// Elsewhere, or in full screen: the page needs to look nowhere.
			give(nil)
			return event
		}
		give(area.contains(point) ? point : nil)
		let free = Self.drags(at: point, area: area, answer: answer)
		window.isMovable = menus > 0 || free || !area.contains(point)
		guard event.type == .leftMouseDown, free else { return event }
		if event.clickCount == 2 { window.performTitleBarDoubleClick() } else { window.performDrag(with: event) }
		return nil
	}

	/// The window movable or not for where the pointer is now (an answer may have come, or the area moved): not movable
	/// only while the window is key, no menu tracks, and the pointer is in the area at a point that is not free.
	private func followPointer() {
		guard let window else { return }
		guard window.isKeyWindow, menus == 0, let point = window.pagePoint(window.mouseLocationOutsideOfEventStream).map(Self.whole)
		else {
			window.isMovable = true
			return
		}
		window.isMovable = Self.drags(at: point, area: area, answer: answer) || !area.contains(point)
	}

	/// Gives the page where the pointer is now, as the window became key or stopped being it: in the area of a key window
	/// not in full screen, or nowhere.
	private func givePointer() {
		guard let window, window.isKeyWindow, !window.styleMask.contains(.fullScreen),
			let point = window.pagePoint(window.mouseLocationOutsideOfEventStream).map(Self.whole), area.contains(point)
		else { return give(nil) }
		give(point)
	}

	/// Gives `point` (in the area, or `nil`) to `onPointer` when it changed: where the pointer is, as the page hears.
	func give(_ point: CGPoint?) {
		guard point != given else { return }
		given = point
		onPointer?(point)
	}

	/// `point` in whole points: what the page is asked about and answers for, exactly.
	nonisolated static func whole(_ point: CGPoint) -> CGPoint {
		CGPoint(x: point.x.rounded(.down), y: point.y.rounded(.down))
	}

	/// Whether a mouse-down at `point` drags the window: in `area`, at the point `answer` is for, with no control there.
	nonisolated static func drags(at point: CGPoint, area: CGRect, answer: PointerAnswer?) -> Bool {
		guard area.contains(point), let answer else { return false }
		return answer.at == point && answer.control == nil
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
