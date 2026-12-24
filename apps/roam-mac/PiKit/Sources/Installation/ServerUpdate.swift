// The question after an update of the app that found a Pi running from the runtime before it (LocalPiState.swift's
// `outdated`): "Restart Pi to finish updating?". Sparkle replaces the app and leaves the Pi server running, as it runs
// from a copy of its own; until it restarts, its agents, page and fixes are the old version's.
//
// It is the person's decision: a restart ends a command an agent runs just then (a model's answer is asked for again,
// an approval keeps waiting). Asked once per launch, however many Pis are outdated: Restart Now restarts them all,
// Later leaves them running. The app menu and the menu bar item keep Restart Pi to Update while one is (AppKit's and
// SwiftUI's items of the same words, UpdateCommands.swift, MenuBarItem.swift).

import AppKit

/// Asks once whether to restart the Pis an update left on an older build.
@MainActor
final class ServerUpdate {
	/// Whether the question was asked in this launch.
	private var asked = false

	/// Follows `localPis` for the app's life and asks through `ask`, which gives the answer: restart now.
	init(
		localPis: LocalPis,
		ask: @escaping @MainActor (_ answered: @escaping @MainActor (Bool) -> Void) -> Void = ServerUpdateAlert.ask
	) {
		_ = localPis.follow { [self, weak localPis] _, state in
			guard state == .outdated, !asked else { return }
			asked = true
			ask { restart in if restart { localPis?.restartOutdated() } }
		}
	}
}

/// The question as an alert of its own (AlertWindow.swift): Restart Now (Return) or Later (Escape).
@MainActor
enum ServerUpdateAlert {
	/// The app's one window for the question.
	private static let window = AlertWindow()

	/// The question's alert: Restart Now first (Return, as NSAlert gives its first button), Later second.
	static func alert() -> NSAlert {
		let alert = NSAlert()
		alert.messageText = String(localized: "Restart Pi to finish updating?", bundle: .module)
		alert.informativeText = String(
			localized: "Pi still runs the previous version. Commands your agents are running may be interrupted.",
			bundle: .module)
		alert.addButton(withTitle: String(localized: "Restart Now", bundle: .module))
		alert.addButton(withTitle: String(localized: "Later", bundle: .module)).keyEquivalent = "\u{1b}"
		return alert
	}

	/// Asks; `answered` gets whether to restart now the moment the person answers.
	static func ask(_ answered: @escaping @MainActor (Bool) -> Void) {
		window.show(alert()) { response, _ in answered(response == .alertFirstButtonReturn) }
	}
}
