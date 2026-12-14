// The window: the page fills all of it, in SwiftUI's `WebView`, under a transparent unified toolbar whose window
// buttons float over the page (the page learns where through the safe areas). The toolbar holds only a flexible space:
// it makes the bar 52 points tall, as it will be with the native controls to come (Home, Share), so the page's top bar
// fits in it (owner, 2026-11-28). The space lets left clicks through to the page but takes right-clicks across the
// middle of the bar (measured in the spike). In full screen the bar stays, as a browser's toolbar does (owner,
// 2026-12-01: as Safari); macOS reveals its window buttons in place while the menu bar shows, and the page's top bar
// makes room for them in step (ChromeTracker.swift). Until the page is ready, the cover in the page's background colour
// covers it (WindowCover.swift), saying the window's state; the page is out of the accessibility tree then, and out of
// the keyboard (PageKeyboard.swift). The window drags from the parts of the titlebar area the page marks for dragging
// and answers free (TitlebarDrag.swift).

import AppKit
import SwiftUI
import WebKit

/// The window's content: the page of the Pi in `dataDirectory`, or of the one the app shows by default (one Pi per
/// window; several windows may show one Pi, owner, 2026-12-02, sharing its one sign-in as a browser's tabs
/// do: owner, 2026-12-04).
///
/// The Pi is the view's for its life: another Pi is another `PiWindow` (Opus, review round 24).
public struct PiWindow: View {
	private let dataDirectory: URL?
	/// Made once for the window, in its task: a value made in `init` would be made again with each new `PiWindow`.
	@State private var model: PiWindowModel?
	/// What starts the Pi the app shows (the app gives it), if anything.
	@Environment(LocalPi.self) private var localPi: LocalPi?
	/// The app's move to Applications at launch (the app gives it), if anything.
	@Environment(AppMove.self) private var appMove: AppMove?

	/// The window of the Pi in `dataDirectory`, or of the one the app shows by default when nil.
	public init(dataDirectory: URL? = nil) {
		self.dataDirectory = dataDirectory
	}

	/// The page, under the cover while it is not shown.
	public var body: some View {
		ZStack {
			if let model {
				WebView(model.page)
					.webViewBackForwardNavigationGestures(.disabled)
					.webViewMagnificationGestures(.disabled)
					// A covered page is no accessibility target either (Astra, review round 19).
					.accessibilityHidden(!model.state.isShown)
					.background(WindowAccessor(model: model))
			}
			let state = model?.state ?? .connecting
			if !state.isShown {
				Cover(
					state: state, moving: appMove?.phase.isMoving == true, local: model?.localPi?.state,
					signIn: { model?.signIn() },
					showAnyway: { model?.showAnyway() }, start: { model?.localPi?.startAsked() })
			}
		}
		.ignoresSafeArea()
		.toolbar { ToolbarSpacer(.flexible) }
		.toolbar(removing: .title)
		.toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
		.task {
			// The app's start is for the Pi it shows: a window given another Pi has none.
			let model =
				self.model
				?? PiWindowModel(
					dataDirectory: dataDirectory ?? Pi.pisFolder(home: .homeDirectory).appending(path: Pi.defaultName),
					localPi: dataDirectory == nil ? localPi : nil)
			self.model = model
			await model.run()
		}
		.frame(minWidth: 480, minHeight: 360)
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
