// The app's starts of this Mac's Pis (LocalPis.swift) over a payload the test makes (StandInRuntime): one start per Pi
// of this Mac, kept, the default Pi's made at once; none for a Radius Pi or a name Pi Roam does not take. A named Pi
// starts with `pi-roam --pi <name> start` from the same copy of the runtime as the default Pi (no second copy). A pick
// in a menu starts a Pi of this Mac that the directory saw stopped, not answering or unknown, switching it on, never
// one running or starting, a Radius Pi, or any Pi in a build without a runtime. A switch starts or stops its Pi
// (`pi-roam --pi <name> stop`, plain `pi-roam stop` for the default Pi) and is remembered by name: the default Pi on,
// another off until switched; a launch starts the default Pi unless switched off (then stopped, for its cover), and at
// login every Pi switched on. The Stop answer stops each Pi of This Mac it is given, the choices kept. A build without
// a runtime switches nothing. Followers hear of every start's changes, a start made after they began too, with its Pi.

import Foundation
import Testing

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct LocalPisTests {
	/// The stand-in Node's runs of Pi Roam's `command`, in order, each as its command line: the program and its
	/// arguments.
	private func runs(_ fixture: StandInRuntime, _ command: String) -> [String] {
		fixture.runs.map { $0.components(separatedBy: "|")[0] }.filter { $0.hasSuffix(" \(command)") }
	}

	/// The command line of the copy's Pi Roam with `arguments`, as the stand-in records it.
	private func roam(_ fixture: StandInRuntime, _ arguments: String) throws -> String {
		let copy = fixture.root.appending(path: try #require(fixture.copies.first), directoryHint: .isDirectory)
		let node = copy.appending(path: "node/bin/node").path(percentEncoded: false)
		return "\(node) \(copy.appending(path: StandInRuntime.roam).path(percentEncoded: false)) \(arguments)"
	}

	@Test func oneStartPerPiOfThisMacKeptNoneForARadiusPiOrANamePiRoamDoesNotTake() throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis()
		#expect(pis.start(of: .defaultPi) === pis.defaultPi)
		let dev = try #require(pis.start(of: .local(name: "dev")))
		#expect(dev.name == "dev")
		#expect(pis.start(of: .local(name: "dev")) === dev, "kept")
		#expect(pis.start(of: .radius(gateway: "https://radius.pi.dev", organization: "o", server: "s")) == nil)
		#expect(pis.start(of: .local(name: "x; rm")) == nil)
	}

	@Test func aNamedPiStartsWithItsNameFromTheDefaultPisCopy() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis()
		pis.defaultPi.startAsked()
		try await until("the default Pi started") { pis.defaultPi.state == .started }
		let dev = try #require(pis.start(of: .local(name: "dev")))
		dev.startAsked()
		try await until("dev started") { dev.state == .started }
		#expect(runs(fixture, "start") == [try roam(fixture, "start"), try roam(fixture, "--pi dev start")])
		#expect(fixture.copies.count == 1, "one copy for both")
	}

	@Test func aPickStartsAPiOfThisMacThatDoesNotRunOrStart() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis()
		for state: Pi.State in [.running, .starting] {
			pis.picked(.standIn("up", state))
		}
		pis.picked(
			Pi(id: .radius(gateway: "g", organization: "o", server: "s"), name: "s", state: .stopped, routes: []))
		for (name, state) in [("off", Pi.State.stopped), ("mute", .notAnswering), ("new", .unknown)] {
			pis.picked(.standIn(name, state))
			let start = try #require(pis.start(of: .local(name: name)))
			try await until("\(name) started") { start.state == .started }
		}
		#expect(pis.start(of: .local(name: "up"))?.state == .idle, "a running or starting Pi is not started")
		#expect(runs(fixture, "start").count == 3)
	}

	@Test func aBuildWithoutARuntimeStartsNoPiOnAPick() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis(payload: false)
		#expect(!pis.canStart)
		pis.picked(.standIn("dev", .stopped))
		#expect(pis.start(of: .local(name: "dev"))?.state == .idle)
	}

	@Test func aSwitchStartsOrStopsThePiAndIsRememberedByName() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis()
		#expect(pis.isSwitchedOn("default"), "on until switched off")
		#expect(!pis.isSwitchedOn("dev"), "off until switched on")
		pis.switchOn(.local(name: "dev"))
		let dev = try #require(pis.start(of: .local(name: "dev")))
		try await until("dev started") { dev.state == .started }
		#expect(pis.isSwitchedOn("dev"))
		pis.switchOff(.local(name: "dev"))
		#expect(dev.state == .stopping)
		try await until("dev stopped") { dev.state == .stopped }
		pis.switchOff(.defaultPi)
		try await until("the default Pi stopped") { pis.defaultPi.state == .stopped }
		#expect(runs(fixture, "stop") == [try roam(fixture, "--pi dev stop"), try roam(fixture, "stop")])
		let again = fixture.localPis()
		#expect(!again.isSwitchedOn("dev"), "kept")
		#expect(!again.isSwitchedOn("default"), "kept")
		#expect(!again.anySwitchedOn)
	}

	@Test func aPickOfAPiThatDoesNotRunSwitchesItOn() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis()
		pis.picked(.standIn("dev", .stopped))
		#expect(pis.isSwitchedOn("dev"))
		pis.picked(.standIn("up", .running))
		#expect(!pis.isSwitchedOn("up"), "used as it is")
		let dev = try #require(pis.start(of: .local(name: "dev")))
		try await until("dev started") { dev.state == .started }
	}

	@Test func aLaunchStartsTheDefaultPiUnlessSwitchedOffAndAtLoginEveryPiSwitchedOn() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		fixture.defaults.set(["dev": true, "old": false], forKey: LocalPis.switchedOnKey)
		var pis = fixture.localPis()
		pis.launched(login: false)
		try await until("the default Pi started") { pis.defaultPi.state == .started }
		#expect(runs(fixture, "start") == [try roam(fixture, "start")], "the default Pi alone")
		pis = fixture.localPis()
		pis.launched(login: true)
		let dev = try #require(pis.start(of: .local(name: "dev")))
		try await until("dev started") { dev.state == .started }
		#expect(pis.start(of: .local(name: "old"))?.state == .idle, "switched off: not started")
		fixture.defaults.set(["default": false], forKey: LocalPis.switchedOnKey)
		pis = fixture.localPis()
		#expect(!pis.anySwitchedOn)
		pis.launched(login: false)
		#expect(pis.defaultPi.state == .stopped, "left off: its cover offers Start Pi")
	}

	@Test func theStopAnswerStopsEachPiOfThisMacGivenItsChoiceKept() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis()
		pis.switchOn(.local(name: "dev"))
		let dev = try #require(pis.start(of: .local(name: "dev")))
		try await until("dev started") { dev.state == .started }
		let radius = Pi(
			id: .radius(gateway: "g", organization: "o", server: "s"), name: "s", state: .running, routes: [])
		await pis.stop([.standIn("default"), .standIn("dev"), radius])
		#expect(pis.defaultPi.state == .stopped)
		#expect(dev.state == .stopped)
		#expect(Set(runs(fixture, "stop")) == [try roam(fixture, "stop"), try roam(fixture, "--pi dev stop")])
		#expect(pis.isSwitchedOn("dev"), "for now: the choice stays")
	}

	@Test func aBuildWithoutARuntimeSwitchesNothing() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis(payload: false)
		pis.switchOn(.local(name: "dev"))
		pis.switchOff(.defaultPi)
		#expect(!pis.isSwitchedOn("dev"))
		#expect(pis.isSwitchedOn("default"))
		#expect(pis.start(of: .local(name: "dev"))?.state == .idle)
		#expect(pis.defaultPi.state == .idle)
	}

	@Test func followersHearOfEveryStartWithItsPi() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pis = fixture.localPis(payload: false)
		var told: [String] = []
		let follower = pis.follow { told.append("\($0.name) \($1)") }
		defer { pis.unfollow(follower) }
		pis.defaultPi.startAsked()
		try await until("settled") { pis.defaultPi.state == .unavailable }
		let dev = try #require(pis.start(of: .local(name: "dev")))
		dev.startAsked()
		try await until("settled") { dev.state == .unavailable }
		#expect(told == ["default checking", "default unavailable", "dev checking", "dev unavailable"])
	}
}
