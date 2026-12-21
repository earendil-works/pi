// The question the app asks once a downloaded update has waited a week (UpdateMachine.swift; owner, 2026-12-08): "An
// update is ready. Restart Pi Roam to update?", Restart to Update or Later, asked only while Pi Roam is the active app
// (`Activation`; owner, 2026-12-08: never over another app's windows, and no Dock bounce). How the person sees it is
// one seam (`ReminderQuestion`, an alert now). It never blocks the app: the alert is a window of its own, with no modal
// session, so the app's other work, on the main actor too, goes on while it is open (`runModal()` would hold the main
// actor for as long as the alert stayed open). It stays over Pi Roam's windows and takes the keyboard, Return answering
// Restart to Update and Escape Later, and hides while another app is active (a click on a Pi Roam window would
// otherwise bury it for good). The answer is given the moment the person gives it, so the next week counts from there.
// And the question can be taken back: an update that went while it was asked leaves no question that would install
// another.

import AppKit

extension ReminderAnswer {
	/// The answer the reminder's alert gave: its first button is Restart to Update.
	init(_ response: NSApplication.ModalResponse) {
		self = response == .alertFirstButtonReturn ? .restart : .later
	}
}

/// Whether Pi Roam is the active app, which the reminder asks only while it is.
@MainActor
protocol Activation: AnyObject {
	/// Whether Pi Roam is the active app now.
	var isActive: Bool { get }
	/// Returns once Pi Roam became the active app, which it may have stopped being again by the time this returns;
	/// throws `CancellationError` if cancelled before.
	func activated() async throws
}

/// Pi Roam's activation as AppKit tells it.
@MainActor
final class AppActivation: Activation {
	var isActive: Bool { NSApp.isActive }

	func activated() async throws {
		let (activations, activated) = AsyncStream<Void>.makeStream()
		let observers = Observers(self)
		observers.observe(.didBecomeActive) { _ in activated.yield() }
		defer { observers.removeAll() }
		// The stream ends only when the task is cancelled.
		var iterator = activations.makeAsyncIterator()
		guard await iterator.next() != nil else { throw CancellationError() }
	}
}

/// How the reminder asks the person whether to restart now: one question at a time.
@MainActor
protocol ReminderQuestion: AnyObject {
	/// Asks; `answered` gets the answer the moment the person gives it, or `.later` once `withdraw` took the question
	/// back.
	func ask(_ answered: @escaping @MainActor (ReminderAnswer) -> Void)
	/// Takes back the question asked now, if one is: its update is gone.
	func withdraw()
}

/// The reminder as an alert, shown at once: the reminder asks only while Pi Roam is the active app.
@MainActor
final class ReminderAlert: NSObject, ReminderQuestion {
	/// The alert shown now, and who gets its answer.
	private(set) var shown: (alert: NSAlert, answered: @MainActor (ReminderAnswer) -> Void)?

	/// The reminder's alert: Restart to Update first (Return, as NSAlert gives its first button), Later second
	/// (Escape).
	static func alert() -> NSAlert {
		let alert = NSAlert()
		alert.messageText = String(
			localized: "An update is ready. Restart \(AppName.display) to update?", bundle: .module)
		alert.addButton(withTitle: String(localized: "Restart to Update", bundle: .module))
		alert.addButton(withTitle: String(localized: "Later", bundle: .module)).keyEquivalent = "\u{1b}"
		return alert
	}

	func ask(_ answered: @escaping @MainActor (ReminderAnswer) -> Void) {
		let alert = Self.alert()
		// The buttons answer here instead of ending a modal session: there is none.
		for button in alert.buttons {
			button.target = self
			button.action = #selector(pressed(_:))
		}
		alert.layout()
		let window = alert.window
		// Over Pi Roam's windows, so a click on one does not bury it, and gone while another app is active.
		window.level = .floating
		window.hidesOnDeactivate = true
		window.center()
		window.makeKeyAndOrderFront(nil)
		shown = (alert, answered)
	}

	func withdraw() {
		close(answering: .later)
	}

	/// A button of the alert: its tag is its modal response.
	@objc private func pressed(_ button: NSButton) {
		close(answering: ReminderAnswer(NSApplication.ModalResponse(rawValue: button.tag)))
	}

	/// Takes the alert away and gives `answer` to who waits for it.
	private func close(answering answer: ReminderAnswer) {
		guard let shown else { return }
		self.shown = nil
		shown.alert.window.orderOut(nil)
		shown.answered(answer)
	}
}
