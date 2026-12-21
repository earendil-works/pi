// A stand-in HTTP server that records the requests it answers.

import Foundation
import Synchronization

/// A server on 127.0.0.1 (Loopback) that records each request's head and body and answers with `answer` until `close`.
final class RecordingServer: Sendable {
	let port: Int
	private let state = Mutex(State())

	/// What its threads and the test share.
	private struct State {
		var received: [String] = []
		var serving = true
	}

	/// The requests so far, each its head and body.
	var requests: [String] { state.withLock { $0.received } }

	init(_ answer: @escaping @Sendable (String) -> String) throws {
		let fd: Int32
		(fd, port) = try Loopback.listening()
		Loopback.accept(
			on: fd, while: { [self] in state.withLock { $0.serving } },
			serve: { [self] head, client in
				let text = head + String(decoding: Loopback.body(after: head, from: client) ?? Data(), as: UTF8.self)
				state.withLock { $0.received.append(text) }
				Loopback.write(Data(answer(text).utf8), to: client)
			})
	}

	/// Asks the listener to stop: it accepts no more connections once it sees that.
	func close() {
		state.withLock { $0.serving = false }
	}
}
