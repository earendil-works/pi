import Darwin
import Foundation
import Synchronization

/// One exchange on the Unix socket of a Pi's data directory, once the socket is shown to be the owner's.
///
/// The socket is `<data directory>/server.sock`. The answer decides which origin the window trusts
/// (CommandChannel.swift), so the socket is the owner's as Pi Roam's data directory is (`apps/roam/src/files.ts`): the
/// directory is this user's and private (no access for group or others), and the process that accepted the connection
/// runs as this user (`getpeereid`).
enum LocalSocket {
	/// Writes `line` to the socket of the data directory `directory` and reads up to the first newline, within `timeout`
	/// from the call.
	///
	/// The socket's I/O blocks a thread for up to `timeout`: it runs on a Dispatch queue, never on a thread of Swift's
	/// cooperative pool (one per core), which the caller's task leaves free while it waits. The deadline is taken at the
	/// call, so the wait for a thread of the queue counts against it. Before each write the worker checks the deadline
	/// and whether the caller's task was cancelled, and sends nothing after either: a request can use something up (an
	/// owner link uses up the one before), and one sent late, or for a window closed meanwhile, has no one to read its
	/// answer. Neither interrupts a blocking `stat` or `connect`, nor a write already started.
	///
	/// - Throws: `CommandChannelError`: `noPi` when nobody holds the socket, `notOwners`, `silent` past `timeout`;
	///   `CancellationError` for a task cancelled before its request went out.
	static func exchange(in directory: String, line: Data, timeout: Duration) async throws -> Data {
		let deadline = ContinuousClock.now + timeout
		let cancellation = Cancellation()
		// The worker alone resumes the continuation: a cancellation only tells it to send nothing.
		return try await withTaskCancellationHandler {
			try await withCheckedThrowingContinuation { continuation in
				DispatchQueue.global(qos: .userInitiated).async {
					continuation.resume(
						with: Result {
							try blockingExchange(in: directory, line: line, until: deadline, unless: cancellation)
						})
				}
			}
		} onCancel: {
			cancellation.cancel()
		}
	}

	/// Whether the caller's task was cancelled, as its worker on the queue reads it.
	private final class Cancellation: Sendable {
		private let cancelled = Mutex(false)

		/// Tells the worker its task was cancelled.
		func cancel() {
			cancelled.withLock { $0 = true }
		}

		/// Throws `CancellationError` once the task was cancelled.
		func check() throws {
			if cancelled.withLock({ $0 }) { throw CancellationError() }
		}
	}

	/// The exchange itself, which blocks its thread.
	private static func blockingExchange(
		in directory: String, line: Data, until deadline: ContinuousClock.Instant, unless cancellation: Cancellation
	) throws -> Data {
		try checkOwnersDirectory(directory)
		// Joined as a URL: a directory's path may end with a slash, and a socket's path has no byte to spare for two.
		let socket = URL(filePath: directory, directoryHint: .isDirectory).appending(path: "server.sock")
		let fd = try connected(to: socket.path(percentEncoded: false))
		defer { close(fd) }
		var peer = uid_t()
		var group = gid_t()
		guard getpeereid(fd, &peer, &group) == 0, peer == getuid() else { throw CommandChannelError.notOwners }
		try line.withUnsafeBytes { buffer in
			var sent = 0
			while sent < buffer.count {
				try wait(fd, for: Int16(POLLOUT), until: deadline)
				// Checked after the wait too, which can report ready past the deadline: no request goes out late.
				guard ContinuousClock.now < deadline else { throw CommandChannelError.silent }
				try cancellation.check()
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

	/// A socket connected to the Unix socket at `path`, which may be longer than the `sun_path` of `sockaddr_un` (up to
	/// `longestSocketPath` bytes).
	private static func connected(to path: String) throws -> Int32 {
		let address = try socketAddress(path)
		let fd = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
		guard fd >= 0 else { throw CommandChannelError.unexpected("socket: \(errno)") }
		let result = address.withUnsafeBytes { buffer in
			Darwin.connect(fd, buffer.baseAddress!.assumingMemoryBound(to: sockaddr.self), socklen_t(buffer.count))
		}
		guard result == 0 else {
			let error = errno
			close(fd)
			// As Pi Roam reads them: no file, a file nobody listens on, or no socket there.
			if [ENOENT, ECONNREFUSED, ENOTSOCK].contains(error) { throw CommandChannelError.noPi }
			throw CommandChannelError.unexpected("connect: \(error)")
		}
		var noSignal: Int32 = 1
		setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
		return fd
	}

	/// Where `sun_path` starts in a Unix socket's address: after `sun_len` and `sun_family`.
	private static let pathOffset = MemoryLayout<sockaddr_un>.offset(of: \.sun_path)!

	/// The longest socket path `connected` takes, in bytes: a Unix socket's address is at most `SOCK_MAXADDRLEN` (255)
	/// bytes, its path's terminating NUL included.
	private static let longestSocketPath = Int(SOCK_MAXADDRLEN) - pathOffset - 1

	/// The Unix socket address of `path`, as long as its path needs: `sockaddr_un`'s `sun_path` holds 103 bytes, and a
	/// Pi's data directory in `~/Library/Application Support/Pi/pis` (the dev app's `Pi Dev`) can be longer
	/// (`packages/env/docs/paths.md`, "Short links for long socket paths").
	///
	/// Darwin takes a larger address up to `SOCK_MAXADDRLEN` bytes, its length in `sun_len` and the call's length
	/// alike. The NUL is part of the length: the kernel copies the path as a C string.
	private static func socketAddress(_ path: String) throws -> [UInt8] {
		let bytes = Array(path.utf8)
		guard bytes.count <= longestSocketPath else {
			throw CommandChannelError.unexpected(
				"the socket path is \(bytes.count) bytes, longer than the \(longestSocketPath) a socket address holds")
		}
		var address = [UInt8](repeating: 0, count: pathOffset + bytes.count + 1)
		address[0] = UInt8(address.count)  // sun_len
		address[1] = UInt8(AF_UNIX)  // sun_family
		address.replaceSubrange(pathOffset..<pathOffset + bytes.count, with: bytes)
		return address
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
