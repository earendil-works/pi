// The app's loggers, one per category in the subsystem `com.earendil.pi`, each named after its category
// (AppTests' LaunchTests reads `window` and `local-pi`).

import OSLog

extension Logger {
	/// The move to Applications (AppMove.swift).
	static let move = Logger(subsystem: piSubsystem, category: "move")
	/// The host bridge (HostBridge.swift).
	static let bridge = Logger(subsystem: piSubsystem, category: "bridge")
	/// The pages' downloads (Downloads.swift).
	static let downloads = Logger(subsystem: piSubsystem, category: "downloads")
	/// The app's starts of this Mac's Pis (LocalPi.swift).
	static let localPi = Logger(subsystem: piSubsystem, category: "local-pi")
	/// The app's directory of Pis and its sources (PiDirectory.swift, ThisMacSource.swift).
	static let pis = Logger(subsystem: piSubsystem, category: "pis")
	/// The window's states (PageModel.swift).
	static let window = Logger(subsystem: piSubsystem, category: "window")
	/// Whether Pi keeps running in the background (Background.swift).
	static let background = Logger(subsystem: piSubsystem, category: "background")
	/// The menu bar item's Radius sign-in (RadiusAccountSignIn.swift).
	static let radius = Logger(subsystem: piSubsystem, category: "radius")
	/// The app's updates (Updater.swift).
	static let updater = Logger(subsystem: piSubsystem, category: "updater")
}

/// The app's log subsystem, which the scripts' predicates name.
private let piSubsystem = "com.earendil.pi"
