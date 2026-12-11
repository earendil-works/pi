// The app's delegate: it holds the move to Applications (AppMove.swift), the start of the Pi the app shows
// (LocalPi.swift) and the app's updater (Updater.swift, ERNDL-1383) for the app's life, and runs them once the app
// finished launching (ERNDL-1198: at launch, Q5), where the move's alert can show: first the move, then, unless the app
// moved and quits, the updater's start (not from a read-only volume, where Sparkle cannot replace the app, yet a failed
// check counts as its last; Opus, review round 15) and the Pi's.

import AppKit

/// The app's delegate: the move to Applications, the start of the Pi and the updater, for the app's life.
@MainActor
public final class PiAppDelegate: NSObject, NSApplicationDelegate {
	/// The start of the Pi the app shows, which its windows share.
	public let localPi = LocalPi.forApp()
	/// The move to Applications, which the windows' covers say.
	public let appMove = AppMove()
	/// The app's updater; none in a build with no feed (Debug, a local package).
	public let updater = Updater(bundle: .main)

	/// Runs the move first, then, unless the app moved and quits, the updater's start (only with an updater, and not
	/// from a read-only volume, where Sparkle cannot replace the app) and the Pi's.
	public func applicationDidFinishLaunching(_ notification: Notification) {
		let bundle = Bundle.main.bundleURL
		let readOnly = AppLocation.isReadOnly(bundle)
		appMove.atLaunch(bundle, readOnly: readOnly) { [localPi, updater] in
			if !readOnly { updater?.start() }
			localPi.startAsked()
		}
	}
}
