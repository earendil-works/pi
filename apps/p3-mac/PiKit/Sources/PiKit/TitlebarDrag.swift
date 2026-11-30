// Window dragging from the parts of the titlebar area the page leaves empty; a double click there does what a double
// click on a title bar does. Everywhere else the clicks go to the page.
//
// WebKit has no CSS `app-region`. In the title bar's row of a full-size content view macOS gives a click to the web
// view, but drags the window itself when the pointer moves, wherever it started, the page's controls included (measured
// on macOS 27.2). A view over the page cannot change that: AppKit hands the row's mouse-downs to the web view without
// asking the views above it (measured: an AppKit view there never got a hit test), and a SwiftUI drag gesture never
// gets the click. So the window's mouse-downs are looked at first (MouseMonitor): one in the titlebar area, outside the
// page's controls, starts the window's drag and never reaches the page; one on a control is the page's, also when it
// moves: the window is not movable while the pointer is over a control in the area (`isMovable`, set as the pointer
// moves and as the area or the controls change: macOS decides before the app sees the mouse-down; only then, since a
// window that is not movable also ignores Window › Center and the tiling commands, so it is movable again when the
// window stops being key or a menu opens). In full screen, where a window does not move, every click goes to the page.
import AppKit

@MainActor
final class TitlebarDrag {
	private weak var window: NSWindow?
	private var monitor: MouseMonitor?
	private var observers: [NSObjectProtocol] = []
	/// The titlebar area, in the page's viewport.
	var area: CGRect = .zero {
		didSet { followPointer() }
	}
	/// The page's controls in it (the bridge's `controls`).
	var controls: [CGRect] = [] {
		didSet { followPointer() }
	}

	/// Drags `window` from the free parts of its titlebar area.
	init(window: NSWindow) {
		self.window = window
		window.acceptsMouseMovedEvents = true
		monitor = MouseMonitor([.leftMouseDown, .mouseMoved]) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
		observe(NSWindow.didBecomeKeyNotification, object: window) { $0.followPointer() }
		observe(NSWindow.didResignKeyNotification, object: window) { $0.followPointer() }
		observe(NSMenu.didBeginTrackingNotification, object: nil) { drag in
			drag.menus += 1
			drag.followPointer()
		}
		observe(NSMenu.didEndTrackingNotification, object: nil) { drag in
			drag.menus = max(0, drag.menus - 1)
			drag.followPointer()
		}
	}

	/// Menus tracking now: while one does, a Window menu command may move the window.
	private var menus = 0

	private func observe(_ name: Notification.Name, object: AnyObject?, _ action: @escaping @MainActor (TitlebarDrag) -> Void) {
		observers.append(NotificationCenter.default.addObserver(forName: name, object: object, queue: .main) { [weak self] _ in
			MainActor.assumeIsolated { if let self { action(self) } }
		})
	}

	/// Stops dragging the window.
	func stop() {
		monitor?.stop()
		observers.forEach(NotificationCenter.default.removeObserver)
		observers = []
		window?.isMovable = true
	}

	private func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, event.window === window, !window.styleMask.contains(.fullScreen),
			let point = window.pagePoint(event.locationInWindow)
		else { return event }
		let free = Self.drags(at: point, area: area, controls: controls)
		window.isMovable = menus > 0 || free || !area.contains(point)
		guard event.type == .leftMouseDown, free else { return event }
		if event.clickCount == 2 { window.performTitleBarDoubleClick() } else { window.performDrag(with: event) }
		return nil
	}

	/// The window movable or not for where the pointer is now (a control may have come under it, or gone): not
	/// movable only while the window is key, no menu tracks, and the pointer is on a control in the area.
	private func followPointer() {
		guard let window else { return }
		guard window.isKeyWindow, menus == 0, let point = window.pagePoint(window.mouseLocationOutsideOfEventStream) else {
			window.isMovable = true
			return
		}
		window.isMovable = Self.drags(at: point, area: area, controls: controls) || !area.contains(point)
	}

	/// Whether a mouse-down at `point` drags the window: in `area`, outside every one of `controls` (with a 2 pt
	/// margin, so the edge of a control stays the page's).
	nonisolated static func drags(at point: CGPoint, area: CGRect, controls: [CGRect]) -> Bool {
		area.contains(point) && !controls.contains { $0.insetBy(dx: -2, dy: -2).contains(point) }
	}
}

extension NSWindow {
	/// What a double click on a title bar does, as the person set it in System Settings (public API only).
	func performTitleBarDoubleClick() {
		switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
		case "Minimize": performMiniaturize(nil)
		case "None": break
		default: performZoom(nil)
		}
	}
}
