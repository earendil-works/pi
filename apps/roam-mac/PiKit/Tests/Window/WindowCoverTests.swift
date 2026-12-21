// The cover's lines about a Pi from the directory (WindowCover.swift's `NamedPiLine`): from what the directory says of
// the Pi, starting, stopped with its command, not answering; gone once its source answered without it; nothing while
// it runs, is unknown, or its source has not answered or failed; a Radius Pi's, its account signed out (with its Sign
// In), offline, waiting for it while Radius does not know its status, not in the account once a source of Radius Pis
// answered without it, else nothing, unless it is an own Pi of the account that This Mac's Pi registered as. Each says
// its words, and Copy puts the stopped Pi's command alone on the pasteboard. A named Pi's cover says where the app's
// start of it is once one was asked, else what the directory says (before any start, and in a build that starts none).
// That the cover draws the line while the window waits is checked by hand (SwiftUI's accessibility nodes answer nothing
// outside an assistive app) and by the UI tests.

import AppKit
import Testing

@testable import PiKit

@Suite @MainActor struct WindowCoverTests {
	/// The directory of one source listing `listing`.
	private func directory(_ listing: PiListing) -> PiDirectory {
		PiDirectory(sources: [StandInSource(listing)])
	}

	/// The directory of one loaded source listing `dev` in `state`.
	private func directory(_ state: Pi.State) -> PiDirectory {
		directory(.loaded([.standIn("dev", state)]))
	}

	@Test func aNamedPisCoverSaysWhereItsStartIsOnceOneWasAsked() {
		let says: [(LocalPiState, Bool)] = [
			(.idle, false), (.unavailable, false), (.checking, true), (.attached, true), (.copying, true),
			(.starting, true), (.started, true), (.failed(.timedOut), true), (.stopping, true), (.stopped, false),
		]
		for (state, saysIt) in says { #expect(state.saysWhereTheStartIs == saysIt, "\(state)") }
	}

	@Test func eachStateOfThePisEntryHasItsLine() {
		let dev = Pi.ID.local(name: "dev")
		#expect(NamedPiLine(dev, in: directory(.starting)) == .starting(name: "dev"))
		#expect(NamedPiLine(dev, in: directory(.stopped)) == .stopped(name: "dev", command: "pi-roam --pi dev"))
		#expect(NamedPiLine(dev, in: directory(.notAnswering)) == .notAnswering(name: "dev"))
		#expect(NamedPiLine(dev, in: directory(.running)) == nil)
		#expect(NamedPiLine(dev, in: directory(.unknown)) == nil)
		#expect(
			NamedPiLine(.local(name: "x; rm"), in: directory(.loaded([.standIn("x; rm", .stopped)])))
				== .stopped(name: "x; rm", command: nil), "no command for a name Pi Roam does not take")
	}

	@Test func aPiItsSourceAnsweredWithoutIsGoneOnlyThen() {
		let dev = Pi.ID.local(name: "dev")
		#expect(NamedPiLine(dev, in: directory(.loaded([.standIn("default")]))) == .gone(name: "dev"))
		#expect(NamedPiLine(dev, in: directory(.loading)) == nil, "not answered yet")
		#expect(NamedPiLine(dev, in: directory(.failed(why: "gone", [.standIn("default")]))) == nil, "no answer")
	}

	@Test func aRadiusPiIsOfflineItsAccountSignedOutOrNothingUnlessThisMacsPiRegisteredAsIt() {
		let id = Pi.ID.radius(
			gateway: "https://radius.pi.dev", organization: "org", server: "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5")
		let listed = Pi(id: id, name: "studio", state: .stopped, routes: [id.presumedRoute()])
		#expect(NamedPiLine(id, in: directory(.loaded([listed]))) == .offline(name: "studio"))
		let unknown = Pi(id: id, name: "studio", state: .unknown, routes: [id.presumedRoute()])
		#expect(NamedPiLine(id, in: directory(.loaded([unknown]))) == .waiting(name: "studio"), "not offline")
		let running = Pi(id: id, name: "studio", state: .running, routes: [id.presumedRoute()])
		#expect(NamedPiLine(id, in: directory(.loaded([running]))) == nil)
		#expect(NamedPiLine(id, in: directory(.loading)) == nil, "not listed yet")
		// Not listed: only a source of Radius Pis that answered without it, or whose account no longer has Pi, says so.
		let radius = { (listing: PiListing) in
			let source = StandInSource(listing)
			source.listsIDs = { if case .radius = $0 { true } else { false } }
			return source
		}
		let thisMac = StandInSource(.loaded([.standIn("default")]))
		thisMac.listsIDs = { if case .local = $0 { true } else { false } }
		#expect(
			NamedPiLine(id, in: PiDirectory(sources: [thisMac, radius(.loaded([]))])) == .notInAccount(name: "0b5f2c3e")
		)
		#expect(
			NamedPiLine(id, in: PiDirectory(sources: [thisMac, radius(.notEnabled)])) == .notInAccount(name: "0b5f2c3e")
		)
		for listing in [PiListing.loading, .failed(why: "gone", []), .unavailable] {
			#expect(NamedPiLine(id, in: PiDirectory(sources: [thisMac, radius(listing)])) == nil, "\(listing)")
		}
		let signIn = RadiusSignIn(channel: CommandChannel(dataDirectory: URL(filePath: "/pis/default")))
		let account = StandInSource(.signedOut(signIn: signIn))
		account.title = "Radius"
		#expect(
			NamedPiLine(id, in: PiDirectory(sources: [StandInSource(.loaded([listed])), account]))
				== .signedOut(title: "Radius", signIn: signIn))
		var dev = Pi.standIn("dev", .stopped)
		dev.radiusServer = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
		#expect(
			NamedPiLine(id, in: directory(.loaded([dev, listed])))
				== .stopped(name: "dev", command: "pi-roam --pi dev"), "This Mac's Pi registered as it: its line")
	}

	@Test func eachLineSaysItsWords() {
		#expect(NamedPiLine.starting(name: "dev").words == "Starting dev…")
		#expect(NamedPiLine.stopped(name: "dev", command: "pi-roam --pi dev").words == "dev isn't running.")
		#expect(NamedPiLine.notAnswering(name: "dev").words == "dev isn't answering.")
		#expect(NamedPiLine.gone(name: "dev").words == "dev isn't on this Mac any more.")
		#expect(NamedPiLine.offline(name: "studio").words == "studio is offline.")
		#expect(NamedPiLine.waiting(name: "studio").words == "Waiting for studio…")
		#expect(NamedPiLine.notInAccount(name: "studio").words == "studio isn't in your Radius account.")
		#expect(
			NamedPiLine.signedOut(
				title: "Radius",
				signIn: RadiusSignIn(channel: CommandChannel(dataDirectory: URL(filePath: "/pis/default")))
			).words
				== "Signed out of Radius.")
	}

	@Test func copyPutsTheCommandAloneOnThePasteboard() {
		// A pasteboard of the test's own: the general one is the person's clipboard.
		let pasteboard = NSPasteboard.withUniqueName()
		defer { pasteboard.releaseGlobally() }
		pasteboard.setString("before", forType: .URL)
		NamedPiLine.copy("pi-roam --pi dev", to: pasteboard)
		#expect(pasteboard.string(forType: .string) == "pi-roam --pi dev")
		#expect(pasteboard.string(forType: .URL) == nil, "what was there before is gone")
	}
}
