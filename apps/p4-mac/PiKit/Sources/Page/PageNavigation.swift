// Where the page may go, as the window's state allows it (`WindowState.navigations`): while the window opens the
// sign-in, only the load of `/_p4/signed-in`; while it connects, checks or redeems, nothing; once signed in, the Pi's
// own pages but `/_p4/signed-in` (Back from the root would land on a document that never says `ready`). A link to
// another site a person follows opens in the person's browser, as a browser would open it in another tab. A page's
// script that goes to another site opens nothing (as the Windows app, which opens outside only what a person started):
// WebKit tells a link followed apart, not a script's click on one. Frames inside the page are the page's business (its
// own content security policy decides), never a reason to open the browser. A load of the main frame that the window's
// model takes as its Pi lost (`losesThePi`: a Radius Pi's origin sending the page to the gateway's `/pi/forward`) is
// cancelled, in any state: the window signs in again instead.

import Foundation
import WebKit

@MainActor
final class PageNavigation: WebPage.NavigationDeciding {
	/// The navigations the window's state allows; none before the window model sets it.
	var allowed = WindowState.Navigations.none
	/// Opens a link to another site: in the person's browser (the window model's default).
	private let open: @MainActor (URL) -> Void
	/// Whether a load of the main frame to a URL lost the Pi, which the window's model then takes
	/// (`PageModel.losesThePi`); none before the host tells it the model.
	var losesThePi: @MainActor (URL) -> Bool = { _ in false }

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
		if action.target != nil, losesThePi(url) { return .cancel }
		switch allowed {
		case .none:
			return .cancel
		case .signInDocument(let origin):
			return action.target != nil && PageRoute.isSignInDocument(url, of: origin) ? .allow : .cancel
		case .pi(let origin):
			// A link for a new window (`target="_blank"`) has no target frame: one a person follows opens in the
			// browser, also one to the Pi's own pages, until the app opens those in a window of its own (ERNDL-1207;
			// Opus, review round 24).
			if action.target != nil {
				if PageRoute.sameOrigin(url, origin) {
					return PageRoute.isSignInDocument(url, of: origin) ? .cancel : .allow
				}
				if url.scheme == "about" { return .allow }
			}
			if action.navigationType == .linkActivated, ["http", "https", "mailto"].contains(url.scheme ?? "") {
				open(url)
			}
			return .cancel
		}
	}
}
