// The cover's lines about a Pi the app does not start (WindowCover.swift's `NamedPiLine`): from what the directory says
// of the Pi, starting, stopped with its command, not answering; gone once its source answered without it; nothing while
// it runs, is unknown, or its source has not answered or failed; a Radius Pi's, that the app cannot open it yet, unless
// This Mac lists it. Each says its words, and Copy puts the stopped Pi's command alone on the pasteboard. That the
// cover draws the line while the window waits for a Pi the app does not start is checked by hand (SwiftUI's
// accessibility nodes answer nothing outside an assistive app).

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

	@Test func eachStateOfThePisEntryHasItsLine() {
		let dev = Pi.ID.local(name: "dev")
		#expect(NamedPiLine(dev, in: directory(.starting)) == .starting(name: "dev"))
		#expect(NamedPiLine(dev, in: directory(.stopped)) == .stopped(name: "dev", command: "p4 --pi dev"))
		#expect(NamedPiLine(dev, in: directory(.notAnswering)) == .notAnswering(name: "dev"))
		#expect(NamedPiLine(dev, in: directory(.running)) == nil)
		#expect(NamedPiLine(dev, in: directory(.unknown)) == nil)
		#expect(
			NamedPiLine(.local(name: "x; rm"), in: directory(.loaded([.standIn("x; rm", .stopped)])))
				== .stopped(name: "x; rm", command: nil), "no command for a name p4 does not take")
	}

	@Test func aPiItsSourceAnsweredWithoutIsGoneOnlyThen() {
		let dev = Pi.ID.local(name: "dev")
		#expect(NamedPiLine(dev, in: directory(.loaded([.standIn("default")]))) == .gone(name: "dev"))
		#expect(NamedPiLine(dev, in: directory(.loading)) == nil, "not answered yet")
		#expect(NamedPiLine(dev, in: directory(.failed(why: "gone", [.standIn("default")]))) == nil, "no answer")
	}

	@Test func aRadiusPiCannotBeOpenedYetWhateverItsStateUnlessThisMacListsIt() {
		let id = Pi.ID.radius(
			gateway: "https://radius.pi.dev", organization: "org", server: "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5")
		let listed = Pi(id: id, name: "studio", state: .stopped, routes: [id.presumedRoute()])
		#expect(NamedPiLine(id, in: directory(.loaded([listed]))) == .notOpened(name: "studio"))
		#expect(NamedPiLine(id, in: directory(.loading)) == .notOpened(name: "0b5f2c3e"), "not listed yet")
		var dev = Pi.standIn("dev", .stopped)
		dev.radiusServer = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
		#expect(
			NamedPiLine(id, in: directory(.loaded([dev, listed])))
				== .stopped(name: "dev", command: "p4 --pi dev"), "This Mac lists it: its line")
	}

	@Test func eachLineSaysItsWords() {
		#expect(NamedPiLine.starting(name: "dev").words == "Starting dev…")
		#expect(NamedPiLine.stopped(name: "dev", command: "p4 --pi dev").words == "dev isn't running.")
		#expect(NamedPiLine.notAnswering(name: "dev").words == "dev isn't answering.")
		#expect(NamedPiLine.gone(name: "dev").words == "dev isn't on this Mac any more.")
		#expect(NamedPiLine.notOpened(name: "studio").words == "Pi can't open studio yet.")
	}

	@Test func copyPutsTheCommandAloneOnThePasteboard() {
		// A pasteboard of the test's own: the general one is the person's clipboard.
		let pasteboard = NSPasteboard.withUniqueName()
		defer { pasteboard.releaseGlobally() }
		pasteboard.setString("before", forType: .URL)
		NamedPiLine.copy("p4 --pi dev", to: pasteboard)
		#expect(pasteboard.string(forType: .string) == "p4 --pi dev")
		#expect(pasteboard.string(forType: .URL) == nil, "what was there before is gone")
	}
}
