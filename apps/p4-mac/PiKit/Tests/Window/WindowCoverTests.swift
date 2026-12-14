// The cover's lines about a Pi the app does not start (WindowCover.swift's `NamedPiLine`, ERNDL-1693, decision A2):
// from what the directory says of the Pi, starting, stopped with its command, not answering; gone once its source
// answered without it; nothing while it runs, is unknown, or its source has not answered or failed. Each says its
// words, and Copy puts the stopped Pi's command alone on the pasteboard. That the cover draws the line while the window
// waits for a Pi the app does not start is checked by hand (SwiftUI's accessibility nodes answer nothing outside an
// assistive app).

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

	@Test func eachLineSaysItsWords() {
		#expect(NamedPiLine.starting(name: "dev").words == "Starting dev…")
		#expect(NamedPiLine.stopped(name: "dev", command: "p4 --pi dev").words == "dev isn't running.")
		#expect(NamedPiLine.notAnswering(name: "dev").words == "dev isn't answering.")
		#expect(NamedPiLine.gone(name: "dev").words == "dev isn't on this Mac any more.")
	}

	@Test func copyPutsTheCommandAloneOnThePasteboard() {
		// Astra, review round 2: a test of the general pasteboard overwrote the person's clipboard meanwhile.
		let pasteboard = NSPasteboard.withUniqueName()
		defer { pasteboard.releaseGlobally() }
		pasteboard.setString("before", forType: .URL)
		NamedPiLine.copy("p4 --pi dev", to: pasteboard)
		#expect(pasteboard.string(forType: .string) == "p4 --pi dev")
		#expect(pasteboard.string(forType: .URL) == nil, "what was there before is gone")
	}
}
