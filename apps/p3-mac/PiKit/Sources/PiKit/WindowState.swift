// What the window shows, as one explicit state at a time, and how events move it (owner, 2026-11-30): signing in,
// waiting for a Pi, measuring the window before the first load, a document loading behind the cover, the page on
// screen. The window model feeds it what happens (WebKit's navigations, the command channel, the page's bridge) and
// runs the effects it returns; the cover shows the state's debug line while the page is not on screen. The real
// unreachable cases and how they look (a connection lost, a hung page) are the fallback's (ERNDL-1185).
//
// The rules the states keep: a document shows itself only after it committed since the latest sign-in (the page's
// messages before are the previous sign-in's document's, which is trusted no more), its bridge said `hello` in the
// app's version, and it said `ready` with no navigation away from it under way. A `ready` during such a navigation is
// kept, also when another navigation replaces it (the document says `ready` once): the document is shown once the latest
// navigation ends without a commit. Only a commit or a `hello` in another version drops it.
import Foundation

/// What the window shows.
enum WindowState: Equatable {
	/// Asking the Pi's command channel for its port and an owner link, and redeeming it.
	case signingIn
	/// No Pi answered on this Mac: asked again every second (the app never starts one).
	case waitingForPi
	/// Signed in: the Pi's `root` loads once the window's first safe areas are measured.
	case measuring(root: URL)
	/// A document of the signed-in Pi loads, covered until it is ready.
	case loading(Loading)
	/// The page is on screen; `navigating` while a navigation away from it is under way.
	case shown(navigating: Bool)

	/// The document a loading window holds, and a navigation away from it.
	struct Loading: Equatable {
		var document: Document
		/// None, or a navigation away from the document under way and whether it said `ready` meanwhile.
		var navigation: Navigation?
	}

	/// How far the loading document is.
	enum Document: Equatable {
		/// None committed since the sign-in: the page's messages are ignored.
		case notCommitted
		/// Committed; its bridge has not said `hello` in the app's version.
		case committed
		/// Its bridge said `hello` in the app's version: its `ready` shows it, its controls count.
		case greeted
	}

	/// A navigation away from the loading document under way.
	struct Navigation: Equatable {
		/// Whether the document said `ready` meanwhile.
		var readyMeanwhile = false
	}

	/// What happened, as the window model tells it.
	enum Event: Equatable {
		/// A sign-in started: the window opened, the Pi went away, or the page's process ended.
		case signInStarted
		/// The command channel gave no Pi (or it refused a fresh link again).
		case noPi
		/// Signed in to the Pi whose page is `root`; `measured` if the window's safe areas are there already.
		case signedIn(root: URL, measured: Bool)
		/// The window's safe areas were measured.
		case measured
		/// A navigation of the main frame started.
		case navigationStarted
		/// A new document committed; `trusted` once the app signed in to a Pi (the bridge has its origin). Whether a
		/// message comes from that origin's main frame is the bridge's check, message by message.
		case committed(trusted: Bool)
		/// A navigation ended without a commit (cancelled or failed); `replaced` if another one is under way.
		case navigationEnded(replaced: Bool)
		/// The page's bridge said `hello` in `version`.
		case hello(version: Int)
		/// The page said it is ready: its first frame with content is on screen.
		case ready
	}

	/// What the window model does for a transition.
	enum Effect: Equatable {
		/// Load the Pi's page.
		case load(URL)
		/// Forget the page's controls in the titlebar area: they were another document's, or another version's.
		case clearControls
	}

	/// Whether the page is on screen.
	var isShown: Bool {
		if case .shown = self { return true }
		return false
	}

	/// Whether the cover shows a loading indicator: the window is on its way to the page.
	var isLoading: Bool {
		switch self {
		case .signingIn, .measuring, .loading: true
		case .waitingForPi, .shown: false
		}
	}

	/// Whether the page's controls count: its bridge greeted in this document, or it is shown.
	var takesControls: Bool {
		switch self {
		case .loading(let loading): loading.document == .greeted
		case .shown: true
		case .signingIn, .waitingForPi, .measuring: false
		}
	}

	/// The state `event` leads to from this one, and what the window model does for it.
	func after(_ event: Event) -> (WindowState, [Effect]) {
		switch event {
		case .signInStarted:
			return (.signingIn, [.clearControls])
		case .noPi:
			return (.waitingForPi, [])
		case .signedIn(let root, let measured):
			return measured ? Self.load(root) : (.measuring(root: root), [])
		case .measured:
			if case .measuring(let root) = self { return Self.load(root) }
			return (self, [])
		case .navigationStarted:
			return (navigationStarted, [])
		case .committed(let trusted):
			return committed(trusted: trusted)
		case .navigationEnded(let replaced):
			return (replaced ? self : navigationEnded, [])
		case .hello(let version):
			return hello(version: version)
		case .ready:
			return (ready, [])
		}
	}

	/// The root's load: a navigation under way, nothing committed since the sign-in.
	private static func load(_ root: URL) -> (WindowState, [Effect]) {
		(.loading(Loading(document: .notCommitted, navigation: Navigation())), [.load(root)])
	}

	private var navigationStarted: WindowState {
		switch self {
		case .loading(var loading):
			// A navigation replacing one under way keeps what the document said meanwhile.
			loading.navigation = loading.navigation ?? Navigation()
			return .loading(loading)
		case .shown:
			return .shown(navigating: true)
		case .signingIn, .waitingForPi, .measuring:
			return self
		}
	}

	private func committed(trusted: Bool) -> (WindowState, [Effect]) {
		switch self {
		case .loading(let loading) where !trusted:
			// Not the signed-in Pi's: the latest navigation is still under way, with nothing kept.
			return (.loading(Loading(document: .notCommitted, navigation: loading.navigation.map { _ in Navigation() })), [.clearControls])
		case .shown(let navigating) where !trusted:
			return (.loading(Loading(document: .notCommitted, navigation: navigating ? Navigation() : nil)), [.clearControls])
		case .loading, .shown:
			return (.loading(Loading(document: trusted ? .committed : .notCommitted)), [.clearControls])
		case .signingIn, .waitingForPi, .measuring:
			// The document of a sign-in given up: the window is signing in anew.
			return (self, [.clearControls])
		}
	}

	private var navigationEnded: WindowState {
		switch self {
		case .loading(let loading) where loading.navigation?.readyMeanwhile == true:
			return .shown(navigating: false)
		case .loading(var loading):
			loading.navigation = nil
			return .loading(loading)
		case .shown:
			return .shown(navigating: false)
		case .signingIn, .waitingForPi, .measuring:
			return self
		}
	}

	private func hello(version: Int) -> (WindowState, [Effect]) {
		let spoken = version == HostBridge.version
		switch self {
		case .loading(var loading) where loading.document != .notCommitted:
			loading.document = spoken ? .greeted : .committed
			if !spoken { loading.navigation = loading.navigation.map { _ in Navigation() } }
			return (.loading(loading), spoken ? [] : [.clearControls])
		case .shown(let navigating) where !spoken:
			// A bridge of another version (an apply of the plugin brought it): its page is covered, its controls unknown.
			return (.loading(Loading(document: .committed, navigation: navigating ? Navigation() : nil)), [.clearControls])
		case .loading, .shown, .signingIn, .waitingForPi, .measuring:
			return (self, [])
		}
	}

	private var ready: WindowState {
		guard case .loading(var loading) = self, loading.document == .greeted else { return self }
		guard loading.navigation != nil else { return .shown(navigating: false) }
		loading.navigation?.readyMeanwhile = true
		return .loading(loading)
	}
}

extension WindowState: CustomStringConvertible {
	/// The state as the cover shows it, for whoever develops the app: plain words, not localized.
	var description: String {
		switch self {
		case .signingIn: "signing in"
		case .waitingForPi: "waiting for Pi"
		case .measuring: "measuring the window"
		case .loading(let loading): "loading: \(loading)"
		case .shown(let navigating): navigating ? "shown, navigating" : "shown"
		}
	}
}

extension WindowState.Loading: CustomStringConvertible {
	/// The document's step, and a navigation under way.
	var description: String {
		let document = switch document {
		case .notCommitted: "not committed"
		case .committed: "committed"
		case .greeted: "greeted"
		}
		guard let navigation else { return document }
		return navigation.readyMeanwhile ? "\(document), navigating, ready meanwhile" : "\(document), navigating"
	}
}
