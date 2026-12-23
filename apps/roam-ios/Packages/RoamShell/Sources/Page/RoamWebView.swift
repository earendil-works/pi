import UIKit
import WebKit

/// The page's web view.
///
/// Only a subclass of `WKWebView` can replace WebKit's form bar with the row of keys (`inputAccessoryView`). SwiftUI's
/// `WebView` has no such property in the iOS 27.3 SDK.
@MainActor
final class RoamWebView: WKWebView {
	var row: UIView? {
		// UIKit reloads the input views only for the first responder, a view inside WebKit, which then asks this view.
		didSet { if row !== oldValue { firstResponder?.reloadInputViews() } }
	}
	private var offset: NSKeyValueObservation?

	init(configuration: WKWebViewConfiguration) {
		super.init(frame: .zero, configuration: configuration)
		isOpaque = false
		backgroundColor = .piPage
		scrollView.backgroundColor = .piPage
		underPageBackgroundColor = .piPage
		allowsBackForwardNavigationGestures = false
		allowsLinkPreview = false
		scrollView.contentInsetAdjustmentBehavior = .never
		scrollView.bounces = false
		scrollView.automaticallyAdjustsScrollIndicatorInsets = false
		offset = scrollView.observe(\.contentOffset) { [weak self] _, _ in
			MainActor.assumeIsolated { self?.holdTop() }
		}
	}

	@available(*, unavailable)
	required init?(coder: NSCoder) { fatalError("made in code only") }

	override var inputAccessoryView: UIView? { row }

	/// The page gets its safe areas over the bridge.
	///
	/// With zero here, `env(safe-area-inset-*)` is 0 and WebKit adds no insets.
	override var safeAreaInsets: UIEdgeInsets { .zero }

	/// Undoes WebKit's scroll to a focused field, which moves the page's top bar off the screen even when the document
	/// fits.
	private func holdTop() {
		let scroll = scrollView
		guard scroll.contentOffset != .zero, scroll.zoomScale == 1,
			scroll.contentSize.height <= scroll.bounds.height + 1
		else { return }
		scroll.contentOffset = .zero
	}
}

extension UIView {
	var firstResponder: UIView? {
		if isFirstResponder { return self }
		for view in subviews { if let found = view.firstResponder { return found } }
		return nil
	}
}

extension UIColor {
	/// Pi's design token `--semantic-color-background-canvas`.
	static let piPage = UIColor { traits in
		UIColor(white: traits.userInterfaceStyle == .dark ? 0x1B / 255 : 0xFC / 255, alpha: 1)
	}
}
