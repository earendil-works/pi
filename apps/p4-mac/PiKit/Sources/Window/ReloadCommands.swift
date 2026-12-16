// View › Reload (⌘R) for the window in front, as a browser's: it loads again what the page shows, retries on the
// cover's error screen, and never signs in or out (`WindowState.reload` says what it does in each state). Its key is
// taken before the page too (PageShortcuts.swift), as the History menu's are. No ⇧⌘R: a browser's is another command.

import SwiftUI

/// View › Reload.
public struct ReloadCommands: Commands {
	/// The page of the window in front, if a window of the app is.
	@FocusedValue(\.windowPage) private var windowPage
	/// What Reload does for the page of the window in front, if a window of the app is and Reload does anything.
	@FocusedValue(\.pageReload) private var reload

	/// View › Reload, for the window in front.
	public init() {}

	/// Reload, after the View menu's toolbar items.
	public var body: some Commands {
		CommandGroup(after: .toolbar) {
			// The action finds the page as it runs: a menu item kept past a switch holds no page before.
			Button(LocalizedStringResource("Reload", bundle: #bundle)) { windowPage?.model?.pageModel.reload() }
				.keyboardShortcut(.reload)
				.disabled(reload == nil)
		}
	}
}

extension FocusedValues {
	/// What Reload does for the page of the window in front, for the View menu; none while it does nothing.
	@Entry var pageReload: WindowState.Reload?
}

extension View {
	/// Tells the menu bar what Reload does for the page of `windowPage` now, while this window is in front.
	///
	/// A value, not what the menu's item would observe of the page, as `historyMoves(of:)` (PageHistory.swift) says.
	func pageReload(of windowPage: WindowPage) -> some View {
		modifier(PageReloadModifier(windowPage: windowPage))
	}
}

/// Reads what Reload does for the menu bar: only this modifier follows it, not the window's whole view.
private struct PageReloadModifier: ViewModifier {
	let windowPage: WindowPage

	func body(content: Content) -> some View {
		content.focusedSceneValue(\.pageReload, windowPage.model?.state.reload)
	}
}
