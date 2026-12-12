// A stand-in of dl.earendil.com on the loopback for the tests of the publishing scripts (ChannelTests): it answers a
// GET of a path the test set with that answer, and any other with dl's 404.

import Darwin
import Foundation
import Synchronization

@testable import PiKit

/// A stand-in of dl on a free port of 127.0.0.1, serving one request at a time until it is stopped.
final class StandInDl: Sendable {
	/// Where it listens, `http://127.0.0.1:<port>`.
	let origin: String
	private let answers = Mutex<[String: Answer]>([:])
	private let serving = Mutex(true)
	/// Set once the listener stopped and its socket is closed.
	private let ended = Latch<Void>()

	/// An answer: its status and its body.
	struct Answer: Sendable {
		let status: Int
		let body: Data
	}

	init() throws {
		let (fd, port) = try TestPi.listening()
		origin = "http://127.0.0.1:\(port)"
		Thread.detachNewThread { [self] in
			while serving.withLock({ $0 }) {
				var entry = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&entry, 1, 20) > 0 else { continue }
				let client = accept(fd, nil, nil)
				guard client >= 0 else { continue }
				answer(client)
			}
			close(fd)
			ended.set(())
		}
	}

	/// Has it answer a GET of `path` (no query) with `status` and `body`.
	func answer(_ path: String, status: Int, body: String) {
		answers.withLock { $0[path] = Answer(status: status, body: Data(body.utf8)) }
	}

	/// Stops it; returns once its port is closed.
	func stop() async {
		serving.withLock { $0 = false }
		_ = await ended.value(within: nil)
	}

	/// Reads one request from `client`, writes its answer and closes the connection.
	private func answer(_ client: Int32) {
		defer { close(client) }
		var noSignal: Int32 = 1
		setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
		var request = Data()
		var byte: UInt8 = 0
		while !request.suffix(4).elementsEqual("\r\n\r\n".utf8) {
			guard read(client, &byte, 1) == 1 else { return }
			request.append(byte)
		}
		// `GET /path?query HTTP/1.1`: the path without its query.
		let target = String(decoding: request, as: UTF8.self).split(separator: " ").dropFirst().first ?? ""
		let path = String(target.prefix { $0 != "?" })
		let found = answers.withLock { $0[path] } ?? Answer(status: 404, body: Data(#"{"error": "Not found"}"#.utf8))
		let head =
			"HTTP/1.1 \(found.status) Stand-in\r\ncontent-length: \(found.body.count)\r\nconnection: close\r\n\r\n"
		let response = Data(head.utf8) + found.body
		_ = response.withUnsafeBytes { write(client, $0.baseAddress, $0.count) }
	}
}
