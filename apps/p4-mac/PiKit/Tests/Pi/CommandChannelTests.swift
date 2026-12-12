// The command channel's client (CommandChannel.swift) against a socket the test holds (HeldSocket), answering as p4's
// server does (`apps/p4/src/local-socket.ts`).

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

	/// Starting is the status's answer, or the owner link's while the plugins load (p4 answers it with the status).
	@Test func aStartingPiIsToldApart() async throws {
		let held = try HeldSocket(status: starting, command: starting)
		defer { held.close() }
		let channel = CommandChannel(dataDirectory: held.directory)
		await #expect(throws: CommandChannelError.starting) { try await channel.origin() }
		await #expect(throws: CommandChannelError.starting) { try await channel.ownerLink(for: pi) }
	}

	@Test(arguments: [
		"http://127.0.0.1:9999/_p4/sign-in/owner/#t", "http://example.com:8789/_p4/sign-in/owner/#t",
		"https://127.0.0.1:8789/_p4/sign-in/owner/#t", "http://127.0.0.1:8789/elsewhere#t",
		"http://127.0.0.1:8789/_p4/sign-in/owner/",
	])
	func `An owner link that is not the Pi's is refused`(_ link: String) async throws {
		let held = try HeldSocket(status: running, command: #"{"kind":"answer","value":"\#(link)"}"#)
		defer { held.close() }
		await #expect(throws: CommandChannelError.unexpected("an owner link that is not the Pi's")) {
			try await CommandChannel(dataDirectory: held.directory).ownerLink(for: pi)
		}
	}

	/// A port is a whole JSON number from 1 to 65535: a Bool is none, also where it would read as 1.
	@Test(
		arguments: [
			(#"{"kind":"unknown"}"#, "status unknown"), ("not json", "no JSON object"),
			(#"{"port":1}"#, "status without kind"), (#"{"kind":"running","port":0}"#, "status running"),
			(#"{"kind":"running","port":65536}"#, "status running"),
			(#"{"kind":"running","port":1.5}"#, "status running"),
			(#"{"kind":"running","port":true}"#, "status running"),
		])
	func `A status p4 does not give is unexpected`(_ status: String, _ reason: String) async throws {
		let held = try HeldSocket(status: status, command: running)
		defer { held.close() }
		await #expect(throws: CommandChannelError.unexpected(reason)) {
			try await CommandChannel(dataDirectory: held.directory).origin()
		}
	}

	/// `owner-link` throws while its server does not listen yet (p4's `plugins/sign-in/owner.ts`).
	@Test(
		arguments: [
			(#"{"kind":"unknown","name":"owner-link"}"#, "owner-link answered unknown"),
			(#"{"kind":"failed","error":"Error: p4: the server does not listen yet"}"#, "owner-link answered failed"),
			(#"{"kind":"answer"}"#, "an owner-link answer without a link"),
		])
	func `An owner link's answer p4 does not give, or its refusal, is unexpected`(_ answer: String, _ reason: String)
		async throws
	{
		let held = try HeldSocket(status: running, command: answer)
		defer { held.close() }
		await #expect(throws: CommandChannelError.unexpected(reason)) {
			try await CommandChannel(dataDirectory: held.directory).ownerLink(for: pi)
		}
	}
}
