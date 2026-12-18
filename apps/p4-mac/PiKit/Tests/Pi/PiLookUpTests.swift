// `pi-look-up` as the app reads it (PiLookUp.swift), against a socket the test holds (HeldSocket) answering as Pi Roam
// does: the request carries the Pi's id as `pi` and the route as `route`, and nothing else; a Radius Pi gives its
// identity (gateway, organization, server id), extra fields ignored; another relay's answer (its Pi, reach or sign-in)
// is that relay's alone; not claimed, and Radius out of reach and signed out are their own answers; refused, each for
// its reason: a kind the app does not know (as `noAccess`), a claimed answer of no relay, and a Radius Pi without its
// gateway (or one not http(s)), its organization (or an empty one) or its server id (or one that is no lowercase UUID).
// How the channel refuses an answer that is no command's value is CommandChannelTests'.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct PiLookUpTests {
	/// A Radius server id.
	private static let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"

	/// What the app reads of the value `value` (a JSON value) for the Pi `server` at `/w/one?tab=2#top`, and the
	/// request it sent.
	private static func lookUp(_ value: String) async throws -> (PiLookUp, String?) {
		let held = try HeldSocket(status: nil, command: TestPi.answered(value))
		defer { held.close() }
		let answer = try await CommandChannel(dataDirectory: held.directory).lookUp(
			pi: server, route: "/w/one?tab=2#top")
		return (answer, held.requests.first)
	}

	/// The value naming a Radius Pi with the fields `pi`.
	private static func named(_ pi: String) -> String {
		#"{"kind":"pi","relay":"pi.radius","pi":{\#(pi)}}"#
	}

	/// The fields of a Radius Pi.
	private static let fields = #""gateway":"https://radius.pi.dev","organization":"org-1","server":"\#(server)""#

	@Test func `a Radius Pi gives its identity, the Pi's id and the route sent`() async throws {
		let (answer, request) = try await Self.lookUp(Self.named(Self.fields))
		#expect(
			answer
				== .pi(.radius(gateway: "https://radius.pi.dev", organization: "org-1", server: Self.server)))
		#expect(
			request
				== #"{"args":{"pi":"\#(Self.server)","route":"/w/one?tab=2#top"},"kind":"command","#
				+ #""name":"pi-look-up"}"#)
		#expect(
			try await Self.lookUp(
				#"{"kind":"pi","relay":"pi.radius","pi":{\#(Self.fields),"name":"Studio"},"route":"/","owner":"x"}"#
			).0 == .pi(.radius(gateway: "https://radius.pi.dev", organization: "org-1", server: Self.server)),
			"extra fields ignored")
	}

	@Test(arguments: [
		(#"{"kind":"pi","relay":"pi.example","pi":{"id":"x"}}"#, PiLookUp.otherRelay("pi.example")),
		(#"{"kind":"signedOut","relay":"pi.example"}"#, .otherRelay("pi.example")),
		(#"{"kind":"notClaimed"}"#, .notClaimed),
		(#"{"kind":"unreachable","relay":"pi.radius"}"#, .unreachable),
		(#"{"kind":"unreachable","relay":"pi.example"}"#, .otherRelay("pi.example")),
		(#"{"kind":"signedOut","relay":"pi.radius"}"#, .signedOut),
	])
	func `another relay's answer, not claimed, unreachable and signed out are their own answers`(
		_ value: String, _ answer: PiLookUp
	) async throws {
		#expect(try await Self.lookUp(value).0 == answer)
	}

	@Test(arguments: [
		(#"{"kind":"noAccess","relay":"pi.radius"}"#, "pi-look-up answered noAccess"),
		(#"{"kind":"pi","pi":{\#(fields)}}"#, "pi-look-up answered pi of no relay"),
		(#"{"kind":"signedOut"}"#, "pi-look-up answered signedOut of no relay"),
		(#"{"kind":"pi","relay":"pi.radius"}"#, "pi-look-up named no Radius Pi"),
		(
			named(#""gateway":"ftp://radius.pi.dev","organization":"org-1","server":"\#(server)""#),
			"pi-look-up named no Radius Pi"
		),
		(
			named(#""gateway":"https://radius.pi.dev","organization":"","server":"\#(server)""#),
			"pi-look-up named no Radius Pi"
		),
		(
			named(#""gateway":"https://radius.pi.dev","organization":"org-1","server":"abc""#),
			"pi-look-up named no Radius Pi"
		),
	])
	func `an answer the app does not read is refused for its reason`(_ value: String, _ reason: String) async throws {
		await #expect(throws: CommandChannelError.unexpected(reason)) { try await Self.lookUp(value) }
	}
}
