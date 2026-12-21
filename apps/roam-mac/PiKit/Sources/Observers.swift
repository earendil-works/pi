// What the app's parts follow (ChromeTracker, TitlebarDrag, FullScreenClickForwarder, PageKeyboard, PiWindowModel and
// UpdateReminder's `AppActivation`): AppKit's notifications and key-value changes, each taken on the main actor and
// given to its owner while the owner lives, and all removed together, at the latest when the observers go.
//
// AppKit's notifications come as its typed main-actor messages (`NSWindow.WillCloseMessage` and the like), which the
// compiler knows run on the main actor. The SDK makes them available from macOS 27 only, above the deployment target:
// on macOS 26 the same notifications come by name, the main actor assumed. That fallback is one branch, marked
// `macOS 26`. `WindowNotification` and `AppNotification` exist for it, as names both forms share: once macOS 26 goes,
// the branch goes, and the callers can name the SDK's message identifiers (`.willClose`) instead. A defaults change
// has no synchronous typed message (the SDK's `UserDefaults.DidChangeMessage` is an `AsyncMessage`, delivered later;
// by name it comes as it is posted), and a key-value change no typed form.

import AppKit

/// A notification of one window.
enum WindowNotification: CaseIterable {
	/// The window moved.
	case didMove
	/// The window's size changed.
	case didResize
	/// The window is about to close.
	case willClose
	/// The window is about to go full screen.
	case willEnterFullScreen
	/// The window is in full screen.
	case didEnterFullScreen
	/// The window is about to leave full screen.
	case willExitFullScreen
	/// The window left full screen.
	case didExitFullScreen
	/// A sheet is about to be shown on the window.
	case willBeginSheet
	/// A sheet on the window ended.
	case didEndSheet
	/// The window became the key window.
	case didBecomeKey
	/// The window went to the Dock.
	case didMiniaturize
	/// The window came back from the Dock.
	case didDeminiaturize
}

/// A notification of any menu, or of the app.
enum AppNotification: CaseIterable {
	/// A menu began tracking the pointer.
	case menuDidBeginTracking
	/// A menu stopped tracking the pointer.
	case menuDidEndTracking
	/// The app became the active app.
	case didBecomeActive
	/// The app stopped being the active app.
	case didResignActive
}

/// The notifications and key-value changes one owner follows, removed together.
@MainActor
final class Observers<Owner: AnyObject> {
	private weak var owner: Owner?
	private var messageTokens: [NotificationCenter.ObservationToken] = []
	private var notificationTokens: [NSObjectProtocol] = []
	private var observations: [NSKeyValueObservation] = []

	/// Observers whose actions get `owner`.
	init(_ owner: Owner) {
		self.owner = owner
	}

	// Observers dropped without `removeAll` leave nothing in the notification center, whose registrations keep their
	// actions and what the actions hold.
	isolated deinit {
		removeAll()
	}

	/// Calls `action` with the owner each time `window` posts `notification`, until `removeAll`.
	func observe(
		_ notification: WindowNotification, of window: NSWindow, _ action: @escaping @MainActor (Owner) -> Void
	) {
		observe(.window(notification, window), action)
	}

	/// Calls `action` with the owner each time any menu, or the app, posts `notification`, until `removeAll`.
	func observe(_ notification: AppNotification, _ action: @escaping @MainActor (Owner) -> Void) {
		observe(.app(notification), action)
	}

	/// Calls `action` with the owner for each `name` that `object` posts (any object's for `nil`), until `removeAll`.
	///
	/// For a notification with no synchronous typed message, such as a defaults change.
	func observe(_ name: Notification.Name, object: AnyObject?, _ action: @escaping @MainActor (Owner) -> Void) {
		notificationTokens.append(
			NotificationCenter.default.addObserver(forName: name, object: object, queue: .main) { [weak self] _ in
				MainActor.assumeIsolated { if let owner = self?.owner { action(owner) } }
			})
	}

	/// Calls `action` with the owner each time `keyPath` of `subject` changes, until `removeAll`.
	///
	/// AppKit changes the window's properties followed here on the main thread, where their observers run.
	func observe<Subject: NSObject, Value>(
		_ keyPath: KeyPath<Subject, Value>, of subject: Subject, _ action: @escaping @MainActor (Owner) -> Void
	) {
		observations.append(
			subject.observe(keyPath) { [weak self] _, _ in
				MainActor.assumeIsolated { if let owner = self?.owner { action(owner) } }
			})
	}

	/// Stops following every notification and key-value change.
	func removeAll() {
		for token in messageTokens { NotificationCenter.default.removeObserver(token) }
		messageTokens = []
		for token in notificationTokens { NotificationCenter.default.removeObserver(token) }
		notificationTokens = []
		for observation in observations { observation.invalidate() }
		observations = []
	}

	/// A notification of AppKit's with what posts it.
	private enum Followed {
		case window(WindowNotification, NSWindow)
		case app(AppNotification)
	}

	/// Calls `action` with the owner for each `followed` notification: as its typed message, else by name.
	private func observe(_ followed: Followed, _ action: @escaping @MainActor (Owner) -> Void) {
		// The typed messages need the macOS 27 SDK (Xcode 27, Swift 6.4): an older Xcode's build follows names only.
		#if compiler(>=6.4)
			guard #available(macOS 27, *) else {
				observeByName(followed, action)
				return
			}
			switch followed {
			case .window(.didMove, let window): observeMessage(.didMove, of: window, action)
			case .window(.didResize, let window): observeMessage(.didResize, of: window, action)
			case .window(.willClose, let window): observeMessage(.willClose, of: window, action)
			case .window(.willEnterFullScreen, let window): observeMessage(.willEnterFullScreen, of: window, action)
			case .window(.didEnterFullScreen, let window): observeMessage(.didEnterFullScreen, of: window, action)
			case .window(.willExitFullScreen, let window): observeMessage(.willExitFullScreen, of: window, action)
			case .window(.didExitFullScreen, let window): observeMessage(.didExitFullScreen, of: window, action)
			case .window(.willBeginSheet, let window): observeMessage(.willBeginSheet, of: window, action)
			case .window(.didEndSheet, let window): observeMessage(.didEndSheet, of: window, action)
			case .window(.didBecomeKey, let window): observeMessage(.didBecomeKey, of: window, action)
			case .window(.didMiniaturize, let window): observeMessage(.didMiniaturize, of: window, action)
			case .window(.didDeminiaturize, let window): observeMessage(.didDeminiaturize, of: window, action)
			case .app(.menuDidBeginTracking): observeMessage(.didBeginTracking, of: NSMenu.self, action)
			case .app(.menuDidEndTracking): observeMessage(.didEndTracking, of: NSMenu.self, action)
			case .app(.didBecomeActive): observeMessage(.didBecomeActive, of: NSApplication.self, action)
			case .app(.didResignActive): observeMessage(.didResignActive, of: NSApplication.self, action)
			}
		#else
			observeByName(followed, action)
		#endif
	}

	/// Calls `action` with the owner for each `followed` notification by its name (macOS 26).
	private func observeByName(_ followed: Followed, _ action: @escaping @MainActor (Owner) -> Void) {
		switch followed {
		case .window(let notification, let window):
			let name: Notification.Name =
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
				case .didBecomeKey: NSWindow.didBecomeKeyNotification
				case .didMiniaturize: NSWindow.didMiniaturizeNotification
				case .didDeminiaturize: NSWindow.didDeminiaturizeNotification
				}
			observe(name, object: window, action)
		case .app(let notification):
			let name: Notification.Name =
				switch notification {
				case .menuDidBeginTracking: NSMenu.didBeginTrackingNotification
				case .menuDidEndTracking: NSMenu.didEndTrackingNotification
				case .didBecomeActive: NSApplication.didBecomeActiveNotification
				case .didResignActive: NSApplication.didResignActiveNotification
				}
			observe(name, object: nil, action)
		}
	}

	#if compiler(>=6.4)
		/// Calls `action` with the owner for each message `identifier` names that `subject` posts.
		@available(macOS 27, *)  // macOS 26: redundant once it goes
		private func observeMessage<Identifier: NotificationCenter.MessageIdentifier>(
			_ identifier: Identifier, of subject: Identifier.MessageType.Subject,
			_ action: @escaping @MainActor (Owner) -> Void
		) where Identifier.MessageType: NotificationCenter.MainActorMessage, Identifier.MessageType.Subject: AnyObject {
			messageTokens.append(
				NotificationCenter.default.addObserver(of: subject, for: identifier) { [weak self] _ in
					if let owner = self?.owner { action(owner) }
				})
		}

		/// Calls `action` with the owner for each message `identifier` names that any `subject` posts.
		@available(macOS 27, *)  // macOS 26: redundant once it goes
		private func observeMessage<Identifier: NotificationCenter.MessageIdentifier>(
			_ identifier: Identifier, of subject: Identifier.MessageType.Subject.Type,
			_ action: @escaping @MainActor (Owner) -> Void
		) where Identifier.MessageType: NotificationCenter.MainActorMessage {
			messageTokens.append(
				NotificationCenter.default.addObserver(of: subject, for: identifier) { [weak self] _ in
					if let owner = self?.owner { action(owner) }
				})
		}
	#endif
}
