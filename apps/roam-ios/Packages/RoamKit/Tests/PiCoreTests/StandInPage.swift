// A page that runs the bridge's outbox's scripts (BridgeOutbox.swift) as the test says, recording each: the outbox's
// tests and the page model's.

import CoreGraphics

@testable import PiCore

/// A page that runs the outbox's scripts as the test says: each run is recorded as it starts, and ends at once, or,
/// while the page `holds`, when the test ends it.
final class StandInPage: BridgeOutbox.Page {
	/// The messages whose scripts started, in order.
	private(set) var messages: [HostMessage] = []
	/// The origin each script started for.
	private(set) var origins: [Origin] = []
	/// Whether a run waits for the test to end it.
	var holds = false
	/// Whether the runs of the app's `hello` wait for the test to end them, the others running at once.
	var holdsHellos = false
	/// The runs waiting for the test, the oldest first.
	private var waiting: [CheckedContinuation<Void, any Error>] = []

	/// A script's failure, as WebKit throws one.
	private struct Failure: Error {}

	/// The messages whose scripts started, by kind and number: `hello 1`, `values 2`, `pointer 3`, `download 4`, and
	/// a drag's points: `over 10,20`, `over nil`, `drop 10,20`; a route to show: `navigate /`.
	var runs: [String] {
		messages.map { message in
			switch message {
			case .hello(let sequence, _): "hello \(sequence)"
			case .values(let sequence, _): "values \(sequence)"
			case .pointer(let ask, _): "pointer \(ask)"
			case .download(let ask, _): "download \(ask)"
			case .over(let at): "over \(at.map { "\(Int($0.x)),\(Int($0.y))" } ?? "nil")"
			case .drop(let at): "drop \(Int(at.x)),\(Int(at.y))"
			case .navigate(let key): "navigate \(key)"
			}
		}
	}

	func runScript(_ message: HostMessage, origin: Origin) async throws {
		messages.append(message)
		origins.append(origin)
		let isHello = if case .hello = message { true } else { false }
		guard holds || (holdsHellos && isHello) else { return }
		try await withCheckedThrowingContinuation { waiting.append($0) }
	}

	/// Ends the run that waited longest: it ran.
	func finishRun() {
		waiting.removeFirst().resume()
	}

	/// Ends the run that waited longest: it failed.
	func failRun() {
		waiting.removeFirst().resume(throwing: Failure())
	}

	/// Holds no run from now and ends every one still waiting, as run: a test that ends early strands no task.
	func release() {
		holds = false
		holdsHellos = false
		while !waiting.isEmpty { finishRun() }
	}
}
