// A stand-in of dl.earendil.com on the loopback for the publishing scripts' tests (ChannelTests): it answers a GET of a
// path the test set with that answer, and any other with dl's 404.

import Foundation
import Synchronization

/// A stand-in of dl on a free port of 127.0.0.1 (Loopback), until it is stopped.
final class StandInDl: Sendable {
	/// Where it listens, `http://127.0.0.1:<port>`.
	let origin: String
	private let answers = Mutex<[String: Answer]>([:])
	private let serving = Mutex(true)

	/// An answer: its status and its body.
	private struct Answer {
		let status: Int
		let body: Data
	}

	init() throws {
		let (fd, port) = try Loopback.listening()
		origin = "http://127.0.0.1:\(port)"
		Loopback.accept(
			on: fd, while: { [self] in serving.withLock { $0 } },
			serve: { [self] head, client in
				// `GET /path?query HTTP/1.1`: the path without its query.
				let target = head.split(separator: " ").dropFirst().first ?? ""
				let found =
					answers.withLock { $0[String(target.prefix { $0 != "?" })] }
					?? Answer(status: 404, body: Data(#"{"error": "Not found"}"#.utf8))
				let answer = "HTTP/1.1 \(found.status) Stand-in\r\ncontent-length: \(found.body.count)\r\n\r\n"
				Loopback.write(Data(answer.utf8) + found.body, to: client)
			})
	}

	/// Has it answer a GET of `path` (no query) with `status` and `body`.
	func answer(_ path: String, status: Int, body: String) {
		answers.withLock { $0[path] = Answer(status: status, body: Data(body.utf8)) }
	}

	/// Stops it: it accepts no more connections, and its socket closes within 20 ms.
	func stop() {
		serving.withLock { $0 = false }
	}
}
