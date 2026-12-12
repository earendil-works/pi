// AppKit's notifications as the tests post them, shared by the window tests: one that starts something AppKit itself
// follows (a full-screen transition, a sheet, a menu's tracking) is ended by the test that posted it, in a `defer`.
// Left open, AppKit took the app's later left mouse-downs before some local monitors saw them (measured: a
// `willEnterFullScreen` left open made TitlebarDragTests' press through `NSApp.sendEvent` reach no drag in about half
// the runs, by the monitors' order). A test whose subject is the ending posts it where it belongs as well, through
// `end()`; the `defer` then posts nothing more. An ending posted with no start, as some ObserversTests rows post one to
// check its own observer, is deliberate and harmless: it ends nothing that is open.

import AppKit

/// A notification the test posted, and what ends what it started.
@MainActor
final class Posted {
	/// The notification ending what the post started; none for one that starts nothing, or once it was posted.
	private var ending: Notification.Name?
	private let object: AnyObject?

	fileprivate init(ending: Notification.Name?, object: AnyObject?) {
		self.ending = ending
		self.object = object
	}

	/// Posts the ending, if the notification started something and it was not ended yet.
	func end() {
		guard let ending else { return }
		self.ending = nil
		NotificationCenter.default.post(name: ending, object: object)
	}
}

/// Posts `name` for `object` and gives what ends it, for the test's `defer`.
@MainActor
func postNotification(_ name: Notification.Name, object: AnyObject?) -> Posted {
	NotificationCenter.default.post(name: name, object: object)
	return Posted(ending: ending(of: name), object: object)
}

/// The notification ending what `name` starts, if it starts something AppKit follows.
private func ending(of name: Notification.Name) -> Notification.Name? {
	switch name {
	case NSWindow.willEnterFullScreenNotification: NSWindow.didEnterFullScreenNotification
	case NSWindow.willExitFullScreenNotification: NSWindow.didExitFullScreenNotification
	case NSWindow.willBeginSheetNotification: NSWindow.didEndSheetNotification
	case NSMenu.didBeginTrackingNotification: NSMenu.didEndTrackingNotification
	default: nil
	}
}
