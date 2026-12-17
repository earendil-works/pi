// The confirmation of the menu bar item's Sign Out of Radius (RadiusAccountSignIn.swift): an alert of its own, as a
// window with no modal session (AlertWindow.swift), Cancel (Return: a destructive action is never the default, HIG
// "Alerts") or Sign Out. Its words are proposals until ERNDL-1213.

import AppKit

/// The confirmation of Sign Out of Radius.
@MainActor
enum SignOutAlert {
	/// The app's one window for the question.
	private static let window = AlertWindow()

	/// The question's alert.
	static func alert() -> NSAlert {
		let alert = NSAlert()
		alert.messageText = String(localized: "Sign Pi out of Radius?", bundle: .module)
		alert.informativeText = String(
			localized: "Pi disconnects from its Radius models, machines and remote access.", bundle: .module)
		alert.addButton(withTitle: String(localized: "Cancel", bundle: .module))
		alert.addButton(withTitle: String(localized: "Sign Out", bundle: .module)).hasDestructiveAction = true
		return alert
	}

	/// Asks; `answered` gets whether to sign out.
	static func confirm(_ answered: @escaping @MainActor (Bool) -> Void) {
		window.show(alert()) { response, _ in answered(response == .alertSecondButtonReturn) }
	}
}
