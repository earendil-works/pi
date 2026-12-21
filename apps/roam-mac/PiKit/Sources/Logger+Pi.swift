// The app's loggers, one per area of PiKit (its folders) and one for Radius, each named after its category in the
// subsystem `com.earendil.pi-roam` (AppTests' LaunchTests reads `window` and `local-pi`). Each message starts with what
// it is about ("drag:", "move:", "This Mac:"), so a category holds several parts' lines apart.

import OSLog

extension Logger {
	/// The windows and their pages (Window/, Page/): the window's states (PageModel.swift), the host bridge
	/// (HostBridge.swift), drags (FileDrag.swift, FilePromise.swift, WebViewDrags.swift) and downloads
	/// (Downloads.swift).
	static let window = Logger(subsystem: piSubsystem, category: "window")
	/// The app's directory of Pis and This Mac's listing (PiDirectory.swift, ThisMacSource.swift).
	static let pis = Logger(subsystem: piSubsystem, category: "pis")
	/// The app's starts of this Mac's Pis (LocalPi.swift).
	static let localPi = Logger(subsystem: piSubsystem, category: "local-pi")
	/// This Mac's pi-env agent: the agent mode and its service's upkeep.
	static let piEnv = Logger(subsystem: piSubsystem, category: "pi-env")
	/// Radius: its commands, its listing, the connection to its Pis and the default Pi's sign-in (RadiusCommands.swift,
	/// RadiusSource.swift, RadiusConnection.swift, RadiusAccountSignIn.swift, BrowserSignIn.swift).
	static let radius = Logger(subsystem: piSubsystem, category: "radius")
	/// The app's own life (Installation/, Background.swift): the move to Applications (AppMove.swift), its updates
	/// (Updater.swift) and whether Pi keeps running in the background (Background.swift).
	static let app = Logger(subsystem: piSubsystem, category: "app")
}

/// The app's log subsystem, which the scripts' predicates name.
private let piSubsystem = "com.earendil.pi-roam"
