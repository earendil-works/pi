// The updater's items in the app menu (Updater.swift).

import SwiftUI

/// Check for Updates… after About Pi in the app menu, and Restart to Update while an update waits.
///
/// Restart to Update is here until the menu bar item offers it (ERNDL-1220).
public struct UpdateCommands: Commands {
	private let updater: Updater?

	/// The app menu's items for `updater`; none without one.
	public init(updater: Updater?) {
		self.updater = updater
	}

	/// The updater's items, after About Pi.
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
