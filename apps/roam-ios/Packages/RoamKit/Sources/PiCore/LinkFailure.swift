// Why a URL given to the app is no link to a page (DeepLink.swift). Logged, never shown.

/// Why a link opened nothing, for the log.
enum LinkFailure: Error, Equatable {
	/// A URL that is no deep link of the app, and why.
	case refused(String)
}
