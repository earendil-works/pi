// The app target: only the entry point and the app's assets (the icon, the accent colour). Everything else is in the
// PiKit package (PiKit/). Windows showing the page of a Pi, each on its Pi, its scene value, which SwiftUI restores at
// relaunch: a new window shows the default Pi; File › New Window opens another (Pi Roam is a multi-window app), the
// windows of one Pi sharing its one sign-in. The menu bar item (PiKit's MenuBarItem.swift, made by the app's delegate)
// lists the Pis with their switches, the default Pi's Radius sign-in, the updates and Quit; its sign-in opens the
// person's browser (PiKit's BrowserSignIn.swift). At launch SwiftUI opens the default window unless it restored
// windows; a launch at login closes it (the background, PiKit's Background.swift); the app starts the Pis left switched
// on (PiAppDelegate.swift), lists this Mac's Pis (PiDirectory.swift), and updates itself through Sparkle when its build
// has a feed (PiKit's Updater.swift). The pages' downloads go into one list for every window (PiKit's Downloads.swift).
// A link opened in the app (a deep link of its URL scheme naming a Pi's id and a route, App/Info.plist) goes to the
// delegate's link opener (PiKit's LinkOpener.swift), which opens its Pi's window, or nothing.
// With `--pi-env-agent` the executable becomes This Mac's pi-env instead (PiKit's PiEnvLauncher.swift).

import AppKit
import PiKit
import SwiftUI

@main
enum PiMain {
	static func main() {
		if CommandLine.arguments.contains(PiEnvLauncher.argument) { PiEnvLauncher.main() }
		PiApp.main()
	}
}

struct PiApp: App {
	/// Offers the move to Applications from a disk image, then starts the default Pi when none runs and lists this
	/// Mac's Pis, at launch; decides the background.
	@NSApplicationDelegateAdaptor(PiAppDelegate.self) private var delegate
	@Environment(\.openWindow) private var openWindow

	init() {
		// No system window tabs: any tabs are the page's (ERNDL-1107), and a tab bar grows the bar the page's
		// titlebar area is measured from. Off before the first window: windows tabbed together as they come on screen
		// (restored at launch, "Prefer tabs: Always") stay so (Opus, review rounds 25 and 26).
		NSWindow.allowsAutomaticWindowTabbing = false
	}

	var body: some Scene {
		WindowGroup("Pi Roam", id: "pi", for: PiWindow.Value.self) { $value in
			PiWindow(value: $value)
				.environment(delegate.localPis)
				.environment(delegate.appMove)
				.environment(delegate.directory)
				.environment(delegate.windows)
				.environment(delegate.downloads)
				.environment(\.refreshPis, RefreshPisAction(directory: delegate.directory))
		} defaultValue: {
			PiWindow.Value(pi: .defaultPi)
		}
		.defaultSize(width: 1100, height: 720)
		// No window takes a URL the app is opened with, nor opens for one (SwiftUI's default): the delegate's
		// `application(_:open:)` gets it, and a link opens its Pi's window only once it resolved (PiKit's
		// LinkOpener.swift).
		.handlesExternalEvents(matching: [])
		.windowToolbarStyle(.unified)
		// The menu bar item's way to open windows, handed over once, before the launch ends.
		.onChange(of: true, initial: true) { delegate.windowOpener.openWindow = openWindow }
		.commands {
			AppCommands(background: delegate.background)
			PiCommands(windows: delegate.windows)
			UpdateCommands(updater: delegate.updater)
			ReloadCommands()
			DownloadsCommands(downloads: delegate.downloads)
			HistoryCommands()
		}
	}
}
