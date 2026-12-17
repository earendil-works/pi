// The background's model (Background.swift) over stand-in actions (StandInBackground.swift: no test registers a login
// item, opens the question, stops a Pi or changes the app's activation policy) and user defaults of the test's own: the
// app asks until the user defaults say otherwise (a person's answer with the checkbox, or the arguments domain of a
// test's launch, whose values are strings), and with the question stopped and no answer kept the Pis keep running; an
// answer with the checkbox is kept there; AppKit's last-window answer quits only when the table says so, the effects
// running otherwise; whether a Pi is on is asked at each moment; the answer's effects run in order; Stop quits once the
// Pis stopped; a launch at login closes SwiftUI's window and leaves the Dock, a reopen brings the app back into it
// (SwiftUI's reopen opens the window); a window opening from the menu bar brings the app back into the Dock and
// forward; the launch tells the login item, which only an answer touches; whether the login item waits for approval is
// read as a menu opens. The question's alert has its buttons and checkbox in that order.

import AppKit
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1)), .app) @MainActor struct BackgroundTests {
	@Test func theAppAsksUntilTheUserDefaultsSayOtherwiseAndAnAnswerWithTheCheckboxIsKept() async throws {
		let defaults = TestDefaults()
		defer { defaults.done() }
		let stand = StandInBackground()
		var background = Background(actions: stand.actions, defaults: defaults.defaults)
		#expect(background.machine == BackgroundMachine(question: .ask))
		background.launched(login: false, pisSwitchedOn: true)
		#expect(!background.lastWindowClosed())
		stand.answer(keepRunning: true, askAgain: true)
		#expect(defaults.defaults.object(forKey: Background.answerKey) == nil, "asked again: nothing to keep")
		background.quitChosen()
		stand.answer(keepRunning: false, askAgain: false)
		#expect(defaults.defaults.object(forKey: Background.askKey) as? Bool == false)
		#expect(defaults.defaults.object(forKey: Background.answerKey) as? Bool == false)
		try await until("the Pis' stop asked") { stand.happened.last == "stopPis" }
		stand.endStop()
		background = Background(actions: stand.actions, defaults: defaults.defaults)
		#expect(background.machine == BackgroundMachine(question: .answered(keepRunning: false)))
		// As the arguments domain gives it (`-askToKeepPiRunning NO`): a string, and no answer kept.
		defaults.defaults.set("NO", forKey: Background.askKey)
		defaults.defaults.removeObject(forKey: Background.answerKey)
		background = Background(actions: stand.actions, defaults: defaults.defaults)
		#expect(background.machine == BackgroundMachine(question: .answered(keepRunning: true)))
		defaults.defaults.set("NO", forKey: Background.answerKey)
		background = Background(actions: stand.actions, defaults: defaults.defaults)
		#expect(background.machine == BackgroundMachine(question: .answered(keepRunning: false)))
	}

	@Test func appKitsLastWindowAnswerQuitsOnlyWhenTheTableSaysSoTheEffectsRunningOtherwise() throws {
		let defaults = TestDefaults()
		defer { defaults.done() }
		defaults.defaults.set(false, forKey: Background.askKey)
		let stand = StandInBackground()
		let background = Background(actions: stand.actions, defaults: defaults.defaults)
		background.launched(login: false, pisSwitchedOn: true)
		#expect(!background.lastWindowClosed())
		#expect(stand.happened == ["dock false"])
		background.windowOpening()
		stand.clear()
		stand.pisOn = false
		#expect(background.lastWindowClosed(), "AppKit quits")
		#expect(stand.happened == [], "not twice")
	}

	@Test func theAnswersEffectsRunInOrderAndStopQuitsOnceThePisStopped() async throws {
		let defaults = TestDefaults()
		defer { defaults.done() }
		let stand = StandInBackground()
		stand.answer = (keepRunning: true, askAgain: true)
		let background = Background(actions: stand.actions, defaults: defaults.defaults)
		background.launched(login: false, pisSwitchedOn: true)
		#expect(!background.lastWindowClosed())
		#expect(stand.happened == ["ask", "dock false"])
		#expect(stand.loginItem.set == [true])
		stand.answer = (keepRunning: false, askAgain: true)
		background.quitChosen()
		try await until("the Pis' stop asked") { stand.happened.last == "stopPis" }
		#expect(stand.happened.suffix(2) == ["ask", "stopPis"])
		#expect(stand.loginItem.set == [true, false])
		stand.endStop()
		try await until("the app quit") { stand.happened.last == "terminate" }
	}

	@Test func whetherAPiIsOnIsAskedAtEachMoment() throws {
		let defaults = TestDefaults()
		defer { defaults.done() }
		let stand = StandInBackground()
		let background = Background(actions: stand.actions, defaults: defaults.defaults)
		background.launched(login: true, pisSwitchedOn: true)
		stand.clear()
		stand.pisOn = false
		background.quitChosen()
		#expect(stand.happened == ["terminate"], "none on: not asked")
	}

	@Test func aLaunchAtLoginClosesSwiftUIsWindowOutOfTheDockAndAReopenBringsTheAppBack() throws {
		let defaults = TestDefaults()
		defer { defaults.done() }
		let stand = StandInBackground()
		let background = Background(actions: stand.actions, defaults: defaults.defaults)
		background.launched(login: true, pisSwitchedOn: true)
		#expect(stand.happened == ["dock false", "closeWindows"])
		background.reopened()
		#expect(stand.happened == ["dock false", "closeWindows", "dock true"], "SwiftUI's reopen opens the window")
	}

	@Test func aWindowOpeningFromTheMenuBarBringsTheAppBackIntoTheDockAndForward() throws {
		let defaults = TestDefaults()
		defer { defaults.done() }
		let stand = StandInBackground()
		let background = Background(actions: stand.actions, defaults: defaults.defaults)
		background.launched(login: true, pisSwitchedOn: true)
		stand.clear()
		background.windowOpening()
		#expect(stand.happened == ["dock true", "activate"])
	}

	@Test func theLaunchTellsTheLoginItemAndOnlyAnAnswerTouchesIt() throws {
		let defaults = TestDefaults()
		defer { defaults.done() }
		defaults.defaults.set(false, forKey: Background.askKey)
		let stand = StandInBackground()
		let background = Background(actions: stand.actions, defaults: defaults.defaults)
		background.launched(login: false, pisSwitchedOn: true)
		_ = background.lastWindowClosed()
		background.quitChosen()
		#expect(stand.loginItem.launches == 1)
		#expect(stand.loginItem.set == [], "kept running unasked, yet never registered")
	}

	@Test func theQuestionsAlertHasKeepRunningFirstThenStopAndTheCheckbox() {
		let alert = BackgroundAlert.alert()
		#expect(alert.messageText == "Keep Pi servers running?")
		#expect(alert.buttons.map(\.title) == ["Keep Running", "Stop"])
		#expect(alert.showsSuppressionButton)
		#expect(alert.suppressionButton?.title == "Don't ask again")
	}
}

extension OnScreen {
	/// Posts menus' tracking, which other suites' directories follow.
	@Suite @MainActor struct BackgroundApprovalTests {
		@Test func whetherTheLoginItemWaitsForApprovalIsReadAsAMenuOpens() async throws {
			let defaults = TestDefaults()
			defer { defaults.done() }
			let stand = StandInBackground()
			stand.loginItem.status = .requiresApproval
			let background = Background(actions: stand.actions, defaults: defaults.defaults)
			#expect(!background.loginItemNeedsApproval, "not read yet")
			postNotification(NSMenu.didBeginTrackingNotification, object: NSMenu()).end()
			try await until("read") { background.loginItemNeedsApproval }
			// Approved in System Settings, say.
			stand.loginItem.status = .enabled
			background.menuOpened()
			#expect(!background.loginItemNeedsApproval)
		}
	}
}
