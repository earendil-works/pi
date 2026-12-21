// Where the page may go, as the window's state allows it (`WindowState.navigations`): while the window opens the
// sign-in, only the load of `/_pi-roam/signed-in`; while it connects, checks or redeems, nothing; once signed in, the
// Pi's own pages but `/_pi-roam/signed-in` (Back from the root would land on a document that never says `ready`). A
// link to another site a person follows opens in the person's browser, as a browser would open it in another tab. A
// page's script that goes to another site opens nothing (as the Windows app, which opens outside only what a person
// started): WebKit tells a link followed apart, not a script's click on one. Frames inside the page are the page's
// business (its own content security policy decides), never a reason to open the browser. A load of the main frame that
// the window's model takes as its Pi lost (`losesThePi`: a Radius Pi's origin sending the page to the gateway's
// `/pi/forward`) is cancelled, in any state: the window signs in again instead.
//
// A download is a browser's, once signed in: a link with `download` clicked in a frame on the Pi's origin (the page
// itself, also a link it made and never put in its document, to a `blob:` or `data:` address too), and a navigation to
// an address of the Pi that answers a file to save (`Content-Disposition: attachment`) or one WebKit cannot show. Each
// becomes WebKit's download, which the app takes and saves into the Downloads folder (Downloads.swift); one the app
// cannot take (its web view not found in the window) is cancelled, as is a download any other frame or state asks for.
// A file another site answers is left to WebKit, as before.

import Foundation
import WebKit

@MainActor
final class PageNavigation: WebPage.NavigationDeciding {
	/// The navigations the window's state allows; none before the window model sets it.
	var allowed = WindowState.Navigations.none
	/// Whether the app takes the page's next download: its taker in front of the web view's delegate (PageHost.swift).
	var takesDownloads: @MainActor () -> Bool = { false }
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
		if action.shouldPerformDownload { return download(from: action.source) }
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
			// `x-apple.systempreferences:` opens System Settings at a pane (This device's row: Login Items).
			let outside = ["http", "https", "mailto", "x-apple.systempreferences"]
			if action.navigationType == .linkActivated, outside.contains(url.scheme ?? "") {
				open(url)
			}
			return .cancel
		}
	}

	func decidePolicy(for response: WebPage.NavigationResponse) async -> WKNavigationResponsePolicy {
		// A file another site answers, or the Pi before the sign-in, stays WebKit's.
		guard Self.isFile(response), let url = response.response.url, PageRoute.sameOrigin(url, piOrigin) else {
			return .allow
		}
		return takesDownloads() ? .download : .cancel
	}

	/// A download a link in `frame` asks for: WebKit's, once signed in, from a frame on the Pi's origin, while the app
	/// takes it; else none.
	private func download(from frame: WebPage.FrameInfo) -> WKNavigationActionPolicy {
		guard let piOrigin, Origin(frame.securityOrigin) == Origin(piOrigin), takesDownloads() else { return .cancel }
		return .download
	}

	/// The Pi's origin while signed in.
	private var piOrigin: URL? {
		if case .pi(let origin) = allowed { origin } else { nil }
	}

	/// Whether `response` is a file to save: one its server says so of (`Content-Disposition: attachment`), or one
	/// WebKit cannot show.
	private static func isFile(_ response: WebPage.NavigationResponse) -> Bool {
		guard response.canShowMimeType else { return true }
		let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")
		return disposition?.split(separator: ";").first?.trimmingCharacters(in: .whitespaces).lowercased()
			== "attachment"
	}
}
