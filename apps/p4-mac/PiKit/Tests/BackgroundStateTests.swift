// The background's table (BackgroundState.swift): the launch keeps SwiftUI's launch window unless it is the login
// item's, which closes it and stays in the background without its Dock icon while a Pi is left switched on and quits
// with none; with no Pi of This Mac on, the last window closing and the person's quit quit; with one on, both ask
// unless the person stopped the question, else the remembered answer applies: Keep Running goes on in the background (a
// closed last window) or quits (a quit), Stop stops the Pis and quits once they stopped; each answer remembers itself
// only when the checkbox stops the asking, registers the login item (Keep Running) or unregisters it (Stop), and goes
// on as the moment that asked says: a window opened meanwhile keeps the app in the Dock, its Pis stopped on Stop; while
// the app quits itself it asks nothing more; a window opening or a reopen brings the Dock icon back (SwiftUI's reopen
// opens the window). Only an answer touches the login item; every other event in every state changes nothing.

import Testing

@testable import PiKit

@Suite struct BackgroundStateTests {
	/// A table asking as `question` says that took `events`, with the effects of the last.
	private static func taking(
		_ events: [BackgroundMachine.Event], question: BackgroundQuestion = .ask
	) -> (BackgroundMachine, [BackgroundMachine.Effect]) {
		var machine = BackgroundMachine(question: question)
		var effects: [BackgroundMachine.Effect] = []
		for event in events { effects = machine.take(event) }
		return (machine, effects)
	}

	private static let launched = BackgroundMachine.Event.launched(login: false, pisSwitchedOn: true)
	private static let atLogin = BackgroundMachine.Event.launched(login: true, pisSwitchedOn: true)

	/// Every phase, as events reach it, and its name for the transitions below.
	private static let phases: [(name: String, events: [BackgroundMachine.Event], phase: BackgroundPhase)] = [
		("launching", [], .launching),
		("windows", [launched], .windows),
		("asking background", [launched, .lastWindowClosed(pisOn: true)], .asking(then: .background)),
		(
			"asking windows", [launched, .lastWindowClosed(pisOn: true), .windowOpening],
			.asking(then: .windows)
		),
		("asking quit", [launched, .quitChosen(pisOn: true)], .asking(then: .quit)),
		("background", [atLogin], .background),
		(
			"stopping", [launched, .lastWindowClosed(pisOn: true), .answered(keepRunning: false, askAgain: true)],
			.stopping
		),
		("ending", [launched, .lastWindowClosed(pisOn: false)], .ending),
	]

	/// Every event, by a name for the transitions below.
	private static let events: [(name: String, event: BackgroundMachine.Event)] = [
		("launched", launched), ("lastWindowClosed", .lastWindowClosed(pisOn: true)),
		("quitChosen", .quitChosen(pisOn: true)), ("answered", .answered(keepRunning: true, askAgain: true)),
		("windowOpening", .windowOpening), ("reopened", .reopened), ("pisStopped", .pisStopped),
	]

	@Test func everyPhaseIsReachedAsListed() {
		for (name, events, phase) in Self.phases {
			#expect(Self.taking(events).0.phase == phase, "\(name)")
		}
	}

	@Test func theLaunchKeepsSwiftUIsWindowUnlessItIsTheLoginItemsWhichClosesItOrQuits() {
		let cases: [(login: Bool, on: Bool, phase: BackgroundPhase, effects: [BackgroundMachine.Effect])] = [
			(false, true, .windows, []),
			(false, false, .windows, []),
			(true, true, .background, [.dock(false), .closeWindows]),
			(true, false, .ending, [.terminate]),
		]
		for (login, on, phase, effects) in cases {
			let (machine, made) = Self.taking([.launched(login: login, pisSwitchedOn: on)])
			#expect(machine.phase == phase, "login \(login), on \(on)")
			#expect(made == effects, "login \(login), on \(on)")
		}
	}

	@Test func withNoPiOnTheLastWindowClosingAndThePersonsQuitQuitUnasked() {
		for question in [BackgroundQuestion.ask, .answered(keepRunning: true), .answered(keepRunning: false)] {
			for event in [BackgroundMachine.Event.lastWindowClosed(pisOn: false), .quitChosen(pisOn: false)] {
				let (machine, effects) = Self.taking([Self.launched, event], question: question)
				#expect(effects == [.terminate], "\(question) \(event)")
				#expect(machine.phase == .ending)
			}
		}
		let (machine, effects) = Self.taking([Self.atLogin, .quitChosen(pisOn: false)])
		#expect(effects == [.terminate], "from the background")
		#expect(machine.phase == .ending)
	}

	@Test func withAPiOnBothAskUnlessStoppedElseTheRememberedAnswerApplies() {
		let cases: [(start: BackgroundMachine.Event, event: BackgroundMachine.Event, keep: BackgroundPhase)] = [
			(Self.launched, .lastWindowClosed(pisOn: true), .background),
			(Self.launched, .quitChosen(pisOn: true), .ending),
			(Self.atLogin, .quitChosen(pisOn: true), .ending),
		]
		for (start, event, keep) in cases {
			#expect(Self.taking([start, event]).1 == [.ask], "\(start) \(event)")
			var (machine, effects) = Self.taking([start, event], question: .answered(keepRunning: true))
			#expect(machine.phase == keep, "\(start) \(event)")
			#expect(effects == (keep == .background ? [.dock(false)] : [.terminate]), "\(start) \(event)")
			(machine, effects) = Self.taking([start, event], question: .answered(keepRunning: false))
			#expect(machine.phase == .stopping, "\(start) \(event)")
			#expect(effects == [.stopPis], "\(start) \(event)")
			#expect(machine.take(.pisStopped) == [.terminate], "quits once they stopped")
			#expect(machine.phase == .ending)
		}
	}

	@Test func eachAnswerSetsTheLoginItemThenGoesOnAsTheMomentThatAskedSays() {
		let closed: [BackgroundMachine.Event] = [Self.launched, .lastWindowClosed(pisOn: true)]
		let cases:
			[(
				events: [BackgroundMachine.Event], keep: Bool, phase: BackgroundPhase,
				effects: [BackgroundMachine.Effect]
			)] = [
				(closed, true, .background, [.loginItem(true), .dock(false)]),
				(closed, false, .stopping, [.loginItem(false), .stopPis]),
				(closed + [.windowOpening], true, .windows, [.loginItem(true)]),
				(closed + [.windowOpening], false, .windows, [.loginItem(false), .stopPis]),
				([Self.launched, .quitChosen(pisOn: true)], true, .ending, [.loginItem(true), .terminate]),
				([Self.launched, .quitChosen(pisOn: true)], false, .stopping, [.loginItem(false), .stopPis]),
				([Self.atLogin, .quitChosen(pisOn: true)], true, .ending, [.loginItem(true), .terminate]),
			]
		for (events, keep, phase, effects) in cases {
			for askAgain in [true, false] {
				var (machine, _) = Self.taking(events)
				#expect(machine.take(.answered(keepRunning: keep, askAgain: askAgain)) == effects, "\(events) \(keep)")
				#expect(machine.phase == phase, "\(events) \(keep)")
				#expect(machine.question == (askAgain ? .ask : .answered(keepRunning: keep)), "remembered when stopped")
			}
		}
	}

	@Test func aStopAnsweredWithAWindowOpenedMeanwhileStopsThePisAndTheAppStays() {
		var (machine, _) = Self.taking([Self.launched, .lastWindowClosed(pisOn: true), .windowOpening])
		_ = machine.take(.answered(keepRunning: false, askAgain: true))
		#expect(machine.take(.pisStopped) == [], "no quit")
		#expect(machine.phase == .windows)
	}

	@Test func whileTheAppQuitsItselfItAsksNothingMore() {
		// The quit closes what windows are left: the last window closing again asks nothing.
		for name in ["stopping", "ending"] {
			guard let (_, events, _) = Self.phases.first(where: { $0.name == name }) else { continue }
			var (machine, _) = Self.taking(events)
			#expect(machine.take(.lastWindowClosed(pisOn: true)) == [], "\(name)")
			#expect(machine.take(.quitChosen(pisOn: true)) == [], "\(name)")
		}
	}

	@Test func aWindowOpeningOrAReopenBringsTheDockIconBack() {
		var (machine, effects) = Self.taking([Self.atLogin, .windowOpening])
		#expect(machine.phase == .windows)
		#expect(effects == [.dock(true)])
		#expect(Self.taking([Self.launched, .windowOpening]).1 == [], "in the Dock already")
		(machine, effects) = Self.taking([Self.atLogin, .reopened])
		#expect(machine.phase == .windows)
		#expect(effects == [.dock(true)], "SwiftUI's reopen opens the window")
		#expect(Self.taking([Self.launched, .reopened]).1 == [], "in the Dock already")
	}

	@Test func everyOtherEventInEveryStateChangesNothingAndOnlyAnswersTouchTheLoginItem() {
		// The transitions the table makes, as "<phase> <event>": every other pair changes nothing.
		let made: Set<String> = [
			"launching launched",
			"windows lastWindowClosed", "windows quitChosen",
			"asking background answered", "asking background windowOpening",
			"asking windows answered",
			"asking quit answered",
			"background quitChosen", "background windowOpening", "background reopened",
			"stopping pisStopped",
		]
		let questions = [BackgroundQuestion.ask, .answered(keepRunning: true), .answered(keepRunning: false)]
		for (phase, events, listed) in Self.phases {
			for question in questions {
				// A remembered answer leads some events elsewhere: each phase is checked where it is reached.
				guard Self.taking(events, question: question).0.phase == listed else { continue }
				for (name, event) in Self.events {
					var (machine, _) = Self.taking(events, question: question)
					let before = machine
					let effects = machine.take(event)
					let touches = effects.contains { if case .loginItem = $0 { true } else { false } }
					#expect(!touches || name == "answered", "\(phase) \(name)")
					guard !made.contains("\(phase) \(name)") else { continue }
					#expect(effects == [], "\(phase) takes \(name)")
					#expect(machine == before, "\(phase) takes \(name)")
				}
			}
		}
	}
}
