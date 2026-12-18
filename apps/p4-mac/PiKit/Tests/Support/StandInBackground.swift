// The background's actions (Background.swift) as the tests give them: each recorded by name, the question answered as
// the test says, the login item a stand-in (no test registers the app as a login item); the app's delegate made with
// them (PiAppDelegateTests, BackgroundTests), its link opener taking the tests' deep links with stand-in actions
// (StandInLinkActions.swift); and user defaults of a test's own (ThisMacSourceTests too).

import AppKit
import Foundation

@testable import PiKit

/// Background actions that record what they did, in order.
@MainActor
final class StandInBackground {
	/// What the actions did, in order: `closeWindows`, `dock true`, `activate`, `ask`, `terminate`, `stopPis`.
	private(set) var happened: [String] = []
	/// Whether a Pi of This Mac is on, as the test says.
	var pisOn = true
	/// Whether the Pis' stop returns: until then it waits.
	private var stopped: CheckedContinuation<Void, Never>?
	/// The answer the question gets at once (keep running, ask again); none: it waits for `answer`.
	var answer: (keepRunning: Bool, askAgain: Bool)?
	/// The question's answer, while it waits.
	private var waiting: (@MainActor (Bool, Bool) -> Void)?
	/// The login item.
	let loginItem = StandInLoginItem()

	/// The actions, recording here.
	var actions: Background.Actions {
		Background.Actions(
			closeWindows: { [self] in happened.append("closeWindows") },
			dock: { [self] in happened.append("dock \($0)") },
			activate: { [self] in happened.append("activate") },
			ask: { [self] answered in
				happened.append("ask")
				if let answer { answered(answer.keepRunning, answer.askAgain) } else { waiting = answered }
			},
			terminate: { [self] in happened.append("terminate") },
			pisOn: { [self] in pisOn },
			stopPis: { [self] in
				happened.append("stopPis")
				await withCheckedContinuation { stopped = $0 }
			},
			loginItem: loginItem)
	}

	/// Answers the question asked now.
	func answer(keepRunning: Bool, askAgain: Bool) {
		let answered = waiting
		waiting = nil
		answered?(keepRunning, askAgain)
	}

	/// Ends the Pis' stop under way.
	func endStop() {
		stopped?.resume()
		stopped = nil
	}

	/// Forgets what happened so far.
	func clear() {
		happened = []
	}
}

/// A login item that records whether it is registered.
@MainActor
final class StandInLoginItem: LoginItem {
	var status = LoginItemStatus.notRegistered
	/// What the model set, in order.
	private(set) var set: [Bool] = []
	/// How many launches it was told of.
	private(set) var launches = 0

	func set(registered: Bool) {
		set.append(registered)
		status = registered ? .enabled : .notRegistered
	}

	func launched() {
		launches += 1
	}
}

/// User defaults of a test's own, removed by `done`.
struct TestDefaults {
	let name = "pikit-tests-\(UUID().uuidString)"
	var defaults: UserDefaults { UserDefaults(suiteName: name)! }

	func done() {
		UserDefaults.standard.removePersistentDomain(forName: name)
	}
}

extension PiAppDelegate {
	/// A delegate of the starts, directory, move and updater given, its background running stand-in actions.
	///
	/// The background runs the actions of `background` and keeps its choices in `defaults`; the Radius account asks the
	/// default Pi's channel, and is never asked to sign out; the link opener takes the tests' deep links
	/// (`StandInLinkActions.scheme`).
	static func standIn(
		localPis: LocalPis, directory: PiDirectory, appMove: AppMove, updater: Updater?,
		background: StandInBackground = StandInBackground(), defaults: UserDefaults
	) -> PiAppDelegate {
		let background = Background(actions: background.actions, defaults: defaults)
		return PiAppDelegate(
			localPis: localPis, directory: directory, appMove: appMove, updater: updater, background: background,
			radiusAccount: RadiusAccountSignIn(channel: localPis.defaultPi.channel, confirmSignOut: { _ in }),
			windowOpener: WindowOpener(), windows: OpenWindows(),
			linkOpener: LinkOpener(
				defaultPi: localPis.defaultPi, directory: directory, scheme: StandInLinkActions.scheme,
				actions: StandInLinkActions().actions))
	}
}
