// Where the page may go: the Pi's own pages stay in the window, a link to another site a person follows opens in the
// person's browser, as a browser would open it in another tab. A page's script that goes to another site opens nothing
// (as the Windows app, which opens outside only what a person started): WebKit tells a link followed apart, not a
// script's click on one. Frames inside the page are the page's business (its own content security policy decides),
// never a reason to open the browser.
import Foundation
import WebKit

@MainActor
final class PageNavigation: WebPage.NavigationDeciding {
	/// The Pi's page; none before the app connected.
	var origin: URL?
	/// Opens a link to another site: in the person's browser (the window model's default).
	private let open: @MainActor (URL) -> Void

	/// Keeps the window on the Pi's pages, giving links to other sites to `open`.
	init(open: @escaping @MainActor (URL) -> Void) {
		self.open = open
	}

	func decidePolicy(for action: WebPage.NavigationAction, preferences: inout WebPage.NavigationPreferences) async
		-> WKNavigationActionPolicy
	{
		guard let url = action.request.url else { return .cancel }
		// A frame inside the page: the page's own business.
		if let target = action.target, !target.isMainFrame { return .allow }
		// A link for a new window (`target="_blank"`) has no target frame: one a person follows opens in the browser,
		// also one to the Pi's own pages, until the app opens those in a window of its own (ERNDL-1207; Opus, review
		// round 24).
		if action.target != nil, Self.sameOrigin(url, origin) || url.scheme == "about" { return .allow }
		if action.navigationType == .linkActivated, ["http", "https", "mailto"].contains(url.scheme ?? "") { open(url) }
		return .cancel
	}

	/// Whether `url` is on `origin`; a URL naming no port has http's, 80 (the Pi's origin is http).
	nonisolated static func sameOrigin(_ url: URL, _ origin: URL?) -> Bool {
		guard let origin, url.scheme == origin.scheme, url.host() == origin.host() else { return false }
		return (url.port ?? 80) == (origin.port ?? 80)
	}
}
