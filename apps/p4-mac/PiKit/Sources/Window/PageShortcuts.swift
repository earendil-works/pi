// The app's keys and the mouse's side buttons over a window, taken before its page: the History menu's ⇧⌘H, ⌘[ and ⌘]
// (PageHistory.swift), View › Reload's ⌘R (ReloadCommands.swift), the fourth button Back and the fifth Forward.
//
// The app's look at the events (EventMonitor.swift) takes the keys before the web view, which gives the page a key
// equivalent first, and a page may keep one (after Home, p4's page kept the first ⌘[: measured), so the menus' keys are
// the app's whatever the page does with keys. Only these exact chords: ⇧⌘R and ⌥⌘R pass on to the page, as every other
// key does. The mouse's side buttons, as a browser's on other systems: the fourth (AppKit's number 3) Back, the fifth
// (4) Forward, on its press, press and release taken, so the page no longer gets them as its own mouse events, which
// p4's page has no use for; also over the full-screen bar, a window of its own whose clicks on the page's part go on to
// the page (FullScreenClickForwarder.swift), but for these.

import AppKit

/// The app's keys and the mouse's side buttons over a window, telling what the person asks of its page.
@MainActor
final class PageShortcuts {
	/// What a key or a side button asks of the page: a move through its history, or Reload.
	enum Move: Equatable {
		case home, back, forward, reload
	}

	private weak var window: NSWindow?
	private let move: @MainActor (Move) -> Void
	private var monitor: EventMonitor?

	/// Takes the menus' keys and the mouse's side buttons over `window` until `stop`, telling `move` each move.
	init(window: NSWindow, move: @escaping @MainActor (Move) -> Void) {
		self.window = window
		self.move = move
		monitor = EventMonitor([.keyDown, .otherMouseDown, .otherMouseUp]) { [weak self] event in
			self.map { $0.handle(event) } ?? event
		}
	}

	/// Stops taking them.
	func stop() {
		monitor?.stop()
		monitor = nil
	}

	/// The monitor's look at `event`: `nil` for one of the menus' keys or a side button's press or release over the
	/// window or its full-screen bar, its move made on a key or a press; else the event to let through.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, let move = Self.move(of: event) else { return event }
		// In full screen the window's buttons, and its bar, are in a window of their own.
		let bar = window.standardWindowButton(.closeButton)?.window
		guard event.windowNumber == window.windowNumber || event.windowNumber == bar?.windowNumber else {
			return event
		}
		if event.type != .otherMouseUp { self.move(move) }
		return nil
	}

	/// The move `event` asks for, if any: ⇧⌘H, ⌘[ and ⌘] as the History menu has them, ⌘R as the View menu has it, a
	/// side button's press or release.
	private static func move(of event: NSEvent) -> Move? {
		switch event.type {
		case .keyDown:
			let modifiers = event.modifierFlags.intersection([.command, .shift, .option, .control])
			switch (modifiers, event.charactersIgnoringModifiers?.lowercased()) {
			case ([.command, .shift], "h"): return .home
			case ([.command], "["): return .back
			case ([.command], "]"): return .forward
			case ([.command], "r"): return .reload
			default: return nil
			}
		case .otherMouseDown, .otherMouseUp:
			return sideButton(event.buttonNumber)
		default:
			return nil
		}
	}

	/// The move of the mouse's button numbered `button`, if it is a side button: the fourth (AppKit's 3) Back, the fifth
	/// Forward.
	static func sideButton(_ button: Int) -> Move? {
		switch button {
		case 3: .back
		case 4: .forward
		default: nil
		}
	}
}
