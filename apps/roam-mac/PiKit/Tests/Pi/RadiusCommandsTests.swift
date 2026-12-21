// The Radius plugin's commands as the app reads them (RadiusCommands.swift), against a socket the test holds
// (HeldSocket) answering as Pi Roam's Radius plugin does (`apps/roam/plugins/radius/commands.ts`): `radius-status`
// gives the server id (none before the first link), one that is no lowercase UUID refused, and the name an owner gave
// the Pi (none while none is given, an empty one or an older Pi's that does not say), a name that is no text refused;
// `radius-pis` gives signed out, not enabled, or the account and its Pis, each state by its code (one without a code
// unknown), a Pi without a server id left out, one listed twice once, an empty name none, a host bridge not said none;
// a shared one in its organization (one server id in two organizations two Pis), one without its organization left out;
// Pis without their account and a kind without a code refused; `radius-open` sends the server and the path (and a
// shared Pi's organization) and gives the grant (https with a host, http only on the loopback, no user or password),
// signed out, not enabled or not found, anything else refused; `radius-login` asks the browser's way and gives Radius's
// authorize address (https with a host, http only on the loopback, no user or password), any other answer (an older
// Pi's device code, no way, another status, an address the app does not open) none, a refusal unexpected. The sign-in's
// commands (`radius-status`, `radius-logout`) give the sign-in: signed out, also while a sign-in is under way (either
// way) or the Pi must sign in again; signed in to an organization (its person not read); an account without its
// organization, or another status, refused.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct RadiusCommandsTests {
	/// A Radius server id.
	private static let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
	/// Another.
	private static let other = "1c6a3d4f-2b3c-4d4e-9fa0-b1c2d3e4f5a6"

	/// The channel of a socket answering every command with the value `value`, and the socket.
	private static func channel(answering value: String) throws -> (CommandChannel, HeldSocket) {
		let held = try HeldSocket(status: nil, command: TestPi.answered(value))
		return (CommandChannel(dataDirectory: held.directory), held)
	}

	/// What `radius-status` reads of the value `value`.
	private static func status(_ value: String) async throws -> RadiusStatus {
		let (channel, held) = try channel(answering: value)
		defer { held.close() }
		return try await channel.radiusStatus()
	}

	/// What `radius-pis` reads of the value `value`.
	private static func pis(_ value: String) async throws -> RadiusPis {
		let (channel, held) = try channel(answering: value)
		defer { held.close() }
		return try await channel.radiusPis()
	}

	@Test func radiusStatusGivesTheServerIdAndTheName() async throws {
		let settings = #""settings":"/at/w/p/t/radius/settings""#
		#expect(
			try await Self.status(
				#"{"status":"signedOut","problem":null,"server":"\#(Self.server)","name":"Studio",\#(settings)}"#)
				== RadiusStatus(server: Self.server, name: "Studio"))
		#expect(
			try await Self.status(#"{"status":"signedOut","problem":null,"server":null,"name":null,\#(settings)}"#)
				== RadiusStatus(server: nil, name: nil))
		#expect(
			try await Self.status(#"{"status":"signedOut","server":"\#(Self.server)","name":""}"#)
				== RadiusStatus(server: Self.server, name: nil), "an empty name none")
		#expect(
			try await Self.status(#"{"status":"signedOut","server":"\#(Self.server)"}"#)
				== RadiusStatus(server: Self.server, name: nil), "an older Pi's none")
		#expect(try await Self.status(#"{"status":"signedOut"}"#) == RadiusStatus(server: nil, name: nil))
	}

	@Test(arguments: [
		#"{"server":"0B5F2C3E-1A2B-4C3D-8E9F-A0B1C2D3E4F5"}"#, #"{"server":"s"}"#, #"{"server":5}"#, #""signedOut""#,
		#"{"server":null,"name":5}"#,
	])
	func `A radius-status the app does not read is refused`(_ value: String) async throws {
		await #expect(throws: CommandChannelError.self) { try await Self.status(value) }
	}

	/// What the sign-in's command `radius-status` reads of the value `value`.
	private static func account(_ value: String) async throws -> RadiusAccountState {
		let (channel, held) = try channel(answering: value)
		defer { held.close() }
		return try await channel.radiusAccount("radius-status")
	}

	@Test func theSignInsCommandsGiveTheSignIn() async throws {
		let rest = #""server":null,"settings":"/s""#
		let problem = #"{"message":{"namespace":"radius","key":"radiusFailed","params":[]},"details":"expired"}"#
		let account = #""gateway":"https://radius.pi.dev","organization":"Earendil","user":"Ada Lovelace""#
		let signedOut = [
			#"{"status":"signedOut","problem":null,\#(rest)}"#,
			#"{"status":"signedOut","problem":\#(problem),\#(rest)}"#,
			#"{"status":"signingIn","way":"code","code":"WXYZ-1234","uri":"https://radius.example/device","#
				+ #""expiresAt":0,\#(rest)}"#,
			#"{"status":"signingIn","way":"browser","url":"https://radius.pi.dev/oauth/authorize","#
				+ #"\#(rest)}"#,
			#"{"status":"signInAgain","why":"sessionEnded",\#(account),\#(rest)}"#,
		]
		for value in signedOut { #expect(try await Self.account(value) == .signedOut, "\(value)") }
		// The person is not read: the menu names the organization alone.
		#expect(
			try await Self.account(#"{"status":"signedIn",\#(account),\#(rest)}"#)
				== .signedIn(organization: "Earendil"))
	}

	@Test(arguments: [
		#"{"status":"signedIn","gateway":"https://radius.pi.dev","user":null}"#,
		#"{"status":"signedIn","gateway":"https://radius.pi.dev","organization":"","user":null}"#,
		#"{"status":"elsewhere"}"#, #"{"problem":null}"#,
	])
	func `A sign-in the app does not read is refused`(_ value: String) async throws {
		await #expect(throws: CommandChannelError.self) { try await Self.account(value) }
	}

	@Test func radiusPisGivesSignedOutAndNotEnabled() async throws {
		#expect(try await Self.pis(#"{"kind":"signedOut"}"#) == .signedOut)
		#expect(try await Self.pis(#"{"kind":"notEnabled"}"#) == .notEnabled)
	}

	@Test func radiusPisGivesTheAccountAndItsPisEachStateByItsCode() async throws {
		let pis = [
			#"{"server":"\#(Self.server)","name":"studio","status":"online","hostBridge":true}"#,
			#"{"server":"\#(Self.other)","status":"offline","hostBridge":false}"#,
			#"{"server":"2d7b4e5a-3c4d-4e5f-a0b1-c2d3e4f5a6b7","name":"","status":"unknown","hostBridge":false}"#,
			#"{"server":"3e8c5f6b-4d5e-4f6a-b1c2-d3e4f5a6b7c8","name":"new","status":"sleeping"}"#,
		]
		let answer = try await Self.pis(
			#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"org","name":"Earendil"},"#
				+ #""pis":[\#(pis.joined(separator: ","))]}"#)
		#expect(
			answer
				== .pis(
					RadiusAccount(gateway: "https://radius.pi.dev", organization: "org", organizationName: "Earendil"),
					[
						.init(server: Self.server, name: "studio", state: .running, hostBridge: true),
						.init(server: Self.other, name: nil, state: .stopped, hostBridge: false),
						.init(
							server: "2d7b4e5a-3c4d-4e5f-a0b1-c2d3e4f5a6b7", name: nil, state: .unknown,
							hostBridge: false),
						.init(
							server: "3e8c5f6b-4d5e-4f6a-b1c2-d3e4f5a6b7c8", name: "new", state: .unknown,
							hostBridge: false),
					]))
	}

	@Test func aPiWithoutAServerIdIsLeftOutAPiListedTwiceOnce() async throws {
		let pis = [
			#"{"name":"none","status":"online","hostBridge":true}"#,
			#"{"server":"NOT-A-UUID","name":"bad","status":"online","hostBridge":true}"#,
			#"{"server":"\#(Self.server)","name":"first","status":"online","hostBridge":true}"#,
			#"{"server":"\#(Self.server)","name":"again","status":"offline","hostBridge":false}"#,
		]
		let answer = try await Self.pis(
			#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"org","name":"Earendil"},"#
				+ #""pis":[\#(pis.joined(separator: ","))]}"#)
		guard case .pis(_, let listed) = answer else {
			Issue.record("radius-pis answered \(answer)")
			return
		}
		#expect(listed.map(\.name) == ["first"])
	}

	@Test func aPiSharedWithTheAccountIsInItsOrganizationOneWithoutItLeftOut() async throws {
		let shared = #""status":"online","hostBridge":true,"shared":true"#
		let pis = [
			#"{"server":"\#(Self.server)","name":"own","status":"online","hostBridge":true}"#,
			#"{"server":"\#(Self.server)","name":"beta's",\#(shared),"organization":{"id":"org-2","name":"Beta"}}"#,
			#"{"server":"\#(Self.other)","name":"ours",\#(shared),"organization":{"id":"org","name":"Earendil"}}"#,
			#"{"server":"\#(Self.other)","name":"twice",\#(shared),"organization":{"id":"org","name":"Earendil"}}"#,
			#"{"server":"2d7b4e5a-3c4d-4e5f-a0b1-c2d3e4f5a6b7","name":"no organization",\#(shared)}"#,
			#"{"server":"2d7b4e5a-3c4d-4e5f-a0b1-c2d3e4f5a6b7","name":"no id",\#(shared),"organization":{"id":"","name":"X"}}"#,
			#"{"server":"3e8c5f6b-4d5e-4f6a-b1c2-d3e4f5a6b7c8","name":"not shared","status":"online","shared":false}"#,
		]
		let answer = try await Self.pis(
			#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"org","name":"Earendil"},"#
				+ #""pis":[\#(pis.joined(separator: ","))]}"#)
		guard case .pis(_, let listed) = answer else {
			Issue.record("radius-pis answered \(answer)")
			return
		}
		#expect(
			listed.map(\.name) == ["own", "beta's", "ours", "not shared"], "one id in two organizations is two Pis")
		#expect(
			listed.map(\.whose) == [
				.own, .shared(organization: "org-2", organizationName: "Beta"),
				.shared(organization: "org", organizationName: "Earendil"), .own,
			])
	}

	@Test(arguments: [
		#"{"kind":"pis","organization":{"id":"org","name":"E"},"pis":[]}"#,
		#"{"kind":"pis","gateway":"radius.pi.dev","organization":{"id":"org","name":"E"},"pis":[]}"#,
		#"{"kind":"pis","gateway":"ftp://radius.pi.dev","organization":{"id":"org","name":"E"},"pis":[]}"#,
		#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"","name":"E"},"pis":[]}"#,
		#"{"kind":"pis","gateway":"https://radius.pi.dev","pis":[]}"#,
		#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"org","name":"E"}}"#,
		#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"org","name":"E"},"pis":[{"name":5}]}"#,
		#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"org","name":"E"},"pis":[{"shared":"yes"}]}"#,
		#"{"kind":"grant","url":"https://x"}"#, #"{"pis":[]}"#, #"[]"#,
	])
	func `A radius-pis the app does not read is refused`(_ value: String) async throws {
		await #expect(throws: CommandChannelError.self) { try await Self.pis(value) }
	}

	/// What `radius-open` in `organization` (none: the account's own) reads of the value `value`, and the request it
	/// sent.
	private static func open(_ value: String, in organization: String? = nil) async throws -> (RadiusGrant, String?) {
		let (channel, held) = try channel(answering: value)
		defer { held.close() }
		let grant = try await channel.radiusOpen(server: server, path: "/", organization: organization)
		return (grant, held.requests.first)
	}

	@Test func radiusOpenSendsTheServerAndThePathAndGivesTheGrantOrWhyNone() async throws {
		let (grant, request) = try await Self.open(#"{"kind":"grant","url":"https://abc.rdtun.com/__grant?token=t"}"#)
		#expect(grant == .grant(URL(string: "https://abc.rdtun.com/__grant?token=t")!))
		#expect(
			request == #"{"args":{"path":"/","server":"\#(Self.server)"},"kind":"command","name":"radius-open"}"#)
		#expect(
			try await Self.open(#"{"kind":"grant","url":"http://127.0.0.1:8080/__grant"}"#).0
				== .grant(URL(string: "http://127.0.0.1:8080/__grant")!), "a stand-in's on the loopback")
		#expect(try await Self.open(#"{"kind":"signedOut"}"#).0 == .signedOut)
		#expect(try await Self.open(#"{"kind":"notEnabled"}"#).0 == .notEnabled)
		#expect(try await Self.open(#"{"kind":"notFound"}"#).0 == .notFound)
		#expect(
			try await Self.open(#"{"kind":"notFound"}"#, in: "org-2").1
				== #"{"args":{"organization":"org-2","path":"/","server":"\#(Self.server)"},"kind":"command","#
				+ #""name":"radius-open"}"#, "a shared Pi's organization")
	}

	@Test(arguments: [
		#"{"kind":"grant","url":"http://abc.rdtun.com/__grant"}"#, #"{"kind":"grant","url":"ftp://abc.rdtun.com/"}"#,
		#"{"kind":"grant","url":"https://user:pass@abc.rdtun.com/"}"#, #"{"kind":"grant","url":"https:///__grant"}"#,
		#"{"kind":"grant","url":"not a url"}"#, #"{"kind":"grant"}"#, #"{"kind":"grant","url":5}"#,
		#"{"kind":"open","url":"https://abc.rdtun.com/"}"#, #""grant""#,
	])
	func `A radius-open the app does not take is refused`(_ value: String) async throws {
		await #expect(throws: CommandChannelError.self) { try await Self.open(value) }
	}

	@Test func radiusLoginAsksTheBrowsersWayAndGivesRadiussAuthorizeAddress() async throws {
		let (channel, held) = try Self.channel(
			answering:
				#"{"status":"signingIn","way":"browser","url":"https://radius.pi.dev/oauth/authorize?state=s","#
				+ #""server":null,"settings":"/at/w/p/t/radius/settings"}"#)
		defer { held.close() }
		#expect(try await channel.radiusLogin() == URL(string: "https://radius.pi.dev/oauth/authorize?state=s"))
		#expect(held.requests == [#"{"args":{"way":"browser"},"kind":"command","name":"radius-login"}"#])
		let (stand, standHeld) = try Self.channel(
			answering: #"{"status":"signingIn","way":"browser","url":"http://127.0.0.1:8080/authorize"}"#)
		defer { standHeld.close() }
		#expect(try await stand.radiusLogin() == URL(string: "http://127.0.0.1:8080/authorize"), "a stand-in's")
	}

	@Test(arguments: [
		#"{"status":"signingIn","way":"code","code":"ABCD-EFGH","uri":"https://radius.pi.dev/device","expiresAt":1}"#,
		#"{"status":"signingIn","code":"ABCD-EFGH","uri":"https://radius.pi.dev/device","expiresAt":1}"#,
		#"{"status":"signedIn","way":"browser","url":"https://radius.pi.dev/authorize"}"#,
		#"{"status":"signingIn","way":"code","url":"https://radius.pi.dev/authorize"}"#,
		#"{"status":"signingIn","url":"https://radius.pi.dev/authorize"}"#,
		#"{"status":"signingIn","way":"browser"}"#,
		#"{"status":"signingIn","way":"browser","url":"http://radius.pi.dev/authorize"}"#,
		#"{"status":"signingIn","way":"browser","url":"https://user:pass@radius.pi.dev/authorize"}"#,
		#"{"status":"signingIn","way":"browser","url":"javascript:alert(1)"}"#,
		#"{"status":"signingIn","way":"browser","url":"file:///etc/passwd"}"#,
	])
	func `A radius-login answer that is no browser sign-in opens nothing`(_ value: String) async throws {
		let (channel, held) = try Self.channel(answering: value)
		defer { held.close() }
		await #expect(throws: RadiusSignIn.Refusal.noBrowserWay) { try await channel.radiusLogin() }
	}

	@Test func anOlderPiRefusingTheBrowsersWayIsUnexpected() async throws {
		let held = try HeldSocket(status: nil, command: #"{"kind":"failed","error":"invalid args"}"#)
		defer { held.close() }
		await #expect(throws: CommandChannelError.unexpected("radius-login answered failed")) {
			try await CommandChannel(dataDirectory: held.directory).radiusLogin()
		}
	}
}
