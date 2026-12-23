import PiCore
import UIKit
import WebKit

/// The page's dialogs.
///
/// WebKit shows its own file picker as long as this delegate does not implement `runOpenPanelWith`.
@MainActor
final class PageDialogs: NSObject, WKUIDelegate {
	weak var presenter: UIViewController? {
		didSet { if presenter !== oldValue { cancelOpen() } }
	}
	/// The Pi's page: a dialog of a frame on another origin says whose it is.
	var origin: URL? {
		didSet { piOrigin = origin.flatMap(Origin.init) }
	}
	private var piOrigin: Origin?
	private var open: [(alert: UIAlertController, cancel: () -> Void)] = []

	func webView(
		_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
		completionHandler: @escaping @MainActor () -> Void
	) {
		let alert = alert(message, from: frame)
		show(alert, cancel: completionHandler) { done in
			alert.addAction(
				UIAlertAction(title: String(localized: "OK", bundle: .module), style: .default) { _ in
					done(completionHandler)
				})
		}
	}

	func webView(
		_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
		initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void
	) {
		let alert = alert(message, from: frame)
		let add: (@escaping (() -> Void) -> Void) -> Void = { done in
			alert.addAction(
				UIAlertAction(title: String(localized: "Cancel", bundle: .module), style: .cancel) { _ in
					done { completionHandler(false) }
				})
			let ok = UIAlertAction(title: String(localized: "OK", bundle: .module), style: .default) { _ in
				done { completionHandler(true) }
			}
			alert.addAction(ok)
			alert.preferredAction = ok
		}
		show(alert, cancel: { completionHandler(false) }, add: add)
	}

	func webView(
		_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
		initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void
	) {
		let alert = alert(prompt, from: frame)
		alert.addTextField { $0.text = defaultText }
		let field = alert.textFields?.first
		let add: (@escaping (() -> Void) -> Void) -> Void = { done in
			alert.addAction(
				UIAlertAction(title: String(localized: "Cancel", bundle: .module), style: .cancel) { _ in
					done { completionHandler(nil) }
				})
			let ok = UIAlertAction(title: String(localized: "OK", bundle: .module), style: .default) { _ in
				done { completionHandler(field?.text ?? "") }
			}
			alert.addAction(ok)
			alert.preferredAction = ok
		}
		show(alert, cancel: { completionHandler(nil) }, add: add)
	}

	func webView(
		_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
		initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
		decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
	) {
		// iOS asks once for the whole app, but each Pi may be another person's.
		decisionHandler(.prompt)
	}

	private func alert(_ message: String, from frame: WKFrameInfo) -> UIAlertController {
		let heading = Self.heading(isMainFrame: frame.isMainFrame, origin: Origin(frame.securityOrigin), pi: piOrigin)
		return UIAlertController(
			title: heading ?? message, message: heading == nil ? nil : message, preferredStyle: .alert)
	}

	/// What a dialog of a frame (`isMainFrame`, on `origin`, none if opaque) says first when the Pi's page is on `pi`:
	/// whose it is, for a frame of another site.
	static func heading(isMainFrame: Bool, origin: Origin?, pi: Origin?) -> String? {
		guard !isMainFrame else { return nil }
		guard let origin else { return String(localized: "An embedded page says:", bundle: .module) }
		guard origin != pi else { return nil }
		return String(localized: "An embedded page at \(origin.serialized) says:", bundle: .module)
	}

	private func show(
		_ alert: UIAlertController, cancel: @escaping () -> Void, add: (@escaping (() -> Void) -> Void) -> Void
	) {
		guard let presenter else { return cancel() }
		add { [weak self, weak alert] answer in
			self?.open.removeAll { $0.alert === alert }
			answer()
		}
		open.append((alert, cancel))
		var top = presenter
		while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
		top.present(alert, animated: true)
	}

	/// Answers the open dialogs with cancel.
	///
	/// WebKit requires an answer to each one, also after its document is gone.
	func cancelOpen() {
		let dialogs = open
		open = []
		for dialog in dialogs.reversed() {
			dialog.alert.presentingViewController?.dismiss(animated: true)
			dialog.cancel()
		}
	}
}
