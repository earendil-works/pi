// The question after an update that left Pis on an older build (ServerUpdate.swift): asked once per launch, also with
// more than one outdated Pi; a named Pi the app never started is found as the directory lists it; Restart Now restarts every outdated Pi, Later none, which stay listed for the menus' item;
// the alert's words and buttons.

import AppKit
import Testing

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct ServerUpdateTests {
	/// The questions asked, and their answers' handlers.
	@MainActor final class Asked {
		var answers: [@MainActor (Bool) -> Void] = []
	}

	/// The command lines of the stand-in's `pi-roam restart` runs.
	private func restarts(_ fixture: StandInRuntime) -> Int {
		fixture.runs.filter { $0.components(separatedBy: "|")[0].hasSuffix(" restart") }.count
	}

	@Test func itAsksOnceAndRestartNowRestartsEveryOutdatedPi() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let first = try OlderServer(fixture, committedAt: "2026-11-29T00:00:00Z")
		defer { first.socket.close() }
		let folder = fixture.folder.appending(path: "pis/dev", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(
			at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		let second = try OlderServer(fixture, pid: 4343, committedAt: "2026-11-30T00:00:00Z", in: folder)
		defer { second.socket.close() }
		let pis = fixture.localPis(first.socket.directory)
		let asked = Asked()
		_ = ServerUpdate(localPis: pis) { asked.answers.append($0) }
		pis.defaultPi.startAsked()
		pis.start(of: .local(name: "dev"))?.startAsked()
		try await until("both found outdated") { pis.outdated.count == 2 }
		#expect(asked.answers.count == 1)
		#expect(restarts(fixture) == 0, "nothing restarts unasked")
		asked.answers.first?(true)
		try await until("both restarted") { restarts(fixture) == 2 }
		#expect(pis.outdated == [])
	}

	@Test func aNamedPiTheAppNeverStartedIsFoundAsTheDirectoryListsItAndForgottenOnceItStopped() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let folder = fixture.folder.appending(path: "pis/dev", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(
			at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		let older = try OlderServer(fixture, committedAt: "2026-11-30T00:00:00Z", in: folder)
		defer { older.socket.close() }
		let pis = fixture.localPis()
		let asked = Asked()
		_ = ServerUpdate(localPis: pis) { asked.answers.append($0) }
		let thisMac = StandInSource(.loaded([.standIn("dev")]))
		let directory = PiDirectory(sources: [thisMac], localPis: pis)
		directory.launched()
		try await until("asked for the named Pi") { asked.answers.count == 1 }
		#expect(pis.outdated == [.local(name: "dev")])
		thisMac.listing = .loaded([.standIn("dev", .stopped)])
		directory.refresh()
		try await until("forgotten") { pis.outdated == [] }
		asked.answers.first?(true)
		#expect(restarts(fixture) == 0, "a stopped Pi stays stopped")
	}

	@Test func laterRestartsNothingAndKeepsThePiListed() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let older = try OlderServer(fixture, committedAt: "2026-11-30T00:00:00Z")
		defer { older.socket.close() }
		let pis = fixture.localPis(older.socket.directory)
		let asked = Asked()
		_ = ServerUpdate(localPis: pis) { asked.answers.append($0) }
		pis.defaultPi.startAsked()
		try await until("asked") { asked.answers.count == 1 }
		asked.answers.first?(false)
		#expect(pis.outdated == [.defaultPi])
		#expect(pis.defaultPi.state == .outdated)
		#expect(restarts(fixture) == 0)
	}

	@Test func theAlertOffersRestartNowThenLater() {
		let alert = ServerUpdateAlert.alert()
		#expect(alert.messageText == "Restart Pi to finish updating?")
		#expect(alert.buttons.map(\.title) == ["Restart Now", "Later"])
		#expect(alert.buttons[1].keyEquivalent == "\u{1b}")
	}
}
