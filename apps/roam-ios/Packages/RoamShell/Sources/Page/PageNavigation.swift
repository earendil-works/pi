import Foundation
import PiCore
import WebKit

@MainActor
final class PageNavigation: NSObject, WKNavigationDelegate {
	var allowed = WindowState.Navigations.none
	var model: PageModel?
	var onCommit: () -> Void = {}
	var onProcessEnd: () -> Void = {}
	var onFile: @MainActor (URL) -> Void = { _ in }
	private let downloads: Downloads
	private let open: @MainActor (URL) -> Void

	init(downloads: Downloads, open: @escaping @MainActor (URL) -> Void) {
		self.downloads = downloads
		self.open = open
	}

	// MARK: - Deciding

	func webView(
		_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
		decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
	) {
		decisionHandler(policy(for: action, in: webView))
	}

	private func policy(for action: WKNavigationAction, in webView: WKWebView) -> WKNavigationActionPolicy {
		guard let url = action.request.url else { return .cancel }
		if action.shouldPerformDownload { return piOriginIs(action.sourceFrame) ? .download : .cancel }
		// A frame inside the page: the page's own business.
		if let target = action.targetFrame, !target.isMainFrame { return .allow }
		if action.targetFrame != nil, model?.losesThePi(at: url) == true { return .cancel }
		switch allowed {
		case .none:
			return .cancel
		case .signInDocument(let origin):
			return action.targetFrame != nil && PageRoute.isSignInDocument(url, of: origin) ? .allow : .cancel
		case .pi(let origin):
			if PageRoute.sameOrigin(url, origin) {
				guard !PageRoute.isSignInDocument(url, of: origin) else { return .cancel }
				if action.targetFrame != nil { return .allow }
				// A link with `target="_blank"` opens in place, because another browser would not be signed in to the
				// Pi.
				if action.navigationType == .linkActivated { webView.load(action.request) }
				return .cancel
			}
			if action.targetFrame != nil, url.scheme == "about" { return .allow }
			if action.navigationType == .linkActivated,
				["http", "https", "mailto", "tel", "sms", "facetime"].contains(url.scheme?.lowercased() ?? "")
			{
				open(url)
			}
			return .cancel
		}
	}

	func webView(
		_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
		decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
	) {
		guard let url = response.response.url, PageRoute.sameOrigin(url, piOrigin), Self.isFile(response) else {
			return decisionHandler(.allow)
		}
		decisionHandler(.download)
	}

	/// The Pi's origin while signed in.
	private var piOrigin: URL? {
		if case .pi(let origin) = allowed { origin } else { nil }
	}

	private func piOriginIs(_ frame: WKFrameInfo) -> Bool {
		guard let piOrigin else { return false }
		return Origin(frame.securityOrigin) == Origin(piOrigin)
	}

	private static func isFile(_ response: WKNavigationResponse) -> Bool {
		guard response.canShowMIMEType else { return true }
		let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")
		if disposition?.split(separator: ";").first?.trimmingCharacters(in: .whitespaces).lowercased() == "attachment" {
			return true
		}
		let status = (response.response as? HTTPURLResponse)?.statusCode ?? 200
		let type = response.response.mimeType?.lowercased() ?? "text/html"
		return response.isForMainFrame && status == 200 && !["text/html", "application/xhtml+xml"].contains(type)
	}

	func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
		downloads.take(download, finished: onFile)
	}

	func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
		downloads.take(download, finished: onFile)
	}

	// MARK: - Telling the model

	func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
		model?.navigationStarted()
	}

	func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
		onCommit()
		model?.committed()
	}

	func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
		model?.finished()
	}

	func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
		model?.failed(.afterCommit(error))
	}

	func webView(
		_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
	) {
		model?.failed(.beforeCommit(error))
	}

	func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
		onProcessEnd()
	}
}
