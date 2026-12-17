// The app target: only the entry point and the app's assets (the icon, the accent colour). Everything else is in the
// PiKit package (PiKit/). Windows showing the page of a Pi, each on its Pi, its scene value, which SwiftUI restores at
// relaunch: a new window shows the default Pi; File › New Window opens another (Pi is a multi-window app), the windows
// of one Pi sharing its one sign-in. At launch the app starts the default Pi when none answers (PiAppDelegate.swift),
// lists this Mac's Pis (PiDirectory.swift), and updates itself through Sparkle when its build has a feed (PiKit's
// Updater.swift). The pages' downloads go into one list for every window (PiKit's Downloads.swift).

import AppKit
import PiKit
import SwiftUI

@main
struct PiApp: App {
	/// Offers the move to Applications from a disk image, then starts the default Pi when none runs and lists this
	/// Mac's Pis, at launch.
	@NSApplicationDelegateAdaptor(PiAppDelegate.self) private var delegate

	init() {
		// No system window tabs: any tabs are the page's (ERNDL-1107), and a tab bar grows the bar the page's
		// titlebar area is measured from. Off before the first window: windows tabbed together as they come on screen
		// (restored at launch, "Prefer tabs: Always") stay so (Opus, review rounds 25 and 26).
		NSWindow.allowsAutomaticWindowTabbing = false
	}

	var body: some Scene {
		WindowGroup("Pi", id: "pi", for: PiWindow.Value.self) { $value in
			PiWindow(value: $value)
				.environment(delegate.localPi)
				.environment(delegate.appMove)
				.environment(delegate.directory)
				.environment(delegate.windows)
				.environment(delegate.downloads)
				.environment(\.refreshPis, RefreshPisAction(directory: delegate.directory))
		} defaultValue: {
			PiWindow.Value(pi: .defaultPi)
		}
		.defaultSize(width: 1100, height: 720)
		.windowToolbarStyle(.unified)
		.commands {
			PiCommands(directory: delegate.directory, windows: delegate.windows)
			UpdateCommands(updater: delegate.updater)
			ReloadCommands()
			DownloadsCommands(downloads: delegate.downloads)
			HistoryCommands()
			DebugCommands()
		}
	}
}
