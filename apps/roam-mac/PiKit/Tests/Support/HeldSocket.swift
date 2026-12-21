// `HeldSocket`, a socket the test holds as a Pi Roam server holds its command channel, bound in a fresh private folder
// or in one the test gives, through a link to it: CommandChannelTests, LocalSocketTests, LocalPiTests and the stand-in
// Pi (TestPi.swift) answer the app through it. And `temporaryDirectory()`, the fresh private folder under `/tmp` it and
// the tests make.

import Darwin
import Foundation
import Synchronization
import Testing

/// A fresh private directory under `/tmp`: socket paths must stay short (103 bytes on macOS).
func temporaryDirectory() throws -> URL {
	var template = Array("/tmp/pikit-XXXXXX".utf8CString)
	guard let path = mkdtemp(&template) else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
	return URL(filePath: String(cString: path), directoryHint: .isDirectory)
}

/// A socket the test holds at `<directory>/server.sock`, as a Pi Roam server: it reads one line per connection and
/// writes what `answer` gives for it (nothing, keeping the connection open, for `nil`).
///
/// `directory` is a fresh one under `/tmp`, or one the test made, then bound through a link to it whose socket path
/// `sockaddr_un` holds. A request read at the moment of a stop is dropped, as a killed holder drops it.
final class HeldSocket: Sendable {
	let directory: URL
	private let state = Mutex(State())
	private let stopped = DispatchSemaphore(value: 0)

	/// What the listener and the test share.
	private struct State {
		var received: [String] = []
		/// The connections it left unanswered (a descriptor closed once only: its number is reused at once).
		var open: [Int32] = []
		var listening = true
		/// The connection the listener serves (reads its request, writes its answer), which a stop shuts down to end a
		/// blocked read or write: registered until it is closed or left unanswered, under the lock, so a stop never
		/// shuts down a descriptor number already reused.
		var serving: Int32?
	}

	/// The request lines it read, in order.
	var requests: [String] { state.withLock { $0.received } }

	/// Answers `status` to a status request and `command` to anything else.
	convenience init(status: String?, command: String?, in directory: URL? = nil, boundThrough link: URL? = nil) throws
	{
		try self.init(in: directory, boundThrough: link) { request in
			request == #"{"kind":"status"}"# ? status : command
		}
	}

	init(in directory: URL? = nil, boundThrough link: URL? = nil, answer: @escaping @Sendable (String) -> String?)
		throws
	{
		self.directory = try directory ?? temporaryDirectory()
		let fd: Int32
		do {
			fd = try Self.listening(
				at: (link ?? self.directory).appending(path: "server.sock").path(percentEncoded: false))
		} catch {
			// The folder it made goes with it; one the test gave stays the test's.
			if directory == nil { try? FileManager.default.removeItem(at: self.directory) }
			throw error
		}
		Thread.detachNewThread { [self] in
			// Only this thread closes the listening socket, once it stopped accepting: closed from another thread, its
			// number could be reused by another test's socket before this thread's next accept.
			while state.withLock({ $0.listening }) {
				var entry = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&entry, 1, 20) > 0 else { continue }
				let client = accept(fd, nil, nil)
				guard client >= 0 else { continue }
				guard
					state.withLock({ state -> Bool in
						if state.listening { state.serving = client }
						return state.listening
					})
				else {
					Darwin.close(client)
					break
				}
				// A client that gave up (the silent case) must not kill the test process with SIGPIPE.
				var noSignal: Int32 = 1
				setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
				var line = Data()
				var byte: UInt8 = 0
				var whole = false
				while read(client, &byte, 1) == 1 {
					whole = byte == UInt8(ascii: "\n")
					if whole { break }
					line.append(byte)
				}
				// A stop shut the connection down: the request read is dropped. A client that closed before its line
				// ended sent no request.
				guard
					state.withLock({ state -> Bool in
						if !state.listening || !whole {
							state.serving = nil
							Darwin.close(client)
						}
						return state.listening
					})
				else { break }
				guard whole else { continue }
				let request = String(decoding: line, as: UTF8.self)
				state.withLock { $0.received.append(request) }
				guard let text = answer(request) else {
					state.withLock { state in
						state.open.append(client)
						state.serving = nil
					}
					continue
				}
				let bytes = Array((text + "\n").utf8)
				_ = write(client, bytes, bytes.count)
				state.withLock { state in
					state.serving = nil
					Darwin.close(client)
				}
			}
			Darwin.close(fd)
			stopped.signal()
		}
	}

	/// A Unix socket listening at `path`; nothing left open when it fails.
	private static func listening(at path: String) throws -> Int32 {
		let fd = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
		guard fd >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
		var address = sockaddr_un()
		address.sun_family = sa_family_t(AF_UNIX)
		withUnsafeMutableBytes(of: &address.sun_path) { buffer in
			let bytes = Array(path.utf8)
			buffer.copyBytes(from: bytes)
			buffer[bytes.count] = 0
		}
		let bound = withUnsafePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
				bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
			}
		}
		// The longest queue Darwin gives (`SOMAXCONN`, 128; Node asks Pi Roam's server 511, which the kernel caps): a
		// connection past a full queue is refused at once.
		guard bound == 0, listen(fd, SOMAXCONN) == 0 else {
			let code = POSIXErrorCode(rawValue: errno) ?? .EIO
			Darwin.close(fd)
			throw POSIXError(code)
		}
		return fd
	}

	/// Stops accepting and leaves the socket file behind, as a killed holder does; a connection being served is shut
	/// down (its client sends no line, or reads no answer).
	func stopListening() {
		guard
			state.withLock({ state -> Bool in
				defer { state.listening = false }
				if let serving = state.serving { shutdown(serving, SHUT_RDWR) }
				return state.listening
			})
		else { return }
		// A wait that blocks a thread has a deadline of its own (README, "How the tests are written").
		if stopped.wait(timeout: .now() + 10) == .timedOut { Issue.record("the held socket's listener did not stop") }
	}

	/// Stops, closes every connection and removes the directory; again, it does nothing.
	func close() {
		stopListening()
		state.withLock { state in
			for fd in state.open { Darwin.close(fd) }
			state.open = []
		}
		try? FileManager.default.removeItem(at: directory)
	}
}
