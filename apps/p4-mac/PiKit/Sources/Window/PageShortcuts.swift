// The app's keys and the mouse's side buttons over a window, taken before its page: the History menu's ⇧⌘H, ⌘[ and ⌘]
// (PageHistory.swift), View › Reload's ⌘R (ReloadCommands.swift), the fourth button Back and the fifth Forward.
//
// The app's look at the events (EventMonitor.swift) takes the keys before the web view, which gives the page a key
// equivalent first, and a page may keep one (after Home, p4's page kept the first ⌘[: measured), so the menus' keys are
// the app's whatever the page does with keys. Only these exact chords, by the characters Command types (as the menus
// match them): ⇧⌘R and ⌥⌘R pass on to the page, as every other key does. A held ⌘R reloads once: its repeats are taken
// and do nothing (`handle`); the History menu's keys repeat. The mouse's side buttons, as a browser's on other systems:
// the fourth (AppKit's number 3) Back, the fifth (4) Forward, on its press, press and release taken, so the page no
// longer gets them as its own mouse events, which p4's page has no use for; also over the full-screen bar, a window of
// its own whose clicks on the page's part go on to the page (FullScreenClickForwarder.swift), but for these.

import AppKit

/// The app's keys and the mouse's side buttons over a window, telling what the person asks of its page.
@MainActor
final class PageShortcuts {
	/// What a key or a side button asks of the page: a move through its history, or Reload.
	enum Action: Equatable {
		case home, back, forward, reload
	}

	private weak var window: NSWindow?
	private let perform: @MainActor (Action) -> Void
	private var monitor: EventMonitor?

	/// Takes the menus' keys and the mouse's side buttons over `window` until `stop`, telling `perform` each action.
	init(window: NSWindow, perform: @escaping @MainActor (Action) -> Void) {
		self.window = window
		self.perform = perform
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
	/// window or its full-screen bar, its action performed on a key or a press; else the event to let through.
	///
	/// A held ⌘R's repeats are taken and do nothing: one arriving after the reload's commit, before `ready`, would find
	/// the page covered and sign in, leaving the sign-in's document behind the page, where Back stops.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, let action = Self.action(of: event) else { return event }
		// In full screen the window's buttons, and its bar, are in a window of their own.
		let bar = window.standardWindowButton(.closeButton)?.window
		guard event.windowNumber == window.windowNumber || event.windowNumber == bar?.windowNumber else {
			return event
		}
		switch event.type {
		case .otherMouseUp: break
		case .keyDown where action == .reload && event.isARepeat: break
		default: perform(action)
		}
		return nil
	}

	/// The action `event` asks for, if any: ⇧⌘H, ⌘[ and ⌘] as the History menu has them, ⌘R as the View menu has it, a
	/// side button's press or release.
	///
	/// By the characters Command types, as AppKit's menus match them: a layout may change its letters with Command
	/// (Dvorak – QWERTY ⌘), and its letters without modifiers are not the ones the menus show.
	private static func action(of event: NSEvent) -> Action? {
		switch event.type {
		case .keyDown:
			let modifiers = event.modifierFlags.intersection([.command, .shift, .option, .control])
			switch (modifiers, event.characters?.lowercased()) {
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

	/// The action of the mouse's button numbered `button`, if it is a side button: the fourth (AppKit's 3) Back, the
	/// fifth Forward.
	static func sideButton(_ button: Int) -> Action? {
		switch button {
		case 3: .back
		case 4: .forward
		default: nil
		}
	}
}
