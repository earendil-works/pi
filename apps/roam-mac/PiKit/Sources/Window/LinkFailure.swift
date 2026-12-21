// Why a deep link opened nothing (LinkOpener.swift): the deep link refused (DeepLink.swift), superseded by a later
// one, or the default Pi's answer (PiLookUp.swift) or its absence. Logged, never shown: the person sees nothing.

/// Why a link opened nothing, for the log: the person sees nothing.
enum LinkFailure: Error, Equatable {
	/// A URL of the app's scheme that is no deep link of the app, and why.
	case refused(String)
	/// A later link came before this one's failure: the person's latest link is the one that counts.
	case superseded
	/// The link names no Pi the default Pi knows of (or a route that is no page's).
	case notClaimed
	/// The relay of that name answered, which the app does not open yet.
	case otherRelay(String)
	/// The default Pi is signed out of Radius.
	case signedOut
	/// The default Pi could not ask Radius.
	case unreachable
	/// The default Pi does not run.
	case notRunning
	/// The default Pi, started elsewhere (Terminal), still loads its plugins.
	case starting
	/// The default Pi has no `pi-look-up`: an older Pi Roam.
	case outdated
	/// The default Pi's answer is none the app reads, and why.
	case unreadable(String)
}
