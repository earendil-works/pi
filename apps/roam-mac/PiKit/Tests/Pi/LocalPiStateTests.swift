// The start's table (LocalPiState.swift): a start asks the socket; a running Pi is used as it is; with none the runtime
// is copied and the login environment read, the copy's Node run once, then `pi-roam start` in that environment, each
// step's failure ending the start with it, said in the cover's words or Pi Roam's; a bundle without a payload starts
// nothing; a start runs in the states listed, is asked for anew from every settled state, and is the same start while
// one runs; every other event in every state changes nothing. A stop runs `pi-roam stop` from every settled state of a
// bundle with a payload and ends stopped whatever it said; neither a start nor a stop is asked anew while one runs; a
// Pi left switched off is stopped from the launch. A running Pi is compared with the bundle's build; an older one is
// outdated and restarted, by `pi-roam restart` through the start's steps, only when asked.

import Foundation
import Testing

@testable import PiKit

@Suite struct LocalPiStateTests {
	/// A copy as `copyRuntime` gives it.
	private static let copy = RuntimeCopy(
		key: String(repeating: "a", count: 64), directory: URL(filePath: "/tmp/runtime/aaaa"),
		build: try! JSONDecoder.iso8601.decode(
			RuntimeBuild.self,
			from: Data(#"{"commit":"c","committedAt":"2026-12-09T00:00:00Z","node":"v26.13.1"}"#.utf8)))

	private static let payload = URL(
		filePath: "/Applications/Pi Roam.app/Contents/Resources/runtime", directoryHint: .isDirectory)

	private static let environment = ["PATH": "/opt/tools/bin:/usr/bin"]

	/// A table that took `events`, with the effects of the last.
	private static func taking(
		_ events: [LocalPiMachine.Event], payload: URL? = LocalPiStateTests.payload
	) -> (LocalPiMachine, [LocalPiMachine.Effect]) {
		var machine = LocalPiMachine(payload: payload)
		var effects: [LocalPiMachine.Effect] = []
		for event in events { effects = machine.take(event) }
		return (machine, effects)
	}

	/// Every state, as events reach it (and whether it is the table of a bundle without a payload), and whether a start
	/// runs in it, decided here apart from the table.
	private static let states: [(state: LocalPiState, events: [LocalPiMachine.Event], payload: URL?, starting: Bool)] =
		[
			(.idle, [], payload, false),
			(.checking, [.startAsked], payload, true),
			(.attached, [.startAsked, .asked(answered: true)], payload, false),
			(.outdated, [.startAsked, .asked(answered: true), .compared(older: true)], payload, false),
			(.unavailable, [.startAsked, .asked(answered: false)], nil, false),
			(.copying, [.startAsked, .asked(answered: false)], payload, true),
			(
				.warming(copy, environment: environment),
				[.startAsked, .asked(answered: false), .copied(copy, environment: environment)], payload, true
			),
			(
				.starting, [.startAsked, .asked(answered: false), .copied(copy, environment: environment), .warmed],
				payload, true
			),
			(
				.started,
				[.startAsked, .asked(answered: false), .copied(copy, environment: environment), .warmed, .startEnded],
				payload, false
			),
			(.failed(.copy), [.startAsked, .asked(answered: false), .failed(.copy)], payload, false),
			(.stopping, [.stopAsked], payload, false),
			(.stopped, [.stopAsked, .stopEnded], payload, false),
		]

	/// Every event, by a name for the transitions below.
	private static let events: [(name: String, event: LocalPiMachine.Event)] = [
		("startAsked", .startAsked), ("answered", .asked(answered: true)), ("unanswered", .asked(answered: false)),
		("copied", .copied(copy, environment: environment)), ("warmed", .warmed), ("startEnded", .startEnded),
		("failed", .failed(.timedOut)), ("stopAsked", .stopAsked), ("stopEnded", .stopEnded), ("leftOff", .leftOff),
		("older", .compared(older: true)), ("notOlder", .compared(older: false)), ("gone", .gone),
		("restartAsked", .restartAsked), ("seenStopped", .seen(running: false)),
	]

	@Test func everyStateIsReachedAsListed() {
		for (state, events, payload, _) in Self.states {
			#expect(Self.taking(events, payload: payload).0.state == state)
		}
	}

	@Test(arguments: states)
	func aStartRunsInTheStatesListedAndAnAskWhileOneRunsIsThatStart(
		_ state: LocalPiState, _ events: [LocalPiMachine.Event], _ payload: URL?, _ starting: Bool
	) {
		#expect(state.isStarting == starting)
		guard starting else { return }
		var (machine, _) = Self.taking(events, payload: payload)
		let before = machine
		#expect(machine.take(.startAsked) == [])
		#expect(machine == before)
	}

	@Test func aStartAsksTheSocketFromEverySettledState() {
		for (state, events, payload, starting) in Self.states where !starting && state != .stopping {
			var (machine, _) = Self.taking(events, payload: payload)
			#expect(machine.take(.startAsked) == [.ask], "from \(state)")
			#expect(machine.state == .checking)
		}
	}

	@Test func aRunningPiIsUsedAsItIsAndComparedWithTheBundlesBuild() {
		let (machine, effects) = Self.taking([.startAsked, .asked(answered: true)])
		#expect(machine.state == .attached)
		#expect(effects == [.compare(payload: Self.payload)])
	}

	@Test func aRunningPiIsComparedWithNothingInABundleWithoutAPayload() {
		let (machine, effects) = Self.taking([.startAsked, .asked(answered: true)], payload: nil)
		#expect(machine.state == .attached)
		#expect(effects == [])
	}

	@Test func anOutdatedPiIsRestartedOnlyWhenAskedOnceTheNewRuntimeIsReady() {
		var (machine, effects) = Self.taking([.startAsked, .asked(answered: true), .compared(older: true)])
		#expect(machine.state == .outdated)
		#expect(effects == [], "it waits for the person")
		effects = machine.take(.restartAsked)
		#expect(machine.state == .copying)
		#expect(effects == [.copy(payload: Self.payload)])
		effects = machine.take(.copied(Self.copy, environment: Self.environment))
		#expect(effects == [.warm(Self.copy)])
		effects = machine.take(.warmed)
		#expect(machine.state == .starting)
		#expect(effects == [.restart(Self.copy, environment: Self.environment)])
		_ = machine.take(.startEnded)
		#expect(machine.state == .started)
	}

	@Test func aPiSeenRunningIsComparedInEverySettledStateButOneThePersonStopped() {
		for (state, events, payload, starting) in Self.states {
			var (machine, _) = Self.taking(events, payload: payload)
			let compared = !starting && ![.stopping, .stopped, .unavailable].contains(state)
			#expect(
				machine.take(.seen(running: true)) == (compared ? [.compare(payload: Self.payload)] : []), "\(state)")
			#expect(machine.state == state)
			_ = machine.take(.compared(older: true))
			#expect((machine.state == .outdated) == compared, "from \(state), a failed restart among them")
		}
	}

	@Test func anOutdatedPiThatSomeoneElseReplacedOrStoppedIsOutdatedNoMore() {
		let outdated: [LocalPiMachine.Event] = [.startAsked, .asked(answered: true), .compared(older: true)]
		#expect(Self.taking(outdated + [.compared(older: false)]).0.state == .attached)
		#expect(Self.taking(outdated + [.seen(running: false)]).0.state == .stopped)
	}

	@Test func aRestartOfAPiThatRunsNoMoreLeavesItStopped() {
		let (machine, effects) = Self.taking([
			.startAsked, .asked(answered: true), .compared(older: true), .restartAsked,
			.copied(Self.copy, environment: Self.environment), .warmed, .gone,
		])
		#expect(machine.state == .stopped)
		#expect(effects == [])
	}

	@Test func aStartAfterARestartIsAStartAgain() {
		let (_, effects) = Self.taking([
			.startAsked, .asked(answered: true), .compared(older: true), .restartAsked, .failed(.copy), .startAsked,
			.asked(answered: false), .copied(Self.copy, environment: Self.environment), .warmed,
		])
		#expect(effects == [.start(Self.copy, environment: Self.environment)])
	}

	@Test func withNoPiTheRuntimeIsCopiedItsNodeRunOnceThenPiRoamStartedInTheLoginEnvironment() {
		var (machine, effects) = Self.taking([.startAsked, .asked(answered: false)])
		#expect(machine.state == .copying)
		#expect(effects == [.copy(payload: Self.payload)])
		effects = machine.take(.copied(Self.copy, environment: Self.environment))
		#expect(machine.state == .warming(Self.copy, environment: Self.environment))
		#expect(effects == [.warm(Self.copy)])
		effects = machine.take(.warmed)
		#expect(machine.state == .starting)
		#expect(effects == [.start(Self.copy, environment: Self.environment)])
		effects = machine.take(.startEnded)
		#expect(machine.state == .started)
		#expect(effects == [])
	}

	@Test func eachStepsFailureEndsTheStartWithIt() {
		let failures: [LocalPiFailure] = [
			.copy, .node, .notSpawned, .timedOut, .notAnswering,
			.roam(line: "pi-roam: it exited; see /tmp/server.log", log: URL(filePath: "/tmp/server.log")),
		]
		for (state, events, payload, starting) in Self.states where starting && state != .checking {
			for failure in failures {
				var (machine, _) = Self.taking(events, payload: payload)
				#expect(machine.take(.failed(failure)) == [])
				#expect(machine.state == .failed(failure), "from \(state)")
			}
		}
	}

	/// Every failure of the start, and the reason the cover says for it.
	private static let reasons: [(failure: LocalPiFailure, reason: String)] = [
		(.copy, "Pi's files couldn't be set up."),
		(.node, "Pi's Node couldn't run."),
		(.notSpawned, "Pi's start command couldn't be run."),
		(.timedOut, "Pi took too long to start."),
		(.notAnswering, "Pi isn't answering."),
		(
			.roam(line: "pi-roam: it exited; see /tmp/server.log", log: URL(filePath: "/tmp/server.log")),
			"pi-roam: it exited; see /tmp/server.log"
		),
		(.roam(line: nil, log: nil), "Pi stopped while starting, without saying why."),
	]

	@Test(arguments: reasons)
	func aFailedStartSaysItsReason(_ failure: LocalPiFailure, _ reason: String) {
		#expect(failure.reason == reason)
	}

	@Test func aBundleWithoutAPayloadStartsNothing() {
		let (machine, effects) = Self.taking([.startAsked, .asked(answered: false)], payload: nil)
		#expect(machine.state == .unavailable)
		#expect(effects == [])
	}

	@Test func aStopRunsPiRoamStopFromEverySettledStateAndEndsStoppedWhateverItSaid() {
		for (state, events, payload, starting) in Self.states where !starting && state != .stopping && payload != nil {
			var (machine, _) = Self.taking(events, payload: payload)
			#expect(machine.take(.stopAsked) == [.stop(payload: Self.payload)], "from \(state)")
			#expect(machine.state == .stopping)
			#expect(machine.take(.stopEnded) == [])
			#expect(machine.state == .stopped)
		}
	}

	@Test func whileAStartOrAStopRunsNeitherIsAskedAnew() {
		for (state, events, payload, _) in Self.states where state.isBusy {
			for event in [LocalPiMachine.Event.startAsked, .stopAsked] {
				var (machine, _) = Self.taking(events, payload: payload)
				let before = machine
				#expect(machine.take(event) == [], "\(state) takes \(event)")
				#expect(machine == before)
			}
		}
		#expect(LocalPiState.stopping.isBusy && !LocalPiState.stopping.isStarting)
	}

	@Test func aBundleWithoutAPayloadStopsNothing() {
		var (machine, _) = Self.taking([.startAsked, .asked(answered: false)], payload: nil)
		#expect(machine.take(.stopAsked) == [])
		#expect(machine.state == .unavailable)
	}

	@Test func aPiLeftSwitchedOffIsStoppedFromTheLaunch() {
		let (machine, effects) = Self.taking([.leftOff])
		#expect(machine.state == .stopped)
		#expect(effects == [])
	}

	@Test func everyOtherEventInEveryStateChangesNothing() {
		// The transitions the table makes, as "<state> <event>": every other pair changes nothing.
		let made: Set<String> = [
			"idle startAsked", "attached startAsked", "unavailable startAsked", "started startAsked",
			"failed: copy startAsked", "stopped startAsked",
			"idle stopAsked", "attached stopAsked", "started stopAsked", "failed: copy stopAsked", "stopped stopAsked",
			"stopping stopEnded", "idle leftOff",
			"checking answered", "checking unanswered",
			"idle older", "attached older", "started older", "failed: copy older", "outdated notOlder", "starting gone",
			"outdated seenStopped", "outdated restartAsked",
			"outdated startAsked", "outdated stopAsked",
			"copying copied", "warming \(Self.copy.key) warmed", "starting startEnded",
			"copying failed", "warming \(Self.copy.key) failed", "starting failed",
		]
		for (state, events, payload, _) in Self.states {
			for (name, event) in Self.events where !made.contains("\(state) \(name)") {
				var (machine, _) = Self.taking(events, payload: payload)
				let before = machine
				#expect(machine.take(event) == [], "\(state) takes \(event)")
				#expect(machine == before, "\(state) takes \(event)")
			}
		}
	}
}

extension JSONDecoder {
	/// A decoder of ISO 8601 times, as `build.json` has them.
	static var iso8601: JSONDecoder {
		let decoder = JSONDecoder()
		decoder.dateDecodingStrategy = .iso8601
		return decoder
	}
}
