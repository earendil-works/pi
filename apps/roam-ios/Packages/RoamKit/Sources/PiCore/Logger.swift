import Foundation
import OSLog

extension Logger {
	/// The log of windows, their pages, the bridge, and downloads.
	public static let window = Logger(subsystem: Bundle.main.bundleIdentifier ?? "pi-roam", category: "window")
}

extension Error {
	/// The error's domain and code, for the public log.
	///
	/// The error's own words may hold an address and a route.
	public var code: String {
		let error = self as NSError
		return "\(error.domain) \(error.code)"
	}
}
