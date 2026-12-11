// The updater's state machine (UpdateMachine.swift), as tables with no clock: a failed start leaves updates
// unavailable; a downloaded update waits and schedules its reminder after the machine's patience; the same update
// again keeps its schedule and its question and takes the new install block, another one takes back the reminder and
// gets its own; an abort takes back the reminder; the reminder's time asks a numbered question; Restart to Update
// schedules the next reminder from the answer and then installs, Later only schedules it; Restart to Update in the
// menu installs and leaves the reminder as it is; an answer to an earlier question counts for nothing, also while a
// later one is open after an abort or another update; every other event in every state changes nothing; and the
// menus show each state as no update, ready or unavailable.

import Testing

@testable import PiKit

@Suite struct UpdateMachineTests {
	/// The machine's patience: not a week, so a week written into the machine shows.
	private static let patience = Duration.seconds(3 * 24 * 60 * 60)

	/// The install blocks of the tests' updates: update 2's, update 2's handed again (Sparkle gives a new block each
	/// time), and update 3's.
	fileprivate struct Installs {
		let first = UpdateInstall {}
		let again = UpdateInstall {}
		let other = UpdateInstall {}
	}

	/// Every state, by the events that reach it.
	enum From: String, CaseIterable {
		case noUpdate, unavailable, waiting, asking

		/// The events that reach the state.
		fileprivate func events(_ installs: Installs) -> [UpdateMachine.Event] {
			switch self {
			case .noUpdate: []
			case .unavailable: [.startFailed]
			case .waiting: [.downloaded(version: "2", install: installs.first)]
			case .asking: [.downloaded(version: "2", install: installs.first), .reminderDue]
			}
		}
	}

	/// Every event, an answer to the question asked and one to an earlier question among them.
	enum On: String, CaseIterable {
		case startFailed, sameUpdate, otherUpdate, aborted, reminderDue, restartAnswered, laterAnswered
		case earlierQuestionAnswered, restartAsked

		/// The event.
		fileprivate func event(_ installs: Installs) -> UpdateMachine.Event {
			switch self {
			case .startFailed: .startFailed
			case .sameUpdate: .downloaded(version: "2", install: installs.again)
			case .otherUpdate: .downloaded(version: "3", install: installs.other)
			case .aborted: .aborted
			case .reminderDue: .reminderDue
			case .restartAnswered: .answered(.restart, question: 1)
			case .laterAnswered: .answered(.later, question: 1)
			case .earlierQuestionAnswered: .answered(.restart, question: 0)
			case .restartAsked: .restartAsked
			}
		}
	}

	/// The transitions the machine makes: from a state on an event, the state it leads to and its effects.
	private static func transitions(
		_ installs: Installs
	) -> [(from: From, on: On, to: UpdateMachine.State, effects: [UpdateMachine.Effect])] {
		let waiting = UpdateMachine.WaitingUpdate(version: "2", install: installs.first, reminder: .scheduled)
		let asking = UpdateMachine.WaitingUpdate(version: "2", install: installs.first, reminder: .asking(question: 1))
		let again = UpdateMachine.WaitingUpdate(version: "2", install: installs.again, reminder: .scheduled)
		let other = UpdateMachine.WaitingUpdate(version: "3", install: installs.other, reminder: .scheduled)
		return [
			(.noUpdate, .startFailed, .unavailable, []),
			(.noUpdate, .sameUpdate, .ready(again), [.remind(after: patience)]),
			(.noUpdate, .otherUpdate, .ready(other), [.remind(after: patience)]),
			(.waiting, .sameUpdate, .ready(again), []),
			(.waiting, .otherUpdate, .ready(other), [.withdraw, .remind(after: patience)]),
			(.waiting, .aborted, .noUpdate, [.withdraw]),
			(.waiting, .reminderDue, .ready(asking), [.ask(question: 1)]),
			(.waiting, .restartAsked, .ready(waiting), [.install(installs.first)]),
			(
				.asking, .sameUpdate,
				.ready(
					UpdateMachine.WaitingUpdate(version: "2", install: installs.again, reminder: .asking(question: 1))),
				[]
			),
			(.asking, .otherUpdate, .ready(other), [.withdraw, .remind(after: patience)]),
			(.asking, .aborted, .noUpdate, [.withdraw]),
			(.asking, .restartAnswered, .ready(waiting), [.remind(after: patience), .install(installs.first)]),
			(.asking, .laterAnswered, .ready(waiting), [.remind(after: patience)]),
			(.asking, .restartAsked, .ready(asking), [.install(installs.first)]),
		]
	}

	/// A machine that took `events`, with the effects of the last.
	private static func taking(_ events: [UpdateMachine.Event]) -> (UpdateMachine, [UpdateMachine.Effect]) {
		var machine = UpdateMachine(patience: patience)
		var effects: [UpdateMachine.Effect] = []
		for event in events { effects = machine.take(event) }
		return (machine, effects)
	}

	@Test(arguments: From.allCases, On.allCases)
	func `each event leads where the table says, and any other changes nothing`(from: From, on: On) throws {
		let installs = Installs()
		var (machine, _) = Self.taking(from.events(installs))
		let before = machine
		let effects = machine.take(on.event(installs))
		guard let transition = Self.transitions(installs).first(where: { $0.from == from && $0.on == on }) else {
			#expect(effects == [])
			#expect(machine == before)
			return
		}
		#expect(machine.state == transition.to)
		#expect(effects == transition.effects)
	}

	@Test func `each question has a number of its own, so an earlier one's answer counts for nothing`() {
		let installs = Installs()
		var (machine, effects) = Self.taking(
			From.asking.events(installs) + [.answered(.later, question: 1), .reminderDue])
		#expect(effects == [.ask(question: 2)])
		let before = machine
		#expect(machine.take(.answered(.restart, question: 1)) == [])
		#expect(machine == before)
		#expect(
			machine.take(.answered(.restart, question: 2)) == [.remind(after: Self.patience), .install(installs.first)])
	}

	/// How a second question comes to be asked for another update.
	enum Replacement: String, CaseIterable {
		/// The first update went with an abort, then another was downloaded.
		case abortThenDownload
		/// Another update was downloaded over the first.
		case download

		/// The events that replace the update.
		fileprivate func events(_ installs: Installs) -> [UpdateMachine.Event] {
			switch self {
			case .abortThenDownload: [.aborted, .downloaded(version: "3", install: installs.other)]
			case .download: [.downloaded(version: "3", install: installs.other)]
			}
		}
	}

	@Test(arguments: Replacement.allCases)
	func `the first update's answer, coming while the next update's question is open, installs nothing`(
		replacement: Replacement
	) {
		let installs = Installs()
		var (machine, effects) = Self.taking(
			From.asking.events(installs) + replacement.events(installs) + [.reminderDue])
		#expect(effects == [.ask(question: 2)])
		let before = machine
		#expect(machine.take(.answered(.restart, question: 1)) == [])
		#expect(machine == before)
		#expect(
			machine.take(.answered(.restart, question: 2)) == [.remind(after: Self.patience), .install(installs.other)])
	}

	@Test(arguments: [
		(From.noUpdate, UpdateState.noUpdate), (.unavailable, .unavailable), (.waiting, .ready), (.asking, .ready),
	])
	func `the menus show each state as no update, ready or unavailable`(from: From, shown: UpdateState) {
		#expect(UpdateState(Self.taking(from.events(Installs())).0.state) == shown)
	}
}
