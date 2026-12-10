// The running p4's command channel: the socket in its data directory (`<data directory>/server.sock`), which only the
// owner's OS user can reach (p4's `apps/p4/src/local-socket.ts`). One JSON line each way per connection. The app asks
// it two things, each one step of the window's sign-in (WindowState.swift): whether the Pi runs and on which port
// (`status`: the effect `ask`), and a fresh one-time owner link (the sign-in plugin's command `owner-link`: the effect
// `redeem`), which the app redeems to sign the Pi's data store in as the owner (PageSignIn.swift). The start's model
// asks it too, at launch and at the person's Start Pi, before it starts a Pi (LocalPi.swift).
//
// The answer decides which origin the window trusts, so the app first makes sure the socket is the owner's, as p4 does
// with its data directory (`apps/p4/src/files.ts`): the directory is this user's and private (no access for group or
// others), and the process that accepted the connection runs as this user (`getpeereid`).
import Darwin
import Foundation

/// Why the channel gave no answer the app can use.
enum CommandChannelError: Error, Equatable {
	/// Nobody holds the socket: no Pi runs on this data directory.
	case noPi
	/// The Pi is starting: it has no port yet, or its plugins (the owner link's among them) are not loaded yet.
	case starting
	/// The holder did not answer in time.
	case silent
	/// The data directory or the process holding its socket is not this user's alone.
	case notOwners
	/// An answer the app cannot use: one p4 does not give, or a refusal (`failed`: the command threw, as `owner-link`
	/// does while its server does not listen yet).
	case unexpected(String)
}

/// The command channel of the Pi in a data directory.
struct CommandChannel {
	let dataDirectory: URL

	/// How long one question may take, connecting included: as long as `p4` gives its server (`ASK_MS`).
	static let timeout = Duration.seconds(5)

	/// Asks whether the Pi runs, and gives the origin of its page: `http://127.0.0.1:<port>`.
	func origin() async throws -> URL {
		let status = try await ask(#"{"kind":"status"}"#)
		guard let kind = status["kind"] as? String else { throw CommandChannelError.unexpected("status without kind") }
		if kind == "starting" { throw CommandChannelError.starting }
		guard kind == "running", let port = Self.integer(status["port"]), (1...65535).contains(port) else {
			throw CommandChannelError.unexpected("status \(kind)")
		}
		return URL(string: "http://127.0.0.1:\(port)")!
	}

	/// Asks for a fresh owner link of the Pi at `origin` (as `origin()` gave it), which uses up the one before: the
	/// link's page on that origin, with its token in the fragment.
	func ownerLink(for origin: URL) async throws -> URL {
		// Asking for a link uses up the one before: a sign-in given up meanwhile (a window closed) asks for none.
		try Task.checkCancellation()
		let answer = try await ask(#"{"kind":"command","name":"owner-link"}"#)
		// A command asked while the Pi's plugins load is answered with its status again (p4's `server.ts`).
		if answer["kind"] as? String == "starting" { throw CommandChannelError.starting }
		guard answer["kind"] as? String == "answer", let text = answer["value"] as? String, let link = URL(string: text) else {
			throw CommandChannelError.unexpected("owner-link answered \(answer["kind"] ?? "nothing")")
		}
		// The owner link's page on the Pi's own origin, with its token: the app redeems it there, from the Pi's
		// document, and nowhere else.
		guard link.scheme == "http", link.host() == "127.0.0.1", link.port == origin.port,
			link.path() == "/_p4/sign-in/owner/", link.fragment()?.isEmpty == false
		else { throw CommandChannelError.unexpected("an owner link that is not the Pi's") }
		return link
	}

	/// Sends `request` (one JSON object) as one line and reads one JSON object back, off the main thread.
	private func ask(_ request: String) async throws -> [String: Any] {
		let directory = dataDirectory.path(percentEncoded: false)
		let line = Data("\(request)\n".utf8)
		let data = try await Task.detached { try Self.exchange(in: directory, line: line, timeout: Self.timeout) }.value
		// A trust boundary: the answer of a process of this user's, checked by `exchange`.
		guard let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
			throw CommandChannelError.unexpected("no JSON object")
		}
		return answer
	}

	/// An integer from JSON: a number, never a Bool (which `NSNumber` would turn into 1).
	private static func integer(_ value: Any?) -> Int? {
		guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
		return Int(exactly: number.doubleValue)
	}

	/**
	 One exchange on the socket of the data directory `directory`, once it is shown to be this user's: writes `line`,
	 reads up to the first newline, all within `timeout` from the start.
	 */
	static func exchange(in directory: String, line: Data, timeout: Duration) throws -> Data {
		let deadline = ContinuousClock.now + timeout
		try checkOwnersDirectory(directory)
		let fd = try connected(to: directory + "/server.sock")
		defer { close(fd) }
		var peer = uid_t(), group = gid_t()
		guard getpeereid(fd, &peer, &group) == 0, peer == getuid() else { throw CommandChannelError.notOwners }
		try line.withUnsafeBytes { buffer in
			var sent = 0
			while sent < buffer.count {
				try wait(fd, for: Int16(POLLOUT), until: deadline)
				let n = write(fd, buffer.baseAddress! + sent, buffer.count - sent)
				guard n > 0 else { throw CommandChannelError.noPi }
				sent += n
			}
		}
		var answer = Data()
		var chunk = [UInt8](repeating: 0, count: 4096)
		while true {
			try wait(fd, for: Int16(POLLIN), until: deadline)
			let n = read(fd, &chunk, chunk.count)
			// The holder went away before it answered.
			guard n > 0 else { throw CommandChannelError.noPi }
			let end = chunk[0..<n].firstIndex(of: UInt8(ascii: "\n"))
			answer.append(contentsOf: chunk[0..<(end ?? n)])
			if answer.count > 1 << 20 { throw CommandChannelError.unexpected("an answer over 1 MiB") }
			if end != nil { return answer }
		}
	}

	/// Throws `notOwners` unless `directory` is this user's and private; `noPi` when it does not exist.
	private static func checkOwnersDirectory(_ directory: String) throws {
		var info = stat()
		guard stat(directory, &info) == 0 else { throw CommandChannelError.noPi }
		guard info.st_uid == getuid(), info.st_mode & 0o077 == 0 else { throw CommandChannelError.notOwners }
	}

	/// A socket connected to the Unix socket at `path`.
	private static func connected(to path: String) throws -> Int32 {
		let fd = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
		guard fd >= 0 else { throw CommandChannelError.unexpected("socket: \(errno)") }
		var address = sockaddr_un()
		address.sun_family = sa_family_t(AF_UNIX)
		let bytes = Array(path.utf8)
		guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else {
			close(fd)
			throw CommandChannelError.unexpected("the socket path is too long")
		}
		withUnsafeMutableBytes(of: &address.sun_path) { buffer in
			buffer.copyBytes(from: bytes)
			buffer[bytes.count] = 0
		}
		let result = withUnsafePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
				Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
			}
		}
		guard result == 0 else {
			let error = errno
			close(fd)
			// As p4 reads them: no file, a file nobody listens on, or no socket there.
			if [ENOENT, ECONNREFUSED, ENOTSOCK].contains(error) { throw CommandChannelError.noPi }
			throw CommandChannelError.unexpected("connect: \(error)")
		}
		var noSignal: Int32 = 1
		setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
		return fd
	}

	/// Waits until `fd` is ready for `events`, or throws `silent` once `deadline` passed.
	private static func wait(_ fd: Int32, for events: Int16, until deadline: ContinuousClock.Instant) throws {
		var entry = pollfd(fd: fd, events: events, revents: 0)
		while true {
			let left = deadline - ContinuousClock.now
			guard left > .zero else { throw CommandChannelError.silent }
			let ready = poll(&entry, 1, Int32(left / .milliseconds(1)))
			if ready > 0 { return }
			if ready < 0, errno != EINTR { throw CommandChannelError.unexpected("poll: \(errno)") }
		}
	}
}
