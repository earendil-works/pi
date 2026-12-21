// One exchange on a Pi's socket (LocalSocket.swift) against a socket the test holds (HeldSocket).

import Darwin
import Foundation
import Testing

@testable import PiKit

/// What the held socket answers.
private let answer = #"{"kind":"answer"}"#

@Suite(.timeLimit(.minutes(1))) struct LocalSocketTests {
	/// A data directory where no Pi holds the socket.
	enum NoPi: CaseIterable {
		case noDirectory, noSocket, nobodyListening, aFileThatIsNoSocket
	}

	@Test(arguments: NoPi.allCases)
	func `A data directory without a Pi holding its socket is no Pi`(_ setup: NoPi) async throws {
		let directory: URL
		var cleanup: () -> Void = {}
		defer { cleanup() }
		switch setup {
		case .noDirectory:
			directory = URL(filePath: "/tmp/pikit-missing-\(UUID().uuidString)")
		case .noSocket, .aFileThatIsNoSocket:
			let made = try temporaryDirectory()
			cleanup = { try? FileManager.default.removeItem(at: made) }
			if setup == .aFileThatIsNoSocket { try Data().write(to: made.appending(path: "server.sock")) }
			directory = made
		case .nobodyListening:
			// A socket file a killed server left.
			let held = try HeldSocket(status: answer, command: answer)
			cleanup = held.close
			held.stopListening()
			directory = held.directory
		}
		await #expect(throws: CommandChannelError.noPi) { try await exchange(in: directory) }
	}

	@Test func `A data directory others can reach is not the owner's`() async throws {
		let held = try HeldSocket(status: answer, command: answer)
		defer { held.close() }
		try #require(chmod(held.directory.path(percentEncoded: false), 0o755) == 0)
		await #expect(throws: CommandChannelError.notOwners) { try await exchange(in: held.directory) }
		#expect(held.requests.isEmpty, "nothing is asked of a socket that may not be the owner's")
	}

	@Test func `A holder that never answers is silent`() async throws {
		let held = try HeldSocket(status: nil, command: nil)
		defer { held.close() }
		await #expect(throws: CommandChannelError.silent) {
			try await exchange(in: held.directory, timeout: .milliseconds(200))
		}
	}

	/// Longer than one read (4 KiB).
	@Test func `An answer longer than one read is read whole`() async throws {
		let long = #"{"kind":"answer","value":"\#(String(repeating: "x", count: 10_000))"}"#
		let held = try HeldSocket(status: long, command: long)
		defer { held.close() }
		#expect(String(decoding: try await exchange(in: held.directory), as: UTF8.self) == long)
	}

	@Test func `An answer over 1 MiB is unexpected`() async throws {
		let long = #"{"kind":"answer","value":"\#(String(repeating: "x", count: 2 << 20))"}"#
		let held = try HeldSocket(status: long, command: long)
		defer { held.close() }
		await #expect(throws: CommandChannelError.unexpected("an answer over 1 MiB")) {
			try await exchange(in: held.directory)
		}
	}

	/// A Pi's data directory in `~/Library/Application Support/Pi/pis` can give its socket a path longer than
	/// `sockaddr_un` holds (103 bytes and its NUL): the exchange connects to the path itself up to 252 bytes, the
	/// longest a socket address holds, and refuses a longer one without asking.
	///
	/// The test's Pi binds through a short link to its directory, as Pi Roam does (`packages/env/docs/paths.md`).
	@Test(
		arguments: [
			(104, nil), (252, nil), (253, "the socket path is 253 bytes, longer than the 252 a socket address holds"),
		] as [(Int, String?)])
	func `A long socket path is reached up to the longest an address holds`(bytes: Int, refusal: String?) async throws {
		let parent = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: parent) }
		let name = String(
			repeating: "p", count: bytes - parent.path(percentEncoded: false).utf8.count - "/server.sock".utf8.count)
		let real = parent.appending(path: name, directoryHint: .isDirectory)
		try #require(real.appending(path: "server.sock").path(percentEncoded: false).utf8.count == bytes)
		let link = parent.appending(path: "link", directoryHint: .isDirectory)
		try #require(mkdir(real.path(percentEncoded: false), 0o700) == 0)
		try FileManager.default.createSymbolicLink(at: link, withDestinationURL: real)
		let held = try HeldSocket(status: answer, command: answer, in: real, boundThrough: link)
		defer { held.close() }
		if let refusal {
			await #expect(throws: CommandChannelError.unexpected(refusal)) { try await exchange(in: real) }
			#expect(held.requests.isEmpty)
		} else {
			#expect(String(decoding: try await exchange(in: real), as: UTF8.self) == answer)
			#expect(held.requests == ["{}"])
		}
	}

	@Test func `Exchanges waiting for their answers hold no thread of Swift's cooperative pool`() async throws {
		let held = try HeldSocket(status: nil, command: nil)
		defer { held.close() }
		// One more than the pool has threads (one per core): were each to block one, the last would not start until
		// another timed out. It relies on Dispatch adding a thread past the core count for work blocked in `poll`.
		let count = ProcessInfo.processInfo.activeProcessorCount + 1
		let exchanges = (0..<count).map { _ in
			Task { try await exchange(in: held.directory, timeout: .seconds(30)) }
		}
		try await until("every exchange waits for its answer") { held.requests.count == count }
		held.close()
		for exchange in exchanges {
			await #expect(throws: CommandChannelError.noPi, "ended by the close, not timed out") {
				try await exchange.value
			}
		}
	}

	/// The exchange of `{}` with the socket in `directory`.
	private func exchange(in directory: URL, timeout: Duration = .seconds(2)) async throws -> Data {
		try await LocalSocket.exchange(
			in: directory.path(percentEncoded: false), line: Data("{}\n".utf8), timeout: timeout)
	}
}
