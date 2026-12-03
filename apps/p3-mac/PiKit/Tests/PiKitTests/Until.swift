// The tests' wait for something to hold, shared by the window and model tests (Astra, review round 21: two copies).
import Testing

/// Waits up to 10 s until `done` holds, asked again every 10 ms; else fails the test's step with `what`, so its
/// cleanup runs (Astra, review round 20: setup went on after a wait that gave up).
@MainActor
func until(
	_ what: Comment, sourceLocation: SourceLocation = #_sourceLocation, _ done: () async throws -> Bool
) async throws {
	let deadline = ContinuousClock.now + .seconds(10)
	while try await !done() {
		try #require(ContinuousClock.now < deadline, what, sourceLocation: sourceLocation)
		try await Task.sleep(for: .milliseconds(10))
	}
}
