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
		let held = try HeldSocket(
			status: running, command: #"{"kind":"answer","value":"http://127.0.0.1:8789/_p4/sign-in/owner/#token"}"#)
		defer { held.close() }
		let channel = CommandChannel(dataDirectory: held.directory)
		let origin = try await channel.origin()
		#expect(origin == URL(string: "http://127.0.0.1:8789"))
		#expect(held.requests == [#"{"kind":"status"}"#], "no link asked for: asking uses up the one before")
		#expect(
			try await channel.ownerLink(for: origin) == URL(string: "http://127.0.0.1:8789/_p4/sign-in/owner/#token"))
		#expect(held.requests == [#"{"kind":"status"}"#, #"{"kind":"command","name":"owner-link"}"#])
	}

	@Test func aSignInGivenUpAsksForNoLink() async throws {
		let held = try HeldSocket(
			status: running, command: #"{"kind":"answer","value":"http://127.0.0.1:8789/_p4/sign-in/owner/#token"}"#)
		defer { held.close() }
		let asked = Task {
			withUnsafeCurrentTask { $0?.cancel() }
			return try await CommandChannel(dataDirectory: held.directory).ownerLink(
				for: URL(string: "http://127.0.0.1:8789")!)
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
		await #expect(throws: CommandChannelError.noPi) {
			try await CommandChannel(dataDirectory: held.directory).origin()
		}
	}

	@Test func aDataDirectoryOthersCanReachIsNotTheOwners() async throws {
		let held = try HeldSocket(status: running, command: running)
		defer { held.close() }
		try #require(chmod(held.directory.path(percentEncoded: false), 0o755) == 0)
		await #expect(throws: CommandChannelError.notOwners) {
			try await CommandChannel(dataDirectory: held.directory).origin()
		}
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
			try await CommandChannel.exchange(
				in: held.directory.path(percentEncoded: false), line: Data("{}\n".utf8), timeout: .milliseconds(200))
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
		for status in [
			#"{"kind":"unknown"}"#, "not json", #"{"kind":"running","port":0}"#, #"{"kind":"running","port":true}"#,
		] {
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
		for command in [
			#"{"kind":"unknown","name":"owner-link"}"#,
			#"{"kind":"failed","error":"Error: p4: the server does not listen yet"}"#,
		] {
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
		let data = try await CommandChannel.exchange(
			in: held.directory.path(percentEncoded: false), line: Data("{}\n".utf8), timeout: .seconds(2))
		#expect(String(decoding: data, as: UTF8.self) == long)
	}

	/// A Pi's data directory in `~/Library/Application Support/Pi/Pis` can give its socket a path longer than
	/// `sockaddr_un` holds (103 bytes and its NUL): the channel connects to the path itself up to 252 bytes, the
	/// longest a socket address holds, and refuses a longer one without asking.
	///
	/// The test's Pi binds through a short link to its directory, as p4 does (`packages/env/docs/paths.md`).
	@Test(
		arguments: [
			(104, nil), (252, nil), (253, "the socket path is 253 bytes, longer than the 252 a socket address holds"),
		] as [(Int, String?)])
	func aLongSocketPathIsReachedUpToTheLongestAnAddressHolds(bytes: Int, refusal: String?) async throws {
		let parent = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: parent) }
		let name = String(
			repeating: "p", count: bytes - parent.path(percentEncoded: false).utf8.count - "/server.sock".utf8.count)
		let real = parent.appending(path: name, directoryHint: .isDirectory)
		try #require(real.appending(path: "server.sock").path(percentEncoded: false).utf8.count == bytes)
		let link = parent.appending(path: "link", directoryHint: .isDirectory)
		try #require(mkdir(real.path(percentEncoded: false), 0o700) == 0)
		try FileManager.default.createSymbolicLink(at: link, withDestinationURL: real)
		let held = try HeldSocket(status: running, command: running, in: real, boundThrough: link)
		defer { held.close() }
		if let refusal {
			await #expect(throws: CommandChannelError.unexpected(refusal)) {
				try await CommandChannel(dataDirectory: real).origin()
			}
			#expect(held.requests.isEmpty)
		} else {
			#expect(try await CommandChannel(dataDirectory: real).origin() == pi)
			#expect(held.requests == [#"{"kind":"status"}"#])
		}
	}
}
