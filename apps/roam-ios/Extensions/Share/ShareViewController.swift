import Sharing
import SwiftUI
import UIKit

/// The class that `NSExtensionPrincipalClass` in the Info.plist names.
final class ShareViewController: UIViewController {
	private let draft = ShareDraft()

	override func viewDidLoad() {
		super.viewDidLoad()
		let sheet = ShareSheet(
			draft: draft, cancel: { [weak self] in self?.cancel() }, open: { [weak self] in self?.handOver() },
			done: { [weak self] in self?.done() })
		let host = UIHostingController(rootView: sheet)
		addChild(host)
		host.view.frame = view.bounds
		host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
		view.addSubview(host.view)
		host.didMove(toParent: self)
		let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
		Task { await draft.load(items) }
	}

	private func cancel() { extensionContext?.cancelRequest(withError: CocoaError(.userCancelled)) }

	private func done() { extensionContext?.completeRequest(returningItems: nil) }

	private func handOver() {
		Task { if await draft.handOver(opening: openApp) { done() } }
	}

	private static let patience = Duration.seconds(3)

	/// Opens the app for the share `id`, and returns whether the app took the share.
	///
	/// iOS gives a share extension no supported way to open its app. The application in the responder chain can open
	/// it, but it may report success and open nothing. Only the app's own note in the app group counts. The clock is a
	/// `ContinuousClock`, which runs on while iOS suspends the extension.
	private func openApp(for id: UUID) async -> Bool {
		guard let scheme = Bundle.main.object(forInfoDictionaryKey: "RoamURLScheme") as? String,
			let url = ShareInbox.link(to: id, scheme: scheme),
			let application = sequence(first: self as UIResponder, next: \.next).lazy.compactMap({
				$0 as? UIApplication
			})
			.first
		else { return false }
		let clock = ContinuousClock()
		let end = clock.now + Self.patience
		var isRefused = false
		application.open(url) { isRefused = !$0 }
		while !ShareInbox.isTaken(id) {
			guard !isRefused, clock.now < end else { return false }
			try? await Task.sleep(for: .milliseconds(100), clock: clock)
		}
		return true
	}
}
