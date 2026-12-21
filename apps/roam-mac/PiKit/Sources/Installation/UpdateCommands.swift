// The updater's items in the app menu (Updater.swift); the menu bar item has AppKit items of the same words
// (MenuBarItem.swift): both places, as the menu bar item may be hidden.

import SwiftUI

/// Check for Updates… after About Pi Roam in the app menu, and Restart to Update while an update waits.
public struct UpdateCommands: Commands {
	private let updater: Updater?

	/// The app menu's items for `updater`; none without one.
	public init(updater: Updater?) {
		self.updater = updater
	}

	/// The updater's items, after About Pi Roam.
	public var body: some Commands {
		CommandGroup(after: .appInfo) {
			if let updater { UpdateMenuItems(updater: updater) }
		}
	}
}

/// The items, a view so they follow the updater's state.
private struct UpdateMenuItems: View {
	let updater: Updater

	var body: some View {
		Button(String(localized: "Check for Updates…", bundle: .module)) { updater.checkForUpdates() }
			.disabled(!updater.canCheckForUpdates)
		if updater.state == .ready {
			Button(String(localized: "Restart to Update", bundle: .module)) { updater.restartToUpdate() }
		}
	}
}
