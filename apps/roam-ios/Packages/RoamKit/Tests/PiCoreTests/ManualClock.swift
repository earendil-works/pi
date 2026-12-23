// A clock the test moves (UpdaterTests.swift: an update's reminder after a week): time passes only by `advance`, and a
// sleep ends once the clock reached its deadline, or with `CancellationError` when its task is cancelled.

import Foundation
import Synchronization

final class ManualClock: Clock, Sendable {
	struct Instant: InstantProtocol {
		/// The time since the clock was made.
		let offset: Duration

		func advanced(by duration: Duration) -> Instant { Instant(offset: offset + duration) }
		func duration(to other: Instant) -> Duration { other.offset - offset }
		static func < (lhs: Instant, rhs: Instant) -> Bool { lhs.offset < rhs.offset }
	}

	private struct Sleeper {
		let id: UUID
		let deadline: Instant
		let wake: CheckedContinuation<Void, any Error>
	}

	private struct State {
		var now = Instant(offset: .zero)
		var sleepers: [Sleeper] = []
	}

	private let state = Mutex(State())

	var now: Instant { state.withLock { $0.now } }
	var minimumResolution: Duration { .zero }
	/// How many sleeps wait for the clock.
	var sleeping: Int { state.withLock { $0.sleepers.count } }

	func sleep(until deadline: Instant, tolerance: Duration?) async throws {
		let id = UUID()
		try await withTaskCancellationHandler {
			try await withCheckedThrowingContinuation { (wake: CheckedContinuation<Void, any Error>) in
				let due = state.withLock { state in
					if deadline <= state.now || Task.isCancelled { return true }
					state.sleepers.append(Sleeper(id: id, deadline: deadline, wake: wake))
					return false
				}
				if due { wake.resume() }
			}
			try Task.checkCancellation()
		} onCancel: {
			let cancelled = state.withLock { state in
				state.sleepers.firstIndex { $0.id == id }.map { state.sleepers.remove(at: $0) }
			}
			cancelled?.wake.resume(throwing: CancellationError())
		}
	}

	/// Moves the clock on by `duration`, ending the sleeps it reached.
	func advance(by duration: Duration) {
		let due = state.withLock { state in
			state.now = state.now.advanced(by: duration)
			let due = state.sleepers.filter { $0.deadline <= state.now }
			state.sleepers.removeAll { $0.deadline <= state.now }
			return due
		}
		for sleeper in due { sleeper.wake.resume() }
	}
}
