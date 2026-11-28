// The window: the page fills all of it, in SwiftUI's `WebView`, under a transparent title bar whose window buttons
// float over the page (the page learns where through the safe areas). Until the page rendered, the loading view in
// the page's background colour covers it. The window drags from what the page leaves empty in the titlebar area
// (TitlebarDrag.swift).
import AppKit
import SwiftUI
import WebKit

/// The window's content.
public struct PiWindow: View {
	/// Made once for the window, in its task: a value made in `init` would be made again with each new `PiWindow`.
	@State private var model: PiWindowModel?

	public init() {}

	public var body: some View {
		ZStack {
			if let model {
				WebView(model.page)
					.webViewBackForwardNavigationGestures(.disabled)
					.webViewMagnificationGestures(.disabled)
					.background(WindowAccessor(model: model))
			}
			if model?.pageShown != true { LoadingView(waitingForPi: model?.waitingForPi == true) }
		}
		.ignoresSafeArea()
		.toolbar(removing: .title)
		.toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
		.task {
			let model = self.model ?? PiWindowModel()
			self.model = model
			await model.run()
		}
		.frame(minWidth: 480, minHeight: 360)
	}
}

/// What the window shows before the page rendered: the page's background colour, and a line while no Pi answers.
private struct LoadingView: View {
	let waitingForPi: Bool

	var body: some View {
		ZStack {
			Color(nsColor: .piPageBackground)
			if waitingForPi {
				Text("Waiting for Pi to run on this Mac…", bundle: .module)
					.foregroundStyle(.secondary)
			}
		}
		.accessibilityElement(children: .contain)
		.accessibilityIdentifier("loading")
	}
}

extension NSColor {
	/// The page's background (p3's `--semantic-color-background-canvas`: `pi` tokens, graphite 25 light, graphite 900
	/// dark), behind the page while it loads.
	static let piPageBackground = NSColor(name: "piPageBackground") { appearance in
		appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
			? NSColor(srgbRed: 0.087, green: 0.087, blue: 0.087, alpha: 1)
			: NSColor(srgbRed: 0.9717, green: 0.9717, blue: 0.9717, alpha: 1)
	}
}

/// Hands the hosting window to the model once the web view is in it.
private struct WindowAccessor: NSViewRepresentable {
	let model: PiWindowModel

	func makeNSView(context: Context) -> NSView {
		let view = AccessorView()
		view.model = model
		return view
	}

	func updateNSView(_ view: NSView, context: Context) {}

	private final class AccessorView: NSView {
		weak var model: PiWindowModel?

		override func viewDidMoveToWindow() {
			super.viewDidMoveToWindow()
			if let window { model?.attach(to: window) }
		}

		override func hitTest(_ point: NSPoint) -> NSView? { nil }
	}
}
