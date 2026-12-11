// The windows of one Pi signing in at the same time (ERNDL-1474, the `redeem` effect: one window of a Pi at a time).
// Each new owner link uses up the one before, so two windows redeeming at once would spend each other's links and one
// would be refused twice (Opus, review round 37); and a window's copy of the origin's storage may not have the sign-in
// another window kept yet (WebKit hands a change to the other web content processes later; Astra, review round 39). So
// the windows of a Pi (by its data store) that sign in at the same time join one group: their redeems take turns, and a
// turn finds the sign-in a turn before it found valid or kept. A group lives while one of its windows signs in or one
// of its turns runs (a post under way ends even if its window closed: Astra, review round 40); no sign-in outlives it
// in the app.

import Foundation

/// The windows of one Pi signing in at the same time.
@MainActor
final class SignInGroup {
	/// The sign-in a turn last found valid or kept, and the origin it is a sign-in of: a Pi started again on another
	/// port has the same data store, not the same sign-in (Astra, review round 38).
	var kept: (origin: URL, token: String)?
	/// The Pi's data store's identifier.
	private let id: UUID
	/// How many of its windows sign in.
	private var windows = 0
	/// How many of its turns are waiting or running.
	private var turns = 0
	/// The last turn: the next one waits for it.
	private var lastTurn: Task<Void, Never>?

	/// The groups under way, by data store.
	private static var groups: [UUID: SignInGroup] = [:]

	private init(_ id: UUID) {
		self.id = id
	}

	/// The group of the Pi with data store `id` for a window that starts signing in: the one under way, else a new one.
	static func join(_ id: UUID) -> SignInGroup {
		let group = groups[id] ?? SignInGroup(id)
		groups[id] = group
		group.windows += 1
		return group
	}

	/// A window of the group stops signing in.
	func leave() {
		windows -= 1
		endIfIdle()
	}

	/// Runs `body` once the turns before it ended, and gives its task: cancelling it is for `body` to notice.
	func turn<Result: Sendable>(_ body: @escaping @MainActor () async -> Result) -> Task<Result, Never> {
		let before = lastTurn
		turns += 1
		let task = Task { () -> Result in
			await before?.value
			let result = await body()
			turns -= 1
			endIfIdle()
			return result
		}
		lastTurn = Task { _ = await task.value }
		return task
	}

	/// Ends the group once no window of it signs in and no turn of it runs: a window that starts signing in later
	/// starts a new one.
	private func endIfIdle() {
		guard windows == 0, turns == 0, Self.groups[id] === self else { return }
		Self.groups[id] = nil
	}
}
