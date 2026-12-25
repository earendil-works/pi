// The updater's items in the app menu (Updater.swift), and the restart an update left to do on a Pi
// (ServerUpdate.swift); the menu bar item has AppKit items of the same words (MenuBarItem.swift): both places, as the
// menu bar item may be hidden.

import SwiftUI

/// Check for Updates… after About Pi Roam in the app menu, Restart to Update while an update waits, and Restart Pi to
/// Update while a Pi runs an older build than the app's.
public struct UpdateCommands: Commands {
	private let updater: Updater?
	private let localPis: LocalPis

	/// The app menu's items for `updater`, none without one, and for the outdated ones of `localPis`.
	public init(updater: Updater?, localPis: LocalPis) {
		self.updater = updater
		self.localPis = localPis
	}

	/// The updater's items, after About Pi Roam.
	public var body: some Commands {
		CommandGroup(after: .appInfo) {
			if let updater { UpdateMenuItems(updater: updater) }
			RestartPiItem(localPis: localPis)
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

/// Restart Pi to Update, while a Pi runs an older build; a view so it follows them.
private struct RestartPiItem: View {
	let localPis: LocalPis

	var body: some View {
		if !localPis.outdated.isEmpty {
			Button(String(localized: "Restart Pi to Update", bundle: .module)) { localPis.restartOutdated() }
		}
	}
}
