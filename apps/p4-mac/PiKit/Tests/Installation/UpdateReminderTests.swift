// The reminder's question as an alert (UpdateReminder.swift): it says "An update is ready. Restart Pi to update?" with
// Restart to Update first, on Return, and Later, on Escape; it is shown at once, over Pi's windows, hiding while
// another app is active (Opus, review round 3), without blocking the main actor (Opus, review round 2:
// `runModal()` held it for as long as the alert stayed open); its buttons and the keys Return and Escape answer;
// withdrawn, it goes away and answers Later. Every alert a test opens is taken away when the test ends, also when it
// fails (Opus, review round 3: one left on screen ended the test process early, with exit status 0). Pi's activation is
// AppKit's: whether Pi is active, and AppKit's word that it became so ends the wait for it, by returning; a wait
// cancelled before throws.
//
// Not pinned (Astra and Opus, review round 4): that the alert becomes the key window (`makeKeyAndOrderFront`), and that
// `AppActivation.isActive` answers true while Pi is active. Both need the tests' process to be the active app, and
// `swift test`'s process cannot become one: made a regular app and asked to activate (`NSApp.activate()`, also
// ignoring other apps), it stays inactive (measured, 20 s). The UI tests run Debug builds, which have no updater.

import AppKit
import Testing

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct ReminderAlertTests {
		init() {
			// The tests' process is no app until something makes it one (Astra, review round 3: alone,
			// `NSApp` was nil).
			_ = NSApplication.shared
		}

		@Test func theAlertOffersRestartToUpdateOnReturnAndLaterOnEscape() {
			let alert = ReminderAlert.alert()
			#expect(alert.messageText == "An update is ready. Restart Pi to update?")
			#expect(alert.buttons.map(\.title) == ["Restart to Update", "Later"])
			#expect(alert.buttons.map(\.keyEquivalent) == ["\r", "\u{1b}"])
			#expect(ReminderAnswer(.alertFirstButtonReturn) == .restart)
			#expect(ReminderAnswer(.alertSecondButtonReturn) == .later)
		}

		/// Asks `question`, gives `body` the alert shown and what answered it so far, and takes the alert away after,
		/// also after a failure.
		private func asking(
			_ question: ReminderAlert, _ body: (NSAlert, @MainActor () -> ReminderAnswer?) async throws -> Void
		) async throws {
			var answer: ReminderAnswer?
			question.ask { answer = $0 }
			let alert = try #require(question.shown?.alert)
			defer {
				question.withdraw()
				alert.window.orderOut(nil)
			}
			try await body(alert, { answer })
		}

		@Test(arguments: [(0, ReminderAnswer.restart), (1, .later)])
		func itAsksWithoutBlockingTheMainActorAndItsButtonsAnswer(_ button: Int, _ expected: ReminderAnswer)
			async throws
		{
			try await asking(ReminderAlert()) { alert, answer in
				#expect(alert.window.isVisible)
				#expect(alert.window.level == .floating, "over Pi's windows")
				#expect(alert.window.hidesOnDeactivate, "never over another app's")
				#expect(await Task { @MainActor in "ran" }.value == "ran", "the main actor runs other work meanwhile")
				alert.buttons[button].performClick(nil)
				#expect(answer() == expected)
				#expect(!alert.window.isVisible, "and the alert is gone")
			}
		}

		@Test(arguments: [("\r", ReminderAnswer.restart), ("\u{1b}", .later)])
		func returnAndEscapeAnswer(_ key: String, _ expected: ReminderAnswer) async throws {
			try await asking(ReminderAlert()) { alert, answer in
				let press = try #require(
					NSEvent.keyEvent(
						with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
						windowNumber: alert.window.windowNumber,
						context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false,
						keyCode: key == "\r" ? 36 : 53))
				#expect(alert.window.performKeyEquivalent(with: press))
				#expect(answer() == expected)
			}
		}

		@Test func aWithdrawnQuestionGoesAwayAndAnswersLater() async throws {
			let question = ReminderAlert()
			try await asking(question) { alert, answer in
				question.withdraw()
				#expect(answer() == .later)
				#expect(!alert.window.isVisible)
				question.withdraw()
				#expect(answer() == .later, "once")
			}
		}

		@Test func piIsActiveAsAppKitSaysAndBecomingActiveEndsTheWait() async throws {
			let activation = AppActivation()
			// The tests' process is never active (above): this pins that the answer is AppKit's, not a constant true.
			#expect(activation.isActive == NSApp.isActive)
			var started = false
			var ended = false
			let waiting = Task {
				started = true
				// Ended only by returning, not by throwing (Astra, review round 5).
				do {
					try await activation.activated()
					ended = true
				} catch {}
			}
			defer { waiting.cancel() }
			// It waits, until AppKit's word (Astra, review round 6: one returning at once passed). Nothing else posts
			// that word in this process: a wait that returned on its own would have ended within these turns of
			// the main actor.
			try await until("the wait started") { started }
			for _ in 0..<20 { await Task.yield() }
			try await Task.sleep(for: .milliseconds(100))
			#expect(!ended, "still waiting before AppKit's word")
			// AppKit's word ends the wait; said again until the wait, which starts on a later turn of the main actor,
			// heard it.
			try await until("the wait ended") {
				NotificationCenter.default.post(name: NSApplication.didBecomeActiveNotification, object: NSApp)
				return ended
			}
		}

		@Test func `a wait for Pi to become active that is cancelled throws CancellationError`() async throws {
			let activation = AppActivation()
			var started = false
			var ended = false
			var thrown: (any Error)?
			let waiting = Task {
				started = true
				do { try await activation.activated() } catch { thrown = error }
				ended = true
			}
			defer { waiting.cancel() }
			try await until("the wait started") { started }
			waiting.cancel()
			try await until("the wait ended") { ended }
			#expect(thrown is CancellationError)
		}
	}
}
