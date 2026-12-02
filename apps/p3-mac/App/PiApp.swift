// The app target: only the entry point and the app's assets (the icon, the accent colour). Everything else is in the
// PiKit package (PiKit/). Windows showing the page of a p3 running on this Mac (ERNDL-1084): File > New Pi Window opens
// another (owner, 2026-12-02: Pi is a multi-window app), each signed in on its own. Until a window can be given another
// Pi (the Pi switcher, ERNDL-1207), each shows the default Pi, or the one `PiDataDirectory` names.
import PiKit
import SwiftUI

@main
struct PiApp: App {
	var body: some Scene {
		WindowGroup("Pi", id: "pi") {
			PiWindow()
		}
		.defaultSize(width: 1100, height: 720)
		.windowToolbarStyle(.unified)
		.commands { DebugCommands() }
	}
}
