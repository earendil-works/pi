// The app target: only the entry point and the app's assets (the icon, the accent colour). Everything else is in the
// PiKit package (PiKit/). Windows showing the page of a p4 running on this Mac (ERNDL-1084): File > New Pi Window opens
// another (owner, 2026-12-02: Pi is a multi-window app), the windows of one Pi sharing its one sign-in (owner,
// 2026-12-04). Until a window can be given another Pi (the Pi switcher, ERNDL-1207), each shows the default Pi, or the
// one `PiDataDirectory` names; at launch the app starts that Pi when none answers (ERNDL-1198, PiAppDelegate.swift),
// and updates itself through Sparkle when its build has a feed (PiKit's Updater.swift, ERNDL-1383).

import AppKit
import PiKit
import SwiftUI

@main
struct PiApp: App {
	/// Offers the move to Applications from a disk image, then starts the Pi the app shows when none runs, at launch
	/// (ERNDL-1198).
	@NSApplicationDelegateAdaptor(PiAppDelegate.self) private var delegate

	init() {
		// No system window tabs: any tabs are the page's (ERNDL-1107), and a tab bar grows the bar the page's
		// titlebar area is measured from. Off before the first window: windows tabbed together as they come on screen
		// (restored at launch, "Prefer tabs: Always") stay so (Opus, review rounds 25 and 26).
		NSWindow.allowsAutomaticWindowTabbing = false
	}

	var body: some Scene {
		WindowGroup("Pi", id: "pi") {
			PiWindow()
				.environment(delegate.localPi)
				.environment(delegate.appMove)
		}
		.defaultSize(width: 1100, height: 720)
		.windowToolbarStyle(.unified)
		.commands {
			UpdateCommands(updater: delegate.updater)
			DebugCommands()
		}
	}
}
