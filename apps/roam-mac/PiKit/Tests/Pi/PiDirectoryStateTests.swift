// The directory's table (PiDirectoryState.swift), row by row, for a directory of two sources: nothing refreshes while
// waiting, the launch's end refreshes every source; while loading, activation and a menu opening are covered by the
// load, an ask and a start's or stop's end ask each source once more; each source's first refresh ended makes it ready,
// where activation, a menu opening, an ask and a start's or stop's end refresh every source; a request during a
// source's run makes it stale, and a stale run runs once more as it ends; every other event in every state changes
// nothing.

import Testing

@testable import PiKit

@Suite struct PiDirectoryStateTests {
	private typealias Machine = PiDirectoryMachine

	/// A table of two sources that took `events`, with the effects of the last.
	private static func taking(_ events: [Machine.Event]) -> (Machine, [Machine.Effect]) {
		var machine = Machine(sources: 2)
		var effects: [Machine.Effect] = []
		for event in events { effects = machine.take(event) }
		return (machine, effects)
	}

	/// Every state of two sources, by a name for the transitions below, as events reach it.
	private static let states:
		[(name: String, phase: Machine.Phase, sources: [Machine.Refresh], events: [Machine.Event])] = [
			("waiting", .waiting, [.idle, .idle], []),
			(
				"loading", .loading(pending: [0, 1]), [.refreshing(stale: false), .refreshing(stale: false)],
				[.launched]
			),
			(
				"loading stale", .loading(pending: [0, 1]), [.refreshing(stale: true), .refreshing(stale: true)],
				[.launched, .asked]
			),
			(
				"loading one", .loading(pending: [1]), [.idle, .refreshing(stale: false)],
				[.launched, .refreshed(source: 0)]
			),
			("ready", .ready, [.idle, .idle], [.launched, .refreshed(source: 0), .refreshed(source: 1)]),
			(
				"ready refreshing", .ready, [.refreshing(stale: false), .refreshing(stale: false)],
				[.launched, .refreshed(source: 0), .refreshed(source: 1), .asked]
			),
			(
				"ready stale", .ready, [.refreshing(stale: true), .refreshing(stale: true)],
				[.launched, .refreshed(source: 0), .refreshed(source: 1), .asked, .asked]
			),
		]

	/// Every event, by a name for the transitions below.
	private static let events: [(name: String, event: Machine.Event)] = [
		("launched", .launched), ("activated", .activated), ("menuOpened", .menuOpened), ("asked", .asked),
		("settled", .settled), ("refreshed 0", .refreshed(source: 0)), ("refreshed 1", .refreshed(source: 1)),
		("refreshed 2", .refreshed(source: 2)),
	]

	@Test func everyStateIsReachedAsListed() {
		for (name, phase, sources, events) in Self.states {
			let (machine, _) = Self.taking(events)
			#expect(machine.phase == phase, "\(name)")
			#expect(machine.sources == sources, "\(name)")
		}
	}

	@Test func nothingRefreshesWhileWaitingTheLaunchsEndRefreshesEverySource() {
		for (name, event) in Self.events where event != .launched {
			var (machine, _) = Self.taking([])
			#expect(machine.take(event) == [], "\(name)")
			#expect(machine == Machine(sources: 2), "\(name)")
		}
		let (machine, effects) = Self.taking([.launched])
		#expect(machine.phase == .loading(pending: [0, 1]))
		#expect(effects == [.refresh(source: 0), .refresh(source: 1)])
	}

	@Test func aDirectoryOfNoSourcesIsReadyOnceLaunched() {
		var machine = Machine(sources: 0)
		#expect(machine.take(.launched) == [])
		#expect(machine.phase == .ready)
	}

	@Test func whileLoadingActivationAndAMenuOpeningAreCoveredByTheLoad() {
		for event in [Machine.Event.activated, .menuOpened] {
			var (machine, _) = Self.taking([.launched])
			let before = machine
			#expect(machine.take(event) == [])
			#expect(machine == before)
		}
	}

	@Test func whileLoadingAnAskOrTheStartsEndAsksEachSourceOnceMore() {
		for event in [Machine.Event.asked, .settled] {
			var (machine, _) = Self.taking([.launched, .refreshed(source: 0)])
			#expect(machine.take(event) == [.refresh(source: 0)], "\(event)")
			#expect(machine.sources == [.refreshing(stale: false), .refreshing(stale: true)], "\(event)")
			#expect(machine.phase == .loading(pending: [1]), "\(event)")
		}
	}

	@Test func eachSourcesFirstRefreshEndedMakesItReady() {
		var (machine, _) = Self.taking([.launched])
		#expect(machine.take(.refreshed(source: 1)) == [])
		#expect(machine.phase == .loading(pending: [0]))
		#expect(machine.take(.refreshed(source: 0)) == [])
		#expect(machine.phase == .ready)
	}

	@Test func aStaleFirstRefreshEndedCountsAsEndedAndRunsOnceMore() {
		var (machine, _) = Self.taking([.launched, .asked])
		#expect(machine.take(.refreshed(source: 0)) == [.refresh(source: 0)])
		#expect(machine.phase == .loading(pending: [1]))
		#expect(machine.sources[0] == .refreshing(stale: false))
	}

	@Test func whenReadyActivationAMenuAnAskAndTheStartsEndRefreshEverySource() {
		for event in [Machine.Event.activated, .menuOpened, .asked, .settled] {
			var (machine, _) = Self.taking([.launched, .refreshed(source: 0), .refreshed(source: 1)])
			#expect(machine.take(event) == [.refresh(source: 0), .refresh(source: 1)], "\(event)")
			#expect(machine.sources == [.refreshing(stale: false), .refreshing(stale: false)], "\(event)")
		}
	}

	@Test func aRequestDuringARunMakesItStaleARunEndingStaleRunsOnceMore() {
		for event in [Machine.Event.activated, .menuOpened, .asked, .settled] {
			var (machine, _) = Self.taking([.launched, .refreshed(source: 0), .refreshed(source: 1), .asked])
			#expect(machine.take(event) == [], "\(event)")
			#expect(machine.take(event) == [], "a burst is one more run")
			#expect(machine.sources == [.refreshing(stale: true), .refreshing(stale: true)], "\(event)")
			#expect(machine.take(.refreshed(source: 0)) == [.refresh(source: 0)])
			#expect(machine.sources == [.refreshing(stale: false), .refreshing(stale: true)])
			#expect(machine.take(.refreshed(source: 0)) == [])
			#expect(machine.sources == [.idle, .refreshing(stale: true)])
		}
	}

	@Test func everyOtherEventInEveryStateChangesNothing() {
		// The transitions the table makes, as "<state> <event>": every other pair changes nothing.
		let made: Set<String> = [
			"waiting launched",
			"loading asked", "loading settled", "loading refreshed 0", "loading refreshed 1",
			"loading stale refreshed 0", "loading stale refreshed 1",
			"loading one asked", "loading one settled", "loading one refreshed 1",
			"ready activated", "ready menuOpened", "ready asked", "ready settled",
			"ready refreshing activated", "ready refreshing menuOpened", "ready refreshing asked",
			"ready refreshing settled", "ready refreshing refreshed 0", "ready refreshing refreshed 1",
			"ready stale refreshed 0", "ready stale refreshed 1",
		]
		for (state, _, _, events) in Self.states {
			for (name, event) in Self.events where !made.contains("\(state) \(name)") {
				var (machine, _) = Self.taking(events)
				let before = machine
				#expect(machine.take(event) == [], "\(state) takes \(name)")
				#expect(machine == before, "\(state) takes \(name)")
			}
		}
	}
}
