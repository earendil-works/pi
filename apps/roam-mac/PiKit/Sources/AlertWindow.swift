// An alert shown as a window of its own, with no modal session (`runModal()` would hold the main actor for as long as
// the alert stayed open), for the app's questions outside any window: whether to keep the Pi servers running
// (Background.swift), whether to sign the default Pi out of Radius (SignOutAlert.swift) and whether to restart a Pi an
// update left on an older build (ServerUpdate.swift). Its buttons answer through their actions, as the update's
// reminder's do (UpdateReminder.swift, which keeps its own: it floats and hides while another app is active). The app
// comes forward with it: the question may come from the menu bar item, whose click does not activate the app.

import AppKit

/// An alert as a window of its own, one question at a time.
@MainActor
final class AlertWindow: NSObject {
	/// The alert shown now, and who gets its answer.
	private(set) var shown: (alert: NSAlert, answered: @MainActor (NSApplication.ModalResponse, Bool) -> Void)?

	/// Shows `alert` at once, unless one is shown (then nothing); `answered` gets the button pressed (its modal
	/// response) and whether the suppression checkbox was checked, the moment the person answers.
	func show(_ alert: NSAlert, answered: @escaping @MainActor (NSApplication.ModalResponse, Bool) -> Void) {
		guard shown == nil else { return }
		for button in alert.buttons {
			button.target = self
			button.action = #selector(pressed(_:))
		}
		alert.layout()
		let window = alert.window
		window.center()
		NSApp.activate()
		window.makeKeyAndOrderFront(nil)
		shown = (alert, answered)
	}

	/// A button of the alert: its tag is its modal response.
	@objc private func pressed(_ button: NSButton) {
		guard let shown else { return }
		self.shown = nil
		shown.alert.window.orderOut(nil)
		shown.answered(NSApplication.ModalResponse(rawValue: button.tag), shown.alert.suppressionButton?.state == .on)
	}
}
