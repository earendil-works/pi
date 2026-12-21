// The window's page of one Pi: the page fills all of the window, in SwiftUI's `WebView`, under the window's transparent
// bar (PiWindow.swift, which holds the bar, the Pi switcher and the window's Pi, and makes a new page for each Pi the
// window switches to), whose window buttons float over the page (the page learns where through the safe areas). In full
// screen the bar stays, as a browser's toolbar does (as Safari's); macOS reveals its window buttons in place while the
// menu bar shows, and the page's top bar makes room for them in step (ChromeTracker.swift). Until the page is ready,
// the cover in the page's background colour covers it (WindowCover.swift), saying the window's state; the page is out
// of the accessibility tree then, and out of the keyboard (PageKeyboard.swift). The window drags from the parts of the
// titlebar area the page marks for dragging and answers free (TitlebarDrag.swift).
//
// The page reaches its Pi by the best route the directory of Pis knows (PiDirectory.swift), else as its identity says
// (`Pi.ID.presumedRoute`: where Pi Roam keeps a Pi of that name, a Radius Pi through Radius); the start of a Pi of this
// Mac (LocalPis.swift) on its cover. As it goes (the window switching away), it tells the window the route it shows,
// for the window to load again when it comes back to this Pi. When its Pi stops answering, its model asks the directory
// anew (`refreshPis`), once per wait: the cover says what the directory then knows of it. It tells the window its model
// while it is the window's page, for Back and Forward in the bar and the History menu (PageHistory.swift); the
// trackpad's swipe through its history is WebKit's, while the page is shown. Its downloads go to the app's
// (Downloads.swift).

import AppKit
import SwiftUI
import WebKit

/// The window's page of the Pi `pi` names, or the cover over it (one Pi per window; several windows may show one Pi,
/// sharing its one sign-in as a browser's tabs do).
///
/// The Pi is the view's for its life: another Pi is another `PiPage`; the one before stops following the window as it
/// goes (`PiWindowModel.detach`), its page and model dropped once their requests to the Pi end (within 5 s).
struct PiPage: View {
	private let pi: Pi.ID
	/// The route the window last showed of the Pi: loaded once signed in, and the one the page shows as it goes.
	@Binding private var route: String?
	/// A link's route the page was made for (PiWindow.swift): loaded once signed in, in place of `route`.
	private let linkedRoute: String?
	/// Made once for the page, in its task: a value made in `init` would be made again with each new `PiPage`.
	@State private var model: PiWindowModel?
	/// What starts this Mac's Pis (the app gives it), if anything.
	@Environment(LocalPis.self) private var localPis: LocalPis?
	/// The app's move to Applications at launch (the app gives it), if anything.
	@Environment(AppMove.self) private var appMove: AppMove?
	/// The app's directory of Pis (the app gives it), if any.
	@Environment(PiDirectory.self) private var directory: PiDirectory?
	@Environment(\.refreshPis) private var refreshPis
	/// The app's downloads (the app gives them), if any.
	@Environment(Downloads.self) private var downloads: Downloads?

	/// The window's page, given the page's model while it is the window's (Back and Forward in the bar, the History
	/// menu).
	private let windowPage: WindowPage

	/// The page of the Pi `pi` names, at `linkedRoute` (a link's) if given, else at `route`, the route the window last
	/// showed of it, which it tells as it goes, telling `windowPage` its model.
	init(pi: Pi.ID, route: Binding<String?>, linkedRoute: String? = nil, windowPage: WindowPage) {
		self.pi = pi
		_route = route
		self.linkedRoute = linkedRoute
		self.windowPage = windowPage
	}

	/// The page, under the cover while it is not shown.
	var body: some View {
		ZStack {
			if let model {
				WebView(model.page)
					// The swipe goes one item of WebKit's list: one that is no page of the Pi (the sign-in's document)
					// is refused (PageNavigation.swift), and the page swipes back.
					.webViewBackForwardNavigationGestures(model.state.isShown ? .enabled : .disabled)
					.webViewMagnificationGestures(.disabled)
					// A covered page is no accessibility target either (Astra, review round 19).
					.accessibilityHidden(!model.state.isShown)
					.background(WindowAccessor(model: model))
			}
			let state = model?.state ?? .connecting
			if !state.isShown {
				Cover(
					state: state, moving: appMove?.phase.isMoving == true, local: model?.localPi?.state,
					canStart: model?.localPi?.canStart == true, signIn: { model?.pageModel.signIn() },
					showAnyway: { model?.pageModel.showAnyway() }, start: { localPis?.switchOn(pi) },
					askAgain: { model?.pageModel.askAgain() },
					named: pi == .defaultPi ? nil : directory.flatMap { NamedPiLine(pi, in: $0) })
			}
		}
		.ignoresSafeArea()
		.task {
			let started = localPis?.start(of: pi)
			let model =
				self.model
				?? PiWindowModel(
					route: directory?.pi(pi)?.routes.first ?? pi.presumedRoute(),
					shown: linkedRoute ?? route, localPi: started, refreshPis: refreshPis, downloads: downloads)
			self.model = model
			windowPage.show(model, of: pi)
			// The window's model, its page with it, lives as long as the run: a page switched away from goes once its
			// requests end.
			await model.pageModel.run()
			extendLifetime(model)
		}
		.onDisappear {
			route = model?.pageModel.shownRoute ?? route
			model?.detach()
			windowPage.went(model)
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
