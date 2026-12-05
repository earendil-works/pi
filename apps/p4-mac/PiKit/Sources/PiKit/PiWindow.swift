// The window: the page fills all of it, in SwiftUI's `WebView`, under a transparent unified toolbar whose window
// buttons float over the page (the page learns where through the safe areas). The toolbar holds only a flexible space:
// it makes the bar 52 points tall, as it will be with the native controls to come (Home, Share), so the page's top bar
// fits in it (owner, 2026-11-28). The space lets left clicks through to the page but takes right-clicks across the
// middle of the bar (measured in the spike). In full screen the bar stays, as a browser's toolbar does (owner,
// 2026-12-01: as Safari); macOS reveals its window buttons in place while the menu bar shows, and the page's top bar
// makes room for them in step (ChromeTracker.swift). Until the page is ready, the cover in the page's background colour
// covers it, saying the window's state; the page is out of the accessibility tree then, and out of the keyboard
// (PageKeyboard.swift). The window drags from the parts of the titlebar area the page marks for dragging and answers
// free (TitlebarDrag.swift).
import AppKit
import SwiftUI
import WebKit

/// The window's content: the page of the Pi in `dataDirectory`, or of the one the app shows by default (one Pi per
/// window; several windows may show one Pi, owner, 2026-12-02, sharing its one sign-in as a browser's tabs do: owner,
/// 2026-12-04). The Pi is the view's for its life: another Pi is another `PiWindow` (Opus, review round 24).
public struct PiWindow: View {
	private let dataDirectory: URL?
	/// Made once for the window, in its task: a value made in `init` would be made again with each new `PiWindow`.
	@State private var model: PiWindowModel?

	public init(dataDirectory: URL? = nil) {
		self.dataDirectory = dataDirectory
	}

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
				Cover(state: state, signIn: { model?.signIn() }, showAnyway: { model?.showAnyway() })
			}
		}
		.ignoresSafeArea()
		.toolbar { ToolbarSpacer(.flexible) }
		.toolbar(removing: .title)
		.toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
		.task {
			let model = self.model ?? PiWindowModel(dataDirectory: dataDirectory ?? PiWindowModel.dataDirectory)
			self.model = model
			await model.run()
		}
		.frame(minWidth: 480, minHeight: 360)
	}
}

/**
 What the window shows while the page is not on screen: the page's background colour, so nothing flashes, with the
 window's state as a plain debug line and a loading indicator while it is on its way to the page. Signed out, it says
 so and offers Sign in (owner, 2026-12-04). The fallback, and a page slow to say `ready`, say what happened and offer
 Reload, plus Show anyway where a document of the Pi is there (ERNDL-1185, "Recovery"; the words proposed there).
 */
private struct Cover: View {
	let state: WindowState
	/// Signs in again: the cover's Sign in and Reload.
	let signIn: () -> Void
	/// Shows the page as it is: the cover's Show anyway.
	let showAnyway: () -> Void

	var body: some View {
		ZStack {
			Color(nsColor: .piPageBackground)
			VStack(spacing: 12) {
				if state.isLoading { ProgressView().controlSize(.small) }
				if case .signedOut = state {
					Text("Signed out of Pi", bundle: .module)
					Button(String(localized: "Sign In", bundle: .module), action: signIn)
				}
				if let trouble = state.trouble {
					Text(Self.words(for: trouble))
					HStack {
						Button(String(localized: "Reload", bundle: .module), action: signIn)
						if state.offersShowAnyway {
							Button(String(localized: "Show Anyway", bundle: .module), action: showAnyway)
						}
					}
				}
				Text(verbatim: state.description)
					.font(.caption.monospaced())
					.foregroundStyle(.secondary)
			}
		}
		.accessibilityElement(children: .contain)
		.accessibilityIdentifier("loading")
	}

	/// What the cover says happened.
	private static func words(for trouble: WindowState.Reason) -> String {
		switch trouble {
		case .crashed: String(localized: "The page stopped working.", bundle: .module)
		case .unreachable: String(localized: "Pi isn't reachable.", bundle: .module)
		case .signInRefused: String(localized: "Couldn't sign in.", bundle: .module)
		case .notReady: String(localized: "The page isn't responding.", bundle: .module)
		}
	}
}

extension NSColor {
	/// The page's background (p4's `--semantic-color-background-canvas`: `pi` tokens, graphite 25 light, graphite 900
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
