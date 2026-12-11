// The notifications a part of the window follows (ChromeTracker.swift, TitlebarDrag.swift,
// FullScreenClickForwarder.swift): each is taken on the main thread and given to its owner while the owner lives, and
// all are removed together.

import Foundation

@MainActor
final class Observers<Owner: AnyObject> {
	private weak var owner: Owner?
	private var tokens: [NSObjectProtocol] = []

	/// Observers whose actions get `owner`.
	init(_ owner: Owner) {
		self.owner = owner
	}

	/// Calls `action` with the owner for each `name` that `object` posts (any object's for `nil`), until `removeAll`.
	func observe(_ name: Notification.Name, object: AnyObject?, _ action: @escaping @MainActor (Owner) -> Void) {
		tokens.append(
			NotificationCenter.default.addObserver(forName: name, object: object, queue: .main) { [weak self] _ in
				MainActor.assumeIsolated { if let owner = self?.owner { action(owner) } }
			})
	}

	/// Stops following every notification.
	func removeAll() {
		tokens.forEach(NotificationCenter.default.removeObserver)
		tokens = []
	}
}
