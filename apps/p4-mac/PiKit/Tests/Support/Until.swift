// The tests' wait for something to hold, shared by the window and model tests (Astra, review round 21: two copies).

import Testing

/// Waits until `done` holds, asked again every 10 ms.
///
/// It has no deadline of its own: the suite's `.timeLimit` bounds the test, as Swift Testing provides, and cancels it,
/// which ends the wait with `what` recorded and lets the test's cleanup run (Astra, review round 20: setup went on
/// after a wait that gave up).
@MainActor
func until(
	_ what: Comment, sourceLocation: SourceLocation = #_sourceLocation, _ done: () async throws -> Bool
) async throws {
	while try await !done() {
		do {
			try await Task.sleep(for: .milliseconds(10))
		} catch {
			Issue.record("still waiting: \(what)", sourceLocation: sourceLocation)
			throw error
		}
	}
}
