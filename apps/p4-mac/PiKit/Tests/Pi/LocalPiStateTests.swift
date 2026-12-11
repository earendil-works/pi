// The start's table (LocalPiState.swift): a start asks the socket; a running Pi is used as it is; with none the runtime
// is copied and the login environment read, the copy's Node run once, then `p4 start` in that environment, each step's
// failure ending the start with it; a bundle without a payload starts nothing; a start is asked for anew from every
// settled state, and is the same start while one runs; every other event in every state changes nothing.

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
		filePath: "/Applications/Pi.app/Contents/Resources/runtime", directoryHint: .isDirectory)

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

	/// Every state, as events reach it (and whether it is the table of a bundle without a payload).
	private static let states: [(state: LocalPiState, events: [LocalPiMachine.Event], payload: URL?)] = [
		(.idle, [], payload),
		(.checking, [.startAsked], payload),
		(.attached, [.startAsked, .asked(answered: true)], payload),
		(.unavailable, [.startAsked, .asked(answered: false)], nil),
		(.copying, [.startAsked, .asked(answered: false)], payload),
		(
			.warming(copy, environment: environment),
			[.startAsked, .asked(answered: false), .copied(copy, environment: environment)], payload
		),
		(.starting, [.startAsked, .asked(answered: false), .copied(copy, environment: environment), .warmed], payload),
		(
			.started,
			[.startAsked, .asked(answered: false), .copied(copy, environment: environment), .warmed, .startEnded],
			payload
		),
		(.failed(.copy), [.startAsked, .asked(answered: false), .failed(.copy)], payload),
	]

	/// Every event, by a name for the transitions below.
	private static let events: [(name: String, event: LocalPiMachine.Event)] = [
		("startAsked", .startAsked), ("answered", .asked(answered: true)), ("unanswered", .asked(answered: false)),
		("copied", .copied(copy, environment: environment)), ("warmed", .warmed), ("startEnded", .startEnded),
		("failed", .failed(.timedOut)),
	]

	@Test func everyStateIsReachedAsListed() {
		for (state, events, payload) in Self.states {
			#expect(Self.taking(events, payload: payload).0.state == state)
		}
	}

	@Test func aStartAsksTheSocketFromEverySettledState() {
		for (state, events, payload) in Self.states where !state.isStarting {
			var (machine, _) = Self.taking(events, payload: payload)
			#expect(machine.take(.startAsked) == [.ask], "from \(state)")
			#expect(machine.state == .checking)
		}
	}

	@Test func aRunningPiIsUsedAsItIs() {
		let (machine, effects) = Self.taking([.startAsked, .asked(answered: true)])
		#expect(machine.state == .attached)
		#expect(effects == [])
	}

	@Test func withNoPiTheRuntimeIsCopiedItsNodeRunOnceThenP4StartedInTheLoginEnvironment() {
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
			.copy, .node, .timedOut,
			.p4(line: "p4: it exited; see /tmp/server.log", log: URL(filePath: "/tmp/server.log")),
		]
		for (state, events, payload) in Self.states where state.isStarting && state != .checking {
			for failure in failures {
				var (machine, _) = Self.taking(events, payload: payload)
				#expect(machine.take(.failed(failure)) == [])
				#expect(machine.state == .failed(failure), "from \(state)")
			}
		}
	}

	@Test func aBundleWithoutAPayloadStartsNothing() {
		let (machine, effects) = Self.taking([.startAsked, .asked(answered: false)], payload: nil)
		#expect(machine.state == .unavailable)
		#expect(effects == [])
	}

	@Test func everyOtherEventInEveryStateChangesNothing() {
		// The transitions the table makes, as "<state> <event>": every other pair changes nothing.
		let made: Set<String> = [
			"idle startAsked", "attached startAsked", "unavailable startAsked", "started startAsked",
			"failed: copy startAsked",
			"checking answered", "checking unanswered",
			"copying copied", "warming \(Self.copy.key) warmed", "starting startEnded",
			"copying failed", "warming \(Self.copy.key) failed", "starting failed",
		]
		for (state, events, payload) in Self.states {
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
