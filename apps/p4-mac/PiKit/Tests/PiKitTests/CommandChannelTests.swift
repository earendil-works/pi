// The command channel's client (CommandChannel.swift) against a socket the test holds, answering as p4's server does
// (`apps/p4/src/local-socket.ts`): a running Pi gives its page's origin and its owner link; no data directory, no
// socket and a socket nobody listens on are no Pi; a data directory others can reach is not the owner's; a starting Pi,
// a holder that never answers and answers p4 does not give are each told apart; an owner link that is not the Pi's own
// is refused; an answer split over several writes is read whole.
import Darwin
import Foundation
import Testing
@testable import PiKit

/// A running Pi's status, on port 8789.
private let running = #"{"kind":"running","pid":4242,"workers":[],"port":8789,"version":"0.0.1","startedAt":1}"#

/// A starting Pi's status, also its answer to a command while its plugins load.
private let starting = #"{"kind":"starting","pid":4242,"workers":[]}"#

@Suite struct CommandChannelTests {
	@Test func aRunningPiGivesItsOriginAndOwnerLink() async throws {
		let held = try HeldSocket(status: running, command: #"{"kind":"answer","value":"http://127.0.0.1:8789/_p3/owner#token"}"#)
		defer { held.close() }
		let connection = try await CommandChannel(dataDirectory: held.directory).connect()
		#expect(connection.origin == URL(string: "http://127.0.0.1:8789"))
		#expect(connection.ownerLink == URL(string: "http://127.0.0.1:8789/_p3/owner#token"))
		#expect(held.requests == [#"{"kind":"status"}"#, #"{"kind":"command","name":"owner-link"}"#])
	}

	@Test func noDirectoryNoSocketAndNobodyListeningAreNoPi() async throws {
		let missing = URL(filePath: "/tmp/pikit-missing-\(getpid())")
		await #expect(throws: CommandChannelError.noPi) { try await CommandChannel(dataDirectory: missing).connect() }
		let empty = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: empty) }
		await #expect(throws: CommandChannelError.noPi) { try await CommandChannel(dataDirectory: empty).connect() }
		// A socket file a killed server left: nobody listens on it.
		let held = try HeldSocket(status: running, command: running)
		defer { held.close() }
		held.stopListening()
		await #expect(throws: CommandChannelError.noPi) { try await CommandChannel(dataDirectory: held.directory).connect() }
	}

	@Test func aDataDirectoryOthersCanReachIsNotTheOwners() async throws {
		let held = try HeldSocket(status: running, command: running)
		defer { held.close() }
		chmod(held.directory.path(percentEncoded: false), 0o755)
		await #expect(throws: CommandChannelError.notOwners) { try await CommandChannel(dataDirectory: held.directory).connect() }
		#expect(held.requests.isEmpty, "nothing is asked of a socket that may not be the owner's")
	}

	/// Starting is the status's answer, or the owner link's while the plugins load (p4 answers it with the status).
	@Test(arguments: [(starting, running), (running, starting)])
	func aStartingPiIsToldApart(_ status: String, _ command: String) async throws {
		let held = try HeldSocket(status: status, command: command)
		defer { held.close() }
		await #expect(throws: CommandChannelError.starting) { try await CommandChannel(dataDirectory: held.directory).connect() }
	}

	@Test func aHolderThatNeverAnswersIsSilent() throws {
		let held = try HeldSocket(status: nil, command: nil)
		defer { held.close() }
		#expect(throws: CommandChannelError.silent) {
			try CommandChannel.exchange(in: held.directory.path(percentEncoded: false), line: Data("{}\n".utf8), timeout: .milliseconds(200))
		}
	}

	@Test func anOwnerLinkThatIsNotThePisIsRefused() async throws {
		let links = [
			"http://127.0.0.1:9999/_p3/owner#t", "http://example.com:8789/_p3/owner#t", "https://127.0.0.1:8789/_p3/owner#t",
			"http://127.0.0.1:8789/elsewhere#t", "http://127.0.0.1:8789/_p3/owner",
		]
		for link in links {
			let held = try HeldSocket(status: running, command: #"{"kind":"answer","value":"\#(link)"}"#)
			defer { held.close() }
			await #expect(throws: CommandChannelError.unexpected("an owner link that is not the Pi's"), "\(link)") {
				try await CommandChannel(dataDirectory: held.directory).connect()
			}
		}
	}

	@Test func answersP4DoesNotGiveAreUnexpected() async throws {
		let pairs: [(status: String, command: String)] = [
			(running, #"{"kind":"unknown","name":"owner-link"}"#),
			(running, #"{"kind":"failed","error":"Error: the command threw"}"#),
			("not json", running),
			(#"{"kind":"running","port":0}"#, running),
			// A Bool is no port, also where it would read as 1 and the link is on port 1.
			(#"{"kind":"running","port":true}"#, #"{"kind":"answer","value":"http://127.0.0.1:1/_p3/owner#t"}"#),
		]
		for pair in pairs {
			let held = try HeldSocket(status: pair.status, command: pair.command)
			defer { held.close() }
			await #expect("\(pair)") {
				try await CommandChannel(dataDirectory: held.directory).connect()
			} throws: { error in
				if case CommandChannelError.unexpected = error { return true }
				return false
			}
		}
	}

	@Test func anAnswerSplitOverWritesIsReadWhole() throws {
		let long = #"{"kind":"answer","value":"\#(String(repeating: "x", count: 10_000))"}"#
		let held = try HeldSocket(status: long, command: long)
		defer { held.close() }
		let data = try CommandChannel.exchange(in: held.directory.path(percentEncoded: false), line: Data("{}\n".utf8), timeout: .seconds(2))
		#expect(String(decoding: data, as: UTF8.self) == long)
	}
}

/// A fresh private directory under `/tmp`: socket paths must stay short (103 bytes on macOS).
func temporaryDirectory() throws -> URL {
	var template = Array("/tmp/pikit-XXXXXX".utf8CString)
	guard let path = mkdtemp(&template) else { throw POSIXError(.EIO) }
	return URL(filePath: String(cString: path), directoryHint: .isDirectory)
}

/// A socket the test holds at `<directory>/server.sock`, as a p4 server: it reads one line per connection and writes
/// what `answer` gives for it (nothing, keeping the connection open, for `nil`). Each answer goes out in two writes, so
/// the client reads it across chunks.
final class HeldSocket: @unchecked Sendable {
	let directory: URL
	private let fd: Int32
	private let lock = NSLock()
	private var received: [String] = []
	/// The connections it left unanswered (a descriptor closed once only: its number is reused at once).
	private var open: [Int32] = []
	private var listening = true
	private let stopped = DispatchSemaphore(value: 0)

	/// The request lines it read, in order.
	var requests: [String] { lock.withLock { received } }

	/// Answers `status` to a status request and `command` to anything else.
	convenience init(status: String?, command: String?) throws {
		try self.init { request in request == #"{"kind":"status"}"# ? status : command }
	}

	init(answer: @escaping @Sendable (String) -> String?) throws {
		directory = try temporaryDirectory()
		let socket = directory.appending(path: "server.sock").path(percentEncoded: false)
		fd = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
		var address = sockaddr_un()
		address.sun_family = sa_family_t(AF_UNIX)
		withUnsafeMutableBytes(of: &address.sun_path) { buffer in
			let bytes = Array(socket.utf8)
			buffer.copyBytes(from: bytes)
			buffer[bytes.count] = 0
		}
		let bound = withUnsafePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
		}
		guard bound == 0, listen(fd, 8) == 0 else { throw POSIXError(.EADDRINUSE) }
		let fd = fd
		Thread.detachNewThread { [self] in
			// Only this thread closes the listening socket, once it stopped accepting: closed from another thread, its
			// number could be reused by another test's socket before this thread's next accept.
			while lock.withLock({ listening }) {
				var entry = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&entry, 1, 20) > 0 else { continue }
				let client = accept(fd, nil, nil)
				guard client >= 0 else { continue }
				// A client that gave up (the silent case) must not kill the test process with SIGPIPE.
				var noSignal: Int32 = 1
				setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
				var line = Data()
				var byte: UInt8 = 0
				while read(client, &byte, 1) == 1, byte != UInt8(ascii: "\n") { line.append(byte) }
				let request = String(decoding: line, as: UTF8.self)
				lock.withLock { received.append(request) }
				guard let text = answer(request) else {
					lock.withLock { open.append(client) }
					continue
				}
				let bytes = Array((text + "\n").utf8)
				let half = bytes.count / 2
				_ = write(client, bytes, half)
				usleep(20_000)
				_ = bytes[half...].withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
				Darwin.close(client)
			}
			Darwin.close(fd)
			stopped.signal()
		}
	}

	/// Whether a client still waits for an answer it left unanswered (one that gave up closed its end).
	var isWaitedOn: Bool {
		lock.withLock {
			open.contains { fd in
				var byte: UInt8 = 0
				return recv(fd, &byte, 1, MSG_PEEK | MSG_DONTWAIT) < 0 && errno == EWOULDBLOCK
			}
		}
	}

	/// Stops accepting and leaves the socket file behind, as a killed holder does.
	func stopListening() {
		guard lock.withLock({ () -> Bool in defer { listening = false }; return listening }) else { return }
		stopped.wait()
	}

	/// Stops, closes every connection and removes the directory.
	func close() {
		stopListening()
		lock.withLock { open.forEach { Darwin.close($0) } }
		try? FileManager.default.removeItem(at: directory)
	}
}
