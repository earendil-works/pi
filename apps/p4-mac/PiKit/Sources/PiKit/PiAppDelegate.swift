// The app's delegate: it holds the start of the Pi the app shows (LocalPi.swift) for the app's life, and begins it once
// the app finished launching (ERNDL-1198: at launch, Q5), where the move's alert can show.
import AppKit

@MainActor
public final class PiAppDelegate: NSObject, NSApplicationDelegate {
	/// The start of the Pi the app shows, which its windows share.
	public let localPi = LocalPi.forApp()

	public func applicationDidFinishLaunching(_ notification: Notification) {
		localPi.launched()
	}
}
