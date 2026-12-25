// The question after an update of the app that found a Pi running from the runtime before it (LocalPiState.swift's
// `outdated`): "Restart Pi to finish updating?". Sparkle replaces the app and leaves the Pi server running, as it runs
// from a copy of its own; until it restarts, its agents, page and fixes are the old version's.
//
// It is the person's decision: a restart ends a command an agent runs just then (a model's answer is asked for again,
// an approval keeps waiting). Asked once per launch, as the first outdated Pi is found, for all of them: Restart Now
// restarts those found by then and each found later in the launch (the directory of Pis lists the named ones a moment
// after the default Pi is found), once each, so one whose restart fails is not restarted over and over; Later leaves
// them running. The app menu and the menu bar item keep Restart Pi to Update while one is outdated (AppKit's and
// SwiftUI's items of the same words, UpdateCommands.swift, MenuBarItem.swift).

import AppKit

/// The question whether to restart the Pis an update left on an older build.
@MainActor
enum ServerUpdate {
	/// Follows `localPis` for the app's life and asks once through `ask`, which gives the answer: restart now.
	static func follow(
		_ localPis: LocalPis,
		ask: @escaping @MainActor (_ answered: @escaping @MainActor (Bool) -> Void) -> Void = ServerUpdateAlert.ask
	) {
		var asked = false
		/// The Pis Restart Now restarted; none before that answer.
		var restarted: Set<Pi.ID>?
		_ = localPis.follow { [weak localPis] id, state in
			guard state == .outdated else { return }
			if restarted?.insert(id).inserted == true {
				// After this change reached every follower.
				Task { localPis?.start(of: id)?.restartAsked() }
			}
			guard !asked else { return }
			asked = true
			ask { restart in
				guard restart, let localPis else { return }
				restarted = Set(localPis.outdated)
				localPis.restartOutdated()
			}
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
