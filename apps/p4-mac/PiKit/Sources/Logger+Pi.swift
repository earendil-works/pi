// The app's loggers, one per category in the subsystem `com.earendil.pi`, each named after its category
// (scripts/measure.swift reads `window`, scripts/start-test.swift `window` and `local-pi`).

import OSLog

extension Logger {
	/// The move to Applications (AppMove.swift).
	static let move = Logger(subsystem: piSubsystem, category: "move")
	/// The host bridge (HostBridge.swift).
	static let bridge = Logger(subsystem: piSubsystem, category: "bridge")
	/// The app's start of the Pi it shows (LocalPi.swift).
	static let localPi = Logger(subsystem: piSubsystem, category: "local-pi")
	/// The window's states (PiWindowModel.swift).
	static let window = Logger(subsystem: piSubsystem, category: "window")
	/// The app's updates (Updater.swift).
	static let updater = Logger(subsystem: piSubsystem, category: "updater")
}

/// The app's log subsystem, which the scripts' predicates name.
private let piSubsystem = "com.earendil.pi"
