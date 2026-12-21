// The mouse's side buttons over a window, as a browser's on other systems: the fourth (AppKit's number 3) Back, the fifth
// (4) Forward through the window's page history (PageHistory.swift), on the press; press and release are taken, so the
// page no longer gets them as its own mouse events, which Pi Roam's page has no use for. Also over the full-screen bar,
// a window of its own whose clicks on the page's part go on to the page (FullScreenClickForwarder.swift), but for
// these.
//
// SwiftUI has no API for these buttons and no menu item can take them, so the app's look at the events
// (EventMonitor.swift) does. The menus' keys need nothing of the kind: WebKit gives a key equivalent the main menu has
// to the menu, never to the page (measured: with the web view first responder, a page calling `preventDefault` on
// every Command key never saw ⌘[, and the menu's item ran), so the History, View and Downloads menus take their keys
// through SwiftUI's `keyboardShortcut`, acting on the window in front through its focused values.

import AppKit

/// The mouse's side buttons over a window, going Back and Forward.
@MainActor
final class SideButtons {
	private weak var window: NSWindow?
	private let go: @MainActor (PageHistory.Direction) -> Void
	private var monitor: EventMonitor?

	/// Takes the mouse's side buttons over `window` until `stop`, telling `go` where each press goes.
	init(window: NSWindow, go: @escaping @MainActor (PageHistory.Direction) -> Void) {
		self.window = window
		self.go = go
		monitor = EventMonitor([.otherMouseDown, .otherMouseUp]) { [weak self] event in
			self.map { $0.handle(event) } ?? event
		}
	}

	/// Stops taking them.
	func stop() {
		monitor?.stop()
		monitor = nil
	}

	/// The monitor's look at `event`: `nil` for a side button's press or release over the window or its full-screen
	/// bar, going that way on a press; else the event to let through.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, let direction = Self.direction(of: event.buttonNumber) else { return event }
		// In full screen the window's buttons, and its bar, are in a window of their own.
		let bar = window.standardWindowButton(.closeButton)?.window
		guard event.windowNumber == window.windowNumber || event.windowNumber == bar?.windowNumber else {
			return event
		}
		if event.type == .otherMouseDown { go(direction) }
		return nil
	}

	/// Where the mouse's button numbered `button` goes, if it is a side button: the fourth (AppKit's 3) Back, the
	/// fifth Forward.
	static func direction(of button: Int) -> PageHistory.Direction? {
		switch button {
		case 3: .back
		case 4: .forward
		default: nil
		}
	}
}
