// The link opener's actions (LinkOpener.swift) as the tests give them: each recorded, a page opened by its Pi and
// route, a link that opened nothing with its reason, instead of a window or the app stepping back: LinkOpenerTests and
// the app's delegate made for the tests (StandInBackground.swift) read them; and the URL scheme of the tests' deep
// links (`scheme`).

@testable import PiKit

/// Link actions that record what they did, in order.
@MainActor
final class StandInLinkActions {
	/// What a link did.
	enum Did: Equatable {
		/// Opened the page.
		case opened(LinkedPage)
		/// Opened nothing, for the reason.
		case openedNothing(LinkFailure)
	}

	/// The URL scheme of the tests' deep links, in place of the app's bundle identifier.
	nonisolated static let scheme = "com.earendil.pi.test"

	/// What the links did, in order.
	private(set) var did: [Did] = []

	/// The actions, recording here.
	var actions: LinkOpener.Actions {
		LinkOpener.Actions(
			open: { [self] page in did.append(.opened(page)) },
			openedNothing: { [self] failure in did.append(.openedNothing(failure)) })
	}
}
