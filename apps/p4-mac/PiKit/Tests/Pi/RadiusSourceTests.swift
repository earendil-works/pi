// The Radius account's Pis (RadiusSource.swift), asked of a stand-in default Pi (TestPi.swift) answering the Radius
// plugin's commands as p4 does: loading until its first answer, titled "Radius"; signed in, its Pis each named by its
// gateway, organization and server id, by the name it reported else its server id's first group, online running,
// offline stopped, unknown unknown, an online Pi without the host bridge not showable, titled by the organization's
// name; a Pi shared with the account in its own organization, named by it too and opened there; signed out, its sign-in
// the default Pi's, asking nothing more; not enabled; unavailable on a default Pi without the Radius commands. While
// the default Pi does not run or starts, a source that never answered keeps loading; once it answered, that and any
// other failure keep its Pis before in a failed listing.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct RadiusSourceTests {
	/// A Radius server id.
	private static let studio = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
	/// Another.
	private static let laptop = "1c6a3d4f-2b3c-4d4e-9fa0-b1c2d3e4f5a6"
	/// A third.
	private static let old = "2d7b4e5a-3c4d-4e5f-a0b1-c2d3e4f5a6b7"

	/// The answer of `radius-pis` for the account `Earendil` at `https://radius.pi.dev`, listing `pis` (JSON objects).
	private static func pis(_ pis: String...) -> String {
		TestPi.answered(
			#"{"kind":"pis","gateway":"https://radius.pi.dev","organization":{"id":"org","name":"Earendil"},"#
				+ #""pis":[\#(pis.joined(separator: ","))]}"#)
	}

	/// The Pi of the account with the server id `server`.
	private static func id(_ server: String) -> Pi.ID {
		.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
	}

	/// The source asking `pi` as the default Pi.
	private static func source(_ pi: TestPi) -> RadiusSource {
		RadiusSource(defaultPi: CommandChannel(dataDirectory: pi.dataDirectory))
	}

	@Test func itIsLoadingUntilItsFirstAnswerTitledRadius() throws {
		let pi = try TestPi()
		defer { pi.close() }
		let source = Self.source(pi)
		#expect(source.listing == .loading)
		#expect(source.title == "Radius")
	}

	@Test func signedInItListsTheAccountsPisTitledByItsOrganization() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer(
			"radius-pis",
			with: Self.pis(
				#"{"server":"\#(Self.studio)","name":"studio","status":"online","hostBridge":true}"#,
				#"{"server":"\#(Self.laptop)","status":"offline","hostBridge":false}"#,
				#"{"server":"\#(Self.old)","name":"old","status":"online","hostBridge":false}"#,
				#"{"server":"3e8c5f6b-4d5e-4f6a-b1c2-d3e4f5a6b7c8","name":"what","status":"unknown","hostBridge":false}"#
			))
		let source = Self.source(pi)
		await source.refresh()
		let route = { (server: String) in
			Pi.Route.radius(
				gateway: "https://radius.pi.dev", organization: "org", server: server, shared: false,
				via: pi.dataDirectory)
		}
		#expect(
			source.listing
				== .loaded([
					Pi(id: Self.id(Self.studio), name: "studio", state: .running, routes: [route(Self.studio)]),
					Pi(id: Self.id(Self.laptop), name: "1c6a3d4f", state: .stopped, routes: [route(Self.laptop)]),
					Pi(
						id: Self.id(Self.old), name: "old", state: .running, routes: [route(Self.old)],
						showable: false),
					Pi(
						id: Self.id("3e8c5f6b-4d5e-4f6a-b1c2-d3e4f5a6b7c8"), name: "what", state: .unknown,
						routes: [route("3e8c5f6b-4d5e-4f6a-b1c2-d3e4f5a6b7c8")]),
				]))
		#expect(source.title == "Earendil")
		#expect(pi.channel.requests == [#"{"kind":"command","name":"radius-pis"}"#])
	}

	@Test func aPiSharedWithTheAccountIsOfItsOrganizationNamedByItAndOpenedThere() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer(
			"radius-pis",
			with: Self.pis(
				#"{"server":"\#(Self.studio)","name":"saratoga","status":"online","hostBridge":true,"shared":true,"#
					+ #""organization":{"id":"org-2","name":"Beta"}}"#,
				#"{"server":"\#(Self.laptop)","status":"offline","hostBridge":false,"shared":true,"#
					+ #""organization":{"id":"org","name":"Earendil"}}"#
			))
		let source = Self.source(pi)
		await source.refresh()
		let shared = { (organization: String, server: String) in
			Pi.Route.radius(
				gateway: "https://radius.pi.dev", organization: organization, server: server, shared: true,
				via: pi.dataDirectory)
		}
		let saratoga = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org-2", server: Self.studio)
		#expect(
			source.listing
				== .loaded([
					Pi(
						id: saratoga, name: "saratoga · Beta", state: .running,
						routes: [shared("org-2", Self.studio)], shared: true),
					Pi(
						id: Self.id(Self.laptop), name: "1c6a3d4f · Earendil", state: .stopped,
						routes: [shared("org", Self.laptop)], shared: true),
				]))
	}

	@Test func signedOutItSaysWhereTheDefaultPiSignsInTitledRadius() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("radius-pis", with: Self.pis())
		let source = Self.source(pi)
		await source.refresh()
		#expect(source.title == "Earendil")
		pi.answer("radius-pis", with: TestPi.answered(#"{"kind":"signedOut"}"#))
		await source.refresh()
		#expect(
			source.listing == .signedOut(signIn: RadiusSignIn(channel: CommandChannel(dataDirectory: pi.dataDirectory)))
		)
		#expect(!pi.channel.requests.contains { $0.contains("radius-status") }, "nothing more asked")
		#expect(source.title == "Radius")
	}

	@Test func notEnabledIsAListingOfItsOwn() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("radius-pis", with: TestPi.answered(#"{"kind":"notEnabled"}"#))
		let source = Self.source(pi)
		await source.refresh()
		#expect(source.listing == .notEnabled)
		#expect(source.title == "Radius")
	}

	@Test func whileTheDefaultPiStartsOrDoesNotRunASourceThatNeverAnsweredKeepsLoading() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answerStarting(true)
		let source = Self.source(pi)
		await source.refresh()
		#expect(source.listing == .loading)
		pi.stop()
		await source.refresh()
		#expect(source.listing == .loading)
	}

	@Test func onceItAnsweredAFailureKeepsItsPisBeforeInAFailedListing() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer(
			"radius-pis",
			with: Self.pis(#"{"server":"\#(Self.studio)","name":"studio","status":"online","hostBridge":true}"#))
		let source = Self.source(pi)
		await source.refresh()
		let before = source.listing.pis
		#expect(before.count == 1)
		pi.answer("radius-pis", with: #"{"kind":"failed","error":"Error: Radius answered 500"}"#)
		await source.refresh()
		#expect(
			source.listing == .failed(why: "\(CommandChannelError.unexpected("radius-pis answered failed"))", before))
		pi.stop()
		await source.refresh()
		#expect(source.listing == .failed(why: "\(CommandChannelError.noPi)", before))
	}

	@Test func aDefaultPiWithoutTheRadiusCommandsMakesItUnavailable() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("radius-pis", with: Self.pis())
		let source = Self.source(pi)
		await source.refresh()
		// An older p4 in its place: the stand-in answers `unknown` to a command it was given no answer for.
		pi.answer("radius-pis", with: nil)
		await source.refresh()
		#expect(source.listing == .unavailable)
		#expect(source.title == "Radius")
	}

	@Test func aSourceThatNeverAnsweredFailsOnAnAnswerItDoesNotRead() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("radius-pis", with: TestPi.answered(#"{"kind":"grant"}"#))
		let source = Self.source(pi)
		await source.refresh()
		#expect(
			source.listing == .failed(why: "\(CommandChannelError.unexpected("radius-pis answered grant"))", []))
	}
}
