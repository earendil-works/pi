// Where the page may go, as the window's state allows it (`WindowState.navigations`): while the window opens the
// sign-in, only the load of `/_p4/signed-in`; while it connects, checks or redeems, nothing; once signed in, the Pi's
// own pages but `/_p4/signed-in` (Back from the root would land on a document that never says `ready`). A link to
// another site a person follows opens in the person's browser, as a browser would open it in another tab. A page's
// script that goes to another site opens nothing (as the Windows app, which opens outside only what a person started):
// WebKit tells a link followed apart, not a script's click on one. Frames inside the page are the page's business (its
// own content security policy decides), never a reason to open the browser.

import Foundation
import WebKit

@MainActor
final class PageNavigation: WebPage.NavigationDeciding {
	/// The navigations the window's state allows; none before the window model sets it.
	var allowed = WindowState.Navigations.none
	/// Opens a link to another site: in the person's browser (the window model's default).
	private let open: @MainActor (URL) -> Void

	/// Keeps the window where its state allows, giving links to other sites to `open`.
	init(open: @escaping @MainActor (URL) -> Void) {
		self.open = open
	}

	func decidePolicy(for action: WebPage.NavigationAction, preferences: inout WebPage.NavigationPreferences) async
		-> WKNavigationActionPolicy
	{
		guard let url = action.request.url else { return .cancel }
		// A frame inside the page: the page's own business.
		if let target = action.target, !target.isMainFrame { return .allow }
		switch allowed {
		case .none:
			return .cancel
		case .signInDocument(let origin):
			return action.target != nil && Self.isSignInDocument(url, of: origin) ? .allow : .cancel
		case .pi(let origin):
			// A link for a new window (`target="_blank"`) has no target frame: one a person follows opens in the
			// browser, also one to the Pi's own pages, until the app opens those in a window of its own (ERNDL-1207;
			// Opus, review round 24).
			if action.target != nil {
				if Self.sameOrigin(url, origin) { return Self.isSignInDocument(url, of: origin) ? .cancel : .allow }
				if url.scheme == "about" { return .allow }
			}
			if action.navigationType == .linkActivated, ["http", "https", "mailto"].contains(url.scheme ?? "") {
				open(url)
			}
			return .cancel
		}
	}

	/// Whether `url` is `/_p4/signed-in` on `origin`.
	private static func isSignInDocument(_ url: URL, of origin: URL) -> Bool {
		sameOrigin(url, origin) && url.path(percentEncoded: true) == signedInPath
	}

	/// Whether `url` is on `origin` (Origin.swift: a missing port is the scheme's default).
	nonisolated static func sameOrigin(_ url: URL, _ origin: URL?) -> Bool {
		guard let origin, let piOrigin = Origin(origin) else { return false }
		return Origin(url) == piOrigin
	}
}
