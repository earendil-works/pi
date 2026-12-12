// What the app's parts follow (Observers.swift): each notification of a window reaches the action once as that window
// posts it by name, another window's not; each of the app's, as any menu or the app posts it; none after `removeAll`,
// none once the owner went. The names posted are the tests' own, so on macOS 27 each typed message is pinned to the
// name its macOS 26 fallback follows. Observers dropped without `removeAll` leave nothing in the notification center:
// what their actions hold goes with them. A post that starts something AppKit follows is ended (Posted.swift).

import AppKit
import Testing

@testable import PiKit

// In `OnScreen`: menus' and the app's notifications reach the observers of every other suite's test.
extension OnScreen {
	@Suite @MainActor struct ObserversTests {
		/// Who the observers give the notifications to.
		private final class Owner {}

		/// Something an action holds.
		private final class Held {}

		init() {
			_ = NSApplication.shared
		}

		/// A window, not on screen.
		private func window() -> NSWindow {
			NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 200, height: 100), styleMask: [], backing: .buffered,
				defer: false)
		}

		/// The name AppKit posts `notification` under.
		private static func name(_ notification: WindowNotification) -> Notification.Name {
			switch notification {
			case .didMove: NSWindow.didMoveNotification
			case .didResize: NSWindow.didResizeNotification
			case .willClose: NSWindow.willCloseNotification
			case .willEnterFullScreen: NSWindow.willEnterFullScreenNotification
			case .didEnterFullScreen: NSWindow.didEnterFullScreenNotification
			case .willExitFullScreen: NSWindow.willExitFullScreenNotification
			case .didExitFullScreen: NSWindow.didExitFullScreenNotification
			case .willBeginSheet: NSWindow.willBeginSheetNotification
			case .didEndSheet: NSWindow.didEndSheetNotification
			}
		}

		/// The name AppKit posts `notification` under, and an object that posts it.
		private static func posting(_ notification: AppNotification) -> (Notification.Name, AnyObject) {
			switch notification {
			case .menuDidBeginTracking: (NSMenu.didBeginTrackingNotification, NSMenu())
			case .menuDidEndTracking: (NSMenu.didEndTrackingNotification, NSMenu())
			case .didBecomeActive: (NSApplication.didBecomeActiveNotification, NSApp)
			}
		}

		@Test(arguments: WindowNotification.allCases)
		func `a window's notification reaches the action once, another window's and one after removeAll not`(
			notification: WindowNotification
		) {
			let owner = Owner()
			let observers = Observers(owner)
			let (window, other) = (window(), window())
			var calls = 0
			observers.observe(notification, of: window) { _ in calls += 1 }
			let postedToOther = postNotification(Self.name(notification), object: other)
			defer { postedToOther.end() }
			#expect(calls == 0)
			let postedToWindow = postNotification(Self.name(notification), object: window)
			defer { postedToWindow.end() }
			#expect(calls == 1)
			observers.removeAll()
			let postedAfterRemoval = postNotification(Self.name(notification), object: window)
			defer { postedAfterRemoval.end() }
			#expect(calls == 1)
		}

		@Test(arguments: AppNotification.allCases)
		func `the app's notification reaches the action once, one after removeAll not`(notification: AppNotification) {
			let owner = Owner()
			let observers = Observers(owner)
			let (name, object) = Self.posting(notification)
			var calls = 0
			observers.observe(notification) { _ in calls += 1 }
			let postedToApp = postNotification(name, object: object)
			defer { postedToApp.end() }
			#expect(calls == 1)
			observers.removeAll()
			let postedAfterRemoval = postNotification(name, object: object)
			defer { postedAfterRemoval.end() }
			#expect(calls == 1)
		}

		@Test(arguments: WindowNotification.allCases)
		func `a window's notification reaches no action once the owner went`(notification: WindowNotification) {
			let window = window()
			var calls = 0
			let observers: Observers<Owner>
			do {
				let owner = Owner()
				observers = Observers(owner)
				observers.observe(notification, of: window) { _ in calls += 1 }
			}
			defer { observers.removeAll() }
			let postedToWindow = postNotification(Self.name(notification), object: window)
			defer { postedToWindow.end() }
			#expect(calls == 0)
		}

		@Test(arguments: AppNotification.allCases)
		func `the app's notification reaches no action once the owner went`(notification: AppNotification) {
			let (name, object) = Self.posting(notification)
			var calls = 0
			let observers: Observers<Owner>
			do {
				let owner = Owner()
				observers = Observers(owner)
				observers.observe(notification) { _ in calls += 1 }
			}
			defer { observers.removeAll() }
			let postedToApp = postNotification(name, object: object)
			defer { postedToApp.end() }
			#expect(calls == 0)
		}

		@Test func `observers dropped without removeAll leave nothing registered`() {
			let owner = Owner()
			let window = window()
			weak var held: Held?
			do {
				let observers = Observers(owner)
				let holding = Held()
				held = holding
				observers.observe(.didMove, of: window) { _ in _ = holding }
				observers.observe(.menuDidBeginTracking) { _ in _ = holding }
				observers.observe(UserDefaults.didChangeNotification, object: nil) { _ in _ = holding }
				observers.observe(\.title, of: window) { _ in _ = holding }
			}
			#expect(held == nil, "the registrations, and the actions they kept, went with the observers")
		}
	}
}
