// The start's table (LocalPiState.swift): at launch from a read-only volume the move is offered first, and declined or
// failed the start goes on from where the app is, accepted the app quits once moved; from a writable one the socket is
// asked at once; a running Pi is used as it is; with none the runtime is copied, the copy's Node run once, then
// `p4 start`, each step's failure ending the start with its reason and log; a bundle without a runtime starts nothing;
// the person's ask starts anew from every settled state, and is the same start while one runs; an event the state does
// not wait for changes nothing.
import Foundation
import Testing
@testable import PiKit

@Suite struct LocalPiStateTests {
	/// A copy as `copyRuntime` gives it.
	private let copy = RuntimeCopy(
		key: String(repeating: "a", count: 64), directory: URL(filePath: "/tmp/runtime/aaaa"),
		build: try! JSONDecoder.iso8601.decode(
			RuntimeBuild.self, from: Data(#"{"commit":"c","committedAt":"2026-12-09T00:00:00Z","node":"v26.13.1"}"#.utf8)))

	/// A table that took `events`, with the effects of the last.
	private func taking(_ events: [LocalPiMachine.Event], hasRuntime: Bool = true) -> (LocalPiMachine, [LocalPiMachine.Effect]) {
		var machine = LocalPiMachine(hasRuntime: hasRuntime)
		var effects: [LocalPiMachine.Effect] = []
		for event in events { effects = machine.take(event) }
		return (machine, effects)
	}

	@Test func fromAReadOnlyVolumeTheMoveIsOfferedBeforeAnything() {
		let (machine, effects) = taking([.launched(readOnly: true)])
		#expect(machine.state == .offeringMove)
		#expect(effects == [.offerMove])
	}

	@Test func aMoveDeclinedGoesOnWithTheStartFromWhereTheAppIs() {
		let (machine, effects) = taking([.launched(readOnly: true), .moveAnswered(accepted: false)])
		#expect(machine.state == .checking)
		#expect(effects == [.ask])
	}

	@Test func aMoveAcceptedMovesThenQuits() {
		var (machine, effects) = taking([.launched(readOnly: true), .moveAnswered(accepted: true)])
		#expect(machine.state == .moving)
		#expect(effects == [.move])
		effects = machine.take(.moved)
		#expect(machine.state == .moved)
		#expect(effects == [.quit])
		#expect(machine.take(.startAsked) == [], "a moved app starts nothing more")
	}

	@Test func aMoveThatFailedIsToldAndTheStartGoesOn() {
		let (machine, effects) = taking([
			.launched(readOnly: true), .moveAnswered(accepted: true), .moveFailed(reason: "ditto: no space"),
		])
		#expect(machine.state == .checking)
		#expect(effects == [.tellMoveFailed(reason: "ditto: no space"), .ask])
	}

	@Test func fromAWritableVolumeTheSocketIsAskedAtOnce() {
		let (machine, effects) = taking([.launched(readOnly: false)])
		#expect(machine.state == .checking)
		#expect(effects == [.ask])
	}

	@Test func aRunningPiIsUsedAsItIs() {
		let (machine, effects) = taking([.launched(readOnly: false), .asked(answered: true)])
		#expect(machine.state == .attached)
		#expect(effects == [])
	}

	@Test func withNoPiTheRuntimeIsCopiedItsNodeRunOnceThenP4Started() {
		var (machine, effects) = taking([.launched(readOnly: false), .asked(answered: false)])
		#expect(machine.state == .copying)
		#expect(effects == [.copy])
		effects = machine.take(.copied(copy))
		#expect(machine.state == .warming(copy))
		#expect(effects == [.warm(copy)])
		effects = machine.take(.warmed)
		#expect(machine.state == .starting)
		#expect(effects == [.start(copy)])
		effects = machine.take(.startEnded)
		#expect(machine.state == .started)
		#expect(effects == [])
	}

	@Test func eachStepsFailureEndsTheStartWithItsReasonAndLog() {
		let log = URL(filePath: "/tmp/logs/server.log")
		let failure = LocalPiMachine.Event.failed(reason: "p4: it exited; see /tmp/logs/server.log", log: log)
		let steps: [[LocalPiMachine.Event]] = [
			[.launched(readOnly: false), .asked(answered: false)],
			[.launched(readOnly: false), .asked(answered: false), .copied(copy)],
			[.launched(readOnly: false), .asked(answered: false), .copied(copy), .warmed],
		]
		for events in steps {
			let (machine, effects) = taking(events + [failure])
			#expect(machine.state == .failed(reason: "p4: it exited; see /tmp/logs/server.log", log: log))
			#expect(effects == [])
		}
	}

	@Test func aBundleWithoutARuntimeStartsNothing() {
		let (machine, effects) = taking([.launched(readOnly: false), .asked(answered: false)], hasRuntime: false)
		#expect(machine.state == .unavailable)
		#expect(effects == [])
	}

	@Test func thePersonsAskStartsAnewFromEverySettledState() {
		let settled: [[LocalPiMachine.Event]] = [
			[.launched(readOnly: false), .asked(answered: true)],
			[.launched(readOnly: false), .asked(answered: false), .copied(copy), .warmed, .startEnded],
			[.launched(readOnly: false), .asked(answered: false), .failed(reason: "no", log: nil)],
		]
		for events in settled {
			var (machine, _) = taking(events)
			#expect(machine.take(.startAsked) == [.ask])
			#expect(machine.state == .checking)
		}
		var (unavailable, _) = taking([.launched(readOnly: false), .asked(answered: false)], hasRuntime: false)
		#expect(unavailable.take(.startAsked) == [.ask], "a Pi started by p4 meanwhile is found")
	}

	@Test func anAskWhileAStartRunsIsThatStart() {
		let running: [[LocalPiMachine.Event]] = [
			[.launched(readOnly: true)],
			[.launched(readOnly: true), .moveAnswered(accepted: true)],
			[.launched(readOnly: false)],
			[.launched(readOnly: false), .asked(answered: false)],
			[.launched(readOnly: false), .asked(answered: false), .copied(copy)],
			[.launched(readOnly: false), .asked(answered: false), .copied(copy), .warmed],
		]
		for events in running {
			var (machine, _) = taking(events)
			let before = machine
			#expect(machine.state.isStarting)
			#expect(machine.take(.startAsked) == [])
			#expect(machine == before)
		}
	}

	@Test func anEventTheStateDoesNotWaitForChangesNothing() {
		let (idle, _) = taking([])
		var machine = idle
		for event: LocalPiMachine.Event in [.startAsked, .asked(answered: true), .warmed, .startEnded, .moved] {
			#expect(machine.take(event) == [])
			#expect(machine == idle)
		}
		var (attached, _) = taking([.launched(readOnly: false), .asked(answered: true)])
		let before = attached
		#expect(attached.take(.startEnded) == [])
		#expect(attached.take(.failed(reason: "late", log: nil)) == [])
		#expect(attached == before)
	}
}

extension JSONDecoder {
	/// A decoder of ISO 8601 times, as `build.json`'s.
	static var iso8601: JSONDecoder {
		let decoder = JSONDecoder()
		decoder.dateDecodingStrategy = .iso8601
		return decoder
	}
}
