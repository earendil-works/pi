// The person's ways through the window's page history: Back and Forward and Home in the window's bar, the History menu
// (Home, Back, Forward), its keys and the mouse's side buttons.
//
// Back is the person's Back inside the window's Pi, as a browser's Back button gives it, over WebKit's back-forward
// list, which the page's history owner already follows as the person's own (an open sheet closes first). Back goes to
// the item right behind the current one, Forward to the one right ahead, as WebKit's own Back and its swipe do, but
// only to a page of the Pi on its origin now (`PageRoute.isPage`; `PiWindowModel.step`, `go`). The list holds more
// than the person's steps: every sign-in leaves the app's `/_p4/signed-in` in it (a fresh window's list is
// `[/_p4/signed-in, /w/abc]`), which never says `ready`. Back stops there: what lies behind is the history of a sign-in
// before, a Pi that started again on another port, or a document that was signed out, which WebKit's back-forward
// cache would bring back as it was, still signed out. All of it works only while the page is shown; a window switched
// to another Pi starts that Pi's page, and its history, anew.
//
// - The bar (`BackForwardControl`): as Finder's and Safari's, the first item at the bar's leading edge, after the
//   window buttons and before Home and the Pi switcher (PiWindow.swift), one group of two buttons with the system's
//   chevrons, always shown and disabled where there is nowhere to go, so the bar keeps its layout. The page learns the
//   group's rectangle as the region `back-forward` (ToolbarControl.swift).
// - Home in the bar (`HomeControl`): after Back and Forward, before the Pi switcher, a button with the Pi logo
//   (Elanor's monochrome mark as a custom symbol, `pi.logo` in the package's asset catalog, so the bar tints and sizes
//   it as the system's chevrons), the History menu's Home, always shown and disabled as that is. The page learns its
//   rectangle as the region `home`.
// - The History menu (`HistoryCommands`), as Safari's: Home (⇧⌘H) takes the page to the Pi's home, as a window
//   switched to the Pi shows it (`PiWindowModel.goHome`); Back (⌘[) and Forward (⌘]) as the bar's buttons, disabled as
//   they are. All three act on the window in front, which tells the menu bar its page (`windowPage`, PiWindow.swift).
// - The keys and the mouse's side buttons over the window (`PageShortcuts`, PageShortcuts.swift): ⇧⌘H, ⌘[ and ⌘]
//   taken before the web view, so the History menu's keys are the app's whatever the page does with keys; the fourth
//   button Back, the fifth Forward.

import SwiftUI

// MARK: - Where they go

/// Where Back and Forward go in a window's page history.
enum PageHistory {
	/// A way through the history.
	enum Direction {
		case back, forward
	}
}

// MARK: - The bar

/// Back and Forward for the window's page (none yet: both disabled).
struct BackForwardControl: View {
	let windowPage: WindowPage

	var body: some View {
		ControlGroup {
			button(.back)
			button(.forward)
		}
		.controlGroupStyle(.navigation)
		.toolbarControl(.backForward)
	}

	/// The button going `direction`.
	private func button(_ direction: PageHistory.Direction) -> some View {
		Button {
			windowPage.model?.go(direction)
		} label: {
			switch direction {
			case .back: Label(LocalizedStringResource("Back", bundle: #bundle), systemImage: "chevron.backward")
			case .forward: Label(LocalizedStringResource("Forward", bundle: #bundle), systemImage: "chevron.forward")
			}
		}
		.disabled(windowPage.model?.step(direction) == nil)
	}
}

/// Home for the window's page: the Pi's home (none yet: disabled).
struct HomeControl: View {
	let windowPage: WindowPage

	var body: some View {
		Button {
			windowPage.model?.goHome()
		} label: {
			Label(LocalizedStringResource("Home", bundle: #bundle), image: .piLogo)
		}
		.disabled(windowPage.model?.canGoHome != true)
		.toolbarControl(.home)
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
				.keyboardShortcut(.home)
				.disabled(moves?.home != true)
			Button(LocalizedStringResource("Back", bundle: #bundle)) { windowPage?.model?.go(.back) }
				.keyboardShortcut(.back)
				.disabled(moves?.back != true)
			Button(LocalizedStringResource("Forward", bundle: #bundle)) { windowPage?.model?.go(.forward) }
				.keyboardShortcut(.forward)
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
