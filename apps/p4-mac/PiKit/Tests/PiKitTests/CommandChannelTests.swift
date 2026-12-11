// The command channel's client (CommandChannel.swift) against a socket the test holds, answering as p4's server does
// (`apps/p4/src/local-socket.ts`): a running Pi gives its page's origin, and an owner link on it, each to its own
// question; a sign-in given up asks for no link; no data directory, no socket and a socket nobody listens on are no Pi;
// a data directory others can reach is not the owner's; a starting Pi, a holder that never answers, and answers p4 does
// not give or refusals are each told apart; an owner link that is not the Pi's own is refused; an answer split over
// several writes is read whole; a socket path longer than `sockaddr_un` holds is reached up to the longest a socket
// address holds, and a longer one refused.
import Darwin
import Foundation
import Testing
@testable import PiKit

/// A running Pi's status, on port 8789.
private let running = #"{"kind":"running","pid":4242,"workers":[],"port":8789,"version":"0.0.1","startedAt":1}"#

/// The origin of the running Pi.
private let pi = URL(string: "http://127.0.0.1:8789")!

/// A starting Pi's status, also its answer to a command while its plugins load.
private let starting = #"{"kind":"starting","pid":4242,"workers":[]}"#

@Suite(.timeLimit(.minutes(1))) struct CommandChannelTests {
	@Test func aRunningPiGivesItsOriginAndOnItsOwnQuestionAnOwnerLink() async throws {
		let held = try HeldSocket(status: running, command: #"{"kind":"answer","value":"http://127.0.0.1:8789/_p4/sign-in/owner/#token"}"#)
		defer { held.close() }
		let channel = CommandChannel(dataDirectory: held.directory)
		let origin = try await channel.origin()
		#expect(origin == URL(string: "http://127.0.0.1:8789"))
		#expect(held.requests == [#"{"kind":"status"}"#], "no link asked for: asking uses up the one before")
		#expect(try await channel.ownerLink(for: origin) == URL(string: "http://127.0.0.1:8789/_p4/sign-in/owner/#token"))
		#expect(held.requests == [#"{"kind":"status"}"#, #"{"kind":"command","name":"owner-link"}"#])
	}

	@Test func aSignInGivenUpAsksForNoLink() async throws {
		let held = try HeldSocket(status: running, command: #"{"kind":"answer","value":"http://127.0.0.1:8789/_p4/sign-in/owner/#token"}"#)
		defer { held.close() }
		let asked = Task {
			withUnsafeCurrentTask { $0?.cancel() }
			return try await CommandChannel(dataDirectory: held.directory).ownerLink(for: URL(string: "http://127.0.0.1:8789")!)
		}
		await #expect(throws: CancellationError.self) { try await asked.value }
		#expect(held.requests.isEmpty)
	}

	@Test func noDirectoryNoSocketAndNobodyListeningAreNoPi() async throws {
		let missing = URL(filePath: "/tmp/pikit-missing-\(getpid())")
		await #expect(throws: CommandChannelError.noPi) { try await CommandChannel(dataDirectory: missing).origin() }
		let empty = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: empty) }
		await #expect(throws: CommandChannelError.noPi) { try await CommandChannel(dataDirectory: empty).origin() }
		// A socket file a killed server left: nobody listens on it.
		let held = try HeldSocket(status: running, command: running)
		defer { held.close() }
		held.stopListening()
		await #expect(throws: CommandChannelError.noPi) { try await CommandChannel(dataDirectory: held.directory).origin() }
	}

	@Test func aDataDirectoryOthersCanReachIsNotTheOwners() async throws {
		let held = try HeldSocket(status: running, command: running)
		defer { held.close() }
		try #require(chmod(held.directory.path(percentEncoded: false), 0o755) == 0)
		await #expect(throws: CommandChannelError.notOwners) { try await CommandChannel(dataDirectory: held.directory).origin() }
		#expect(held.requests.isEmpty, "nothing is asked of a socket that may not be the owner's")
	}

	/// Starting is the status's answer, or the owner link's while the plugins load (p4 answers it with the status).
	@Test func aStartingPiIsToldApart() async throws {
		let held = try HeldSocket(status: starting, command: starting)
		defer { held.close() }
		let channel = CommandChannel(dataDirectory: held.directory)
		await #expect(throws: CommandChannelError.starting) { try await channel.origin() }
		await #expect(throws: CommandChannelError.starting) { try await channel.ownerLink(for: pi) }
	}

	@Test func aHolderThatNeverAnswersIsSilent() async throws {
		let held = try HeldSocket(status: nil, command: nil)
		defer { held.close() }
		await #expect(throws: CommandChannelError.silent) {
			try await CommandChannel.exchange(in: held.directory.path(percentEncoded: false), line: Data("{}\n".utf8), timeout: .milliseconds(200))
		}
	}

	@Test func anOwnerLinkThatIsNotThePisIsRefused() async throws {
		let links = [
			"http://127.0.0.1:9999/_p4/sign-in/owner/#t", "http://example.com:8789/_p4/sign-in/owner/#t",
			"https://127.0.0.1:8789/_p4/sign-in/owner/#t", "http://127.0.0.1:8789/elsewhere#t",
			"http://127.0.0.1:8789/_p4/sign-in/owner/",
		]
		for link in links {
			let held = try HeldSocket(status: running, command: #"{"kind":"answer","value":"\#(link)"}"#)
			defer { held.close() }
			await #expect(throws: CommandChannelError.unexpected("an owner link that is not the Pi's"), "\(link)") {
				try await CommandChannel(dataDirectory: held.directory).ownerLink(for: pi)
			}
		}
	}

	@Test func answersP4DoesNotGiveAndRefusalsAreUnexpected() async throws {
		// A Bool is no port, also where it would read as 1.
		for status in [#"{"kind":"unknown"}"#, "not json", #"{"kind":"running","port":0}"#, #"{"kind":"running","port":true}"#] {
			let held = try HeldSocket(status: status, command: running)
			defer { held.close() }
			await #expect("\(status)") {
				try await CommandChannel(dataDirectory: held.directory).origin()
			} throws: { error in
				if case CommandChannelError.unexpected = error { return true }
				return false
			}
		}
		// `owner-link` throws while its server does not listen yet (p4's `plugins/sign-in/owner.ts`).
		for command in [#"{"kind":"unknown","name":"owner-link"}"#, #"{"kind":"failed","error":"Error: p4: the server does not listen yet"}"#] {
			let held = try HeldSocket(status: running, command: command)
			defer { held.close() }
			await #expect("\(command)") {
				try await CommandChannel(dataDirectory: held.directory).ownerLink(for: pi)
			} throws: { error in
				if case CommandChannelError.unexpected = error { return true }
				return false
			}
		}
	}

	@Test func anAnswerSplitOverWritesIsReadWhole() async throws {
		let long = #"{"kind":"answer","value":"\#(String(repeating: "x", count: 10_000))"}"#
		let held = try HeldSocket(status: long, command: long)
		defer { held.close() }
		let data = try await CommandChannel.exchange(in: held.directory.path(percentEncoded: false), line: Data("{}\n".utf8), timeout: .seconds(2))
		#expect(String(decoding: data, as: UTF8.self) == long)
	}

	/// A Pi's data directory in `~/Library/Application Support/Pi/Pis` can give its socket a path longer than
	/// `sockaddr_un` holds (103 bytes and its NUL): the channel connects to the path itself up to 252 bytes, the longest
	/// a socket address holds, and refuses a longer one without asking. The test's Pi binds through a short link to its
	/// directory, as p4 does (`packages/env/docs/paths.md`).
	@Test(arguments: [
		(104, nil), (252, nil), (253, "the socket path is 253 bytes, longer than the 252 a socket address holds"),
	] as [(Int, String?)])
	func aLongSocketPathIsReachedUpToTheLongestAnAddressHolds(bytes: Int, refusal: String?) async throws {
		let parent = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: parent) }
		let name = String(repeating: "p", count: bytes - parent.path(percentEncoded: false).utf8.count - "/server.sock".utf8.count)
		let real = parent.appending(path: name, directoryHint: .isDirectory)
		try #require(real.appending(path: "server.sock").path(percentEncoded: false).utf8.count == bytes)
		let link = parent.appending(path: "link", directoryHint: .isDirectory)
		try #require(mkdir(real.path(percentEncoded: false), 0o700) == 0)
		try FileManager.default.createSymbolicLink(at: link, withDestinationURL: real)
		let held = try HeldSocket(status: running, command: running, in: real, boundThrough: link)
		defer { held.close() }
		if let refusal {
			await #expect(throws: CommandChannelError.unexpected(refusal)) { try await CommandChannel(dataDirectory: real).origin() }
			#expect(held.requests.isEmpty)
		} else {
			#expect(try await CommandChannel(dataDirectory: real).origin() == pi)
			#expect(held.requests == [#"{"kind":"status"}"#])
		}
	}
}

/// A fresh private directory under `/tmp`: socket paths must stay short (103 bytes on macOS).
func temporaryDirectory() throws -> URL {
	var template = Array("/tmp/pikit-XXXXXX".utf8CString)
	guard let path = mkdtemp(&template) else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
	return URL(filePath: String(cString: path), directoryHint: .isDirectory)
}

/// A socket the test holds at `<directory>/server.sock`, as a p4 server: it reads one line per connection and writes
/// what `answer` gives for it (nothing, keeping the connection open, for `nil`). Each answer goes out in two writes, so
/// the client reads it across chunks. `directory` is a fresh one under `/tmp`, or one the test made, then bound through
/// a link to it whose socket path `sockaddr_un` holds. A request read at the moment of a stop is dropped, as a killed
/// holder drops it.
final class HeldSocket: @unchecked Sendable {
	let directory: URL
	private let lock = NSLock()
	private var received: [String] = []
	/// The connections it left unanswered (a descriptor closed once only: its number is reused at once).
	private var open: [Int32] = []
	private var listening = true
	/// The connection the listener serves (reads its request, writes its answer), which a stop shuts down to end a
	/// blocked read or write: registered until it is closed or left unanswered, under the lock, so a stop never shuts
	/// down a descriptor number already reused.
	private var serving: Int32?
	private let stopped = DispatchSemaphore(value: 0)

	/// The request lines it read, in order.
	var requests: [String] { lock.withLock { received } }

	/// Answers `status` to a status request and `command` to anything else.
	convenience init(status: String?, command: String?, in directory: URL? = nil, boundThrough link: URL? = nil) throws {
		try self.init(in: directory, boundThrough: link) { request in request == #"{"kind":"status"}"# ? status : command }
	}

	init(in directory: URL? = nil, boundThrough link: URL? = nil, answer: @escaping @Sendable (String) -> String?) throws {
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
			while lock.withLock({ listening }) {
				var entry = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&entry, 1, 20) > 0 else { continue }
				let client = accept(fd, nil, nil)
				guard client >= 0 else { continue }
				guard lock.withLock({ () -> Bool in
					if listening { serving = client }
					return listening
				}) else {
					Darwin.close(client)
					break
				}
				// A client that gave up (the silent case) must not kill the test process with SIGPIPE.
				var noSignal: Int32 = 1
				setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
				var line = Data()
				var byte: UInt8 = 0
				while read(client, &byte, 1) == 1, byte != UInt8(ascii: "\n") { line.append(byte) }
				// A stop shut the connection down: the request read is dropped.
				guard lock.withLock({ () -> Bool in
					if !listening {
						serving = nil
						Darwin.close(client)
					}
					return listening
				}) else { break }
				let request = String(decoding: line, as: UTF8.self)
				lock.withLock { received.append(request) }
				guard let text = answer(request) else {
					lock.withLock {
						open.append(client)
						serving = nil
					}
					continue
				}
				let bytes = Array((text + "\n").utf8)
				let half = bytes.count / 2
				_ = write(client, bytes, half)
				usleep(20_000)
				_ = bytes[half...].withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
				lock.withLock {
					serving = nil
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
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
		}
		guard bound == 0, listen(fd, 8) == 0 else {
			let code = POSIXErrorCode(rawValue: errno) ?? .EIO
			Darwin.close(fd)
			throw POSIXError(code)
		}
		return fd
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

	/// Stops accepting and leaves the socket file behind, as a killed holder does; a connection being served is shut down
	/// (its client sends no line, or reads no answer).
	func stopListening() {
		guard lock.withLock({ () -> Bool in
			defer { listening = false }
			if let serving { shutdown(serving, SHUT_RDWR) }
			return listening
		}) else { return }
		// A wait that blocks a thread has a deadline of its own (README, "How the tests are written").
		if stopped.wait(timeout: .now() + 10) == .timedOut { Issue.record("the held socket's listener did not stop") }
	}

	/// Stops, closes every connection and removes the directory.
	func close() {
		stopListening()
		lock.withLock { open.forEach { Darwin.close($0) } }
		try? FileManager.default.removeItem(at: directory)
	}
}
