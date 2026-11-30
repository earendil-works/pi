// The app target: only the entry point and the app's assets (the icon, the accent colour). Everything else is in the
// PiKit package (PiKit/). One window showing the page of the p3 running on this Mac (ERNDL-1084).
import PiKit
import SwiftUI

@main
struct PiApp: App {
	var body: some Scene {
		Window("Pi", id: "pi") {
			PiWindow()
		}
		.defaultSize(width: 1100, height: 720)
		.windowToolbarStyle(.unified)
		.commands { DebugCommands() }
	}
}
