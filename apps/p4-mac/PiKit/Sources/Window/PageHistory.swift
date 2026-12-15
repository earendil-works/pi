// The person's ways through the window's page history: Back and Forward in the window's bar, the History menu (Home,
// Back, Forward), its keys and the mouse's side buttons.
//
// Back is the person's Back inside the window's Pi, as a browser's Back button gives it, over WebKit's back-forward
// list, which the page's history owner already follows as the person's own (an open sheet closes first). Back goes to
// the item right behind the current one, Forward to the one right ahead, as WebKit's own Back and its swipe do, but
// only to a page of the Pi on its origin now (`PageHistory.isPage`; `PiWindowModel.step`, `go`). The list holds more
// than the person's steps: every sign-in leaves the app's `/_p4/signed-in` in it (a fresh window's list is
// `[/_p4/signed-in, /w/abc]`), which never says `ready`. Back stops there: what lies behind is the history of a sign-in
// before, a Pi that started again on another port, or a document that was signed out, which WebKit's back-forward
// cache would bring back as it was, still signed out. All of it works only while the page is shown; a window switched
// to another Pi starts that Pi's page, and its history, anew.
//
// - The bar (`BackForwardControl`): as Finder's and Safari's, the first control in the title bar, after the window
//   buttons and before the Pi switcher (TitleBarLayout.swift), one glass capsule of two buttons with the system's
//   chevrons, always shown and disabled where there is nowhere to go, so the bar keeps its layout. The page learns the group's
//   rectangle as the region `back-forward` (TitleBarControl.swift).
// - The History menu (`HistoryCommands`), as Safari's: Home (⇧⌘H) takes the page to the Pi's home, as a window
//   switched to the Pi shows it (`PiWindowModel.goHome`); Back (⌘[) and Forward (⌘]) as the bar's buttons, disabled as
//   they are. All three act on the window in front, which tells the menu bar its page (`windowPage`, PiWindow.swift).
// - The keys and the mouse's side buttons over the window (`HistoryShortcuts`): the app's look at the events
//   (EventMonitor.swift) takes ⇧⌘H, ⌘[ and ⌘] before the web view, which gives the page a key equivalent first, and
//   a page may keep one (after Home, p4's page kept the first ⌘[: measured), so the History menu's keys are the app's
//   whatever the page does with keys; and the mouse's side buttons, as a browser's on other systems: the fourth
//   (AppKit's number 3) Back, the fifth (4) Forward, on its press, press and release taken, so the page no longer gets
//   them as its own mouse events, which p4's page has no use for; also over the full-screen bar, a window of its own
//   whose clicks on the page's part go on to the page (FullScreenClickForwarder.swift), but for these.

import AppKit
import SwiftUI

// MARK: - Where they go

/// Where Back and Forward go in a window's page history.
enum PageHistory {
	/// A way through the history.
	enum Direction {
		case back, forward
	}

	/// Whether `url` is a page of the Pi at `origin`, where Back or Forward may go: on that origin, not one of the
	/// app's own steps under `/_p4/`.
	static func isPage(_ url: URL, of origin: URL) -> Bool {
		PageNavigation.sameOrigin(url, origin) && PiWindowModel.route(of: url) != nil
	}
}

// MARK: - The bar

/// Back and Forward for the window's page (none yet: both disabled).
struct BackForwardControl: View {
	let windowPage: WindowPage

	var body: some View {
		HStack(spacing: 0) {
			button(.back)
			button(.forward)
		}
		.padding(.horizontal, 4)
		// Drawn as the switcher is, as a toolbar's group would be: a glass capsule as tall as a toolbar item's.
		.frame(height: 34)
		.glassEffect(.regular.interactive(), in: .capsule)
	}

	/// The button going `direction`: the system's chevron, its title for accessibility and help.
	private func button(_ direction: PageHistory.Direction) -> some View {
		let title =
			switch direction {
			case .back: LocalizedStringResource("Back", bundle: #bundle)
			case .forward: LocalizedStringResource("Forward", bundle: #bundle)
			}
		return Button {
			windowPage.model?.go(direction)
		} label: {
			Label(title, systemImage: direction == .back ? "chevron.backward" : "chevron.forward")
				.labelStyle(.iconOnly)
				.font(.body.weight(.medium))
				.frame(width: 30, height: 30)
				.contentShape(.rect)
		}
		.buttonStyle(.plain)
		.help(Text(title))
		.disabled(windowPage.model?.step(direction) == nil)
	}
}

// MARK: - The History menu

/// The History menu.
public struct HistoryCommands: Commands {
	/// The page of the window in front, if a window of the app is.
	@FocusedValue(\.windowPage) private var windowPage
	/// Where the page of the window in front can go now, if a window of the app is.
	@FocusedValue(\.historyMoves) private var moves

	/// The History menu, for the window in front.
	public init() {}

	/// Home, Back and Forward, after the View menu.
	public var body: some Commands {
		CommandMenu(LocalizedStringResource("History", bundle: #bundle)) {
			// The actions find the page as they run: a menu item kept past a switch holds no page before.
			Button(LocalizedStringResource("Home", bundle: #bundle)) { windowPage?.model?.goHome() }
				.keyboardShortcut("h", modifiers: [.command, .shift])
				.disabled(moves?.home != true)
			Button(LocalizedStringResource("Back", bundle: #bundle)) { windowPage?.model?.go(.back) }
				.keyboardShortcut("[")
				.disabled(moves?.back != true)
			Button(LocalizedStringResource("Forward", bundle: #bundle)) { windowPage?.model?.go(.forward) }
				.keyboardShortcut("]")
				.disabled(moves?.forward != true)
		}
	}
}

/// Where a window's page can go now: Home, Back, Forward.
struct HistoryMoves: Equatable {
	var home = false
	var back = false
	var forward = false
}

extension FocusedValues {
	/// Where the page of the window in front can go now, for the History menu.
	@Entry var historyMoves: HistoryMoves?
}

extension View {
	/// Tells the menu bar where the page of `windowPage` can go now, while this window is in front.
	///
	/// A value, not what the menu's items would observe of the page: SwiftUI brings a focused value to the menu bar at
	/// once, but what a menu item observes only as its menu opens (measured), and a key equivalent acts on the state the
	/// item had then (⌘[ after Home did nothing until the menu was opened).
	func historyMoves(of windowPage: WindowPage) -> some View {
		modifier(HistoryMovesModifier(windowPage: windowPage))
	}
}

/// Reads the page's moves for the menu bar: only this modifier follows them, not the window's whole view.
private struct HistoryMovesModifier: ViewModifier {
	let windowPage: WindowPage

	func body(content: Content) -> some View {
		let model = windowPage.model
		content.focusedSceneValue(
			\.historyMoves,
			HistoryMoves(
				home: model?.canGoHome == true, back: model?.step(.back) != nil,
				forward: model?.step(.forward) != nil))
	}
}

// MARK: - The keys and the mouse's side buttons

/// The History menu's keys and the mouse's side buttons over a window, moving its page.
@MainActor
final class HistoryShortcuts {
	/// A move through the page's history.
	enum Move: Equatable {
		case home, back, forward
	}

	private weak var window: NSWindow?
	private let move: @MainActor (Move) -> Void
	private var monitor: EventMonitor?

	/// Takes the History menu's keys and the mouse's side buttons over `window` until `stop`, telling `move` each move.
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

	/// The monitor's look at `event`: `nil` for one of the History menu's keys or a side button's press or release over
	/// the window or its full-screen bar, its move made on a key or a press; else the event to let through.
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

	/// The move `event` asks for, if any: ⇧⌘H, ⌘[ and ⌘] as the History menu has them, a side button's press or
	/// release.
	private static func move(of event: NSEvent) -> Move? {
		switch event.type {
		case .keyDown:
			let modifiers = event.modifierFlags.intersection([.command, .shift, .option, .control])
			switch (modifiers, event.charactersIgnoringModifiers?.lowercased()) {
			case ([.command, .shift], "h"): return .home
			case ([.command], "["): return .back
			case ([.command], "]"): return .forward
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
