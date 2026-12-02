// What the window shows, as one explicit state at a time, and how events move it (owner, 2026-11-30): signing in,
// waiting for a Pi, measuring the window before the first load, a document loading behind the cover, the page on
// screen. The window model feeds it what happens (WebKit's navigations, the command channel, the page's bridge) and
// runs the effects it returns; the cover shows the state's debug line while the page is not on screen. The real
// unreachable cases and how they look (a connection lost, a hung page) are the fallback's (ERNDL-1185).
//
// Which document a page message belongs to is told by number, never by when it came: the app learns of a commit from a
// navigation event on another channel than the page's messages, in no order with them. After a document committed, the
// app asks it for `ready` with `show`: the current values again with a new number (the bridge's `sequence`), which only
// that document can answer with, so a `ready` or an answer about the pointer with that number or a later one are that
// document's, and anything older is the document before's. The page is shown on such a `ready` with no navigation away
// from it under way. A `ready` during such a navigation is kept, also when another navigation replaces it (the page
// says `ready` once for its values): the document is shown once the latest navigation ends without a commit. Only a
// commit or a `hello` in another version drops it. A new document, and a bridge starting or stopping in one (`hello`,
// `bye`), have the page asked about the pointer again.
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
	/// The page is on screen.
	case shown(Shown)

	/// The document a loading window holds, and a navigation away from it.
	struct Loading: Equatable {
		/// The number the current document's messages must reach: the values sent again after its commit. None while no
		/// document of the signed-in Pi committed: nothing counts then.
		var document: Int?
		/// None, or a navigation away from the document under way and whether it said `ready` meanwhile.
		var navigation: Navigation?
	}

	/// The document on screen.
	struct Shown: Equatable {
		/// The number its messages reach: the values sent again after its commit.
		var document: Int
		/// Whether a navigation away from it is under way.
		var navigating = false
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
		/// A new document committed; `document` is the number of the values sent to it again.
		case committed(document: Int)
		/// A navigation ended without a commit (cancelled or failed); `replaced` if another one is under way.
		case navigationEnded(replaced: Bool)
		/// The page's bridge said `hello` in `version`.
		case hello(version: Int)
		/// The page's bridge said `bye` in the app's version: it stopped.
		case bye
		/// The page said the values numbered `sequence` are on screen, in the app's version (`PageMessage` takes no
		/// other).
		case ready(sequence: Int)
	}

	/// What the window model does for a transition.
	enum Effect: Equatable {
		/// Load the Pi's page.
		case load(URL)
		/// Give the page the pointer again, forgetting its answers: a new document, or a new bridge in it (a `hello`),
		/// has none yet; a bridge that stopped (a `bye`) answers no more.
		case askAgain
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

	/// Whether the page's answer about the pointer with the values numbered `sequence` counts: the current document's
	/// only.
	func takesAnswers(_ sequence: Int) -> Bool {
		switch self {
		case .loading(let loading): loading.document.map { sequence >= $0 } ?? false
		case .shown(let shown): sequence >= shown.document
		case .signingIn, .waitingForPi, .measuring: false
		}
	}

	/// Whether the window lost the Pi: the document numbered `cutOff`, whose load failed after its commit (the
	/// connection lost mid-document), is still covered with no navigation under way, so it may never say `ready` (as
	/// the Windows app's `LostThePi`). A document that said `ready` meanwhile is shown, not lost.
	func lostThePi(cutOff: Int?) -> Bool {
		guard case .loading(let loading) = self, loading.navigation == nil, let document = loading.document else {
			return false
		}
		return document == cutOff
	}

	/// The state `event` leads to from this one, and what the window model does for it.
	func after(_ event: Event) -> (WindowState, [Effect]) {
		switch event {
		case .signInStarted:
			return (.signingIn, [.askAgain])
		case .noPi:
			return (.waitingForPi, [])
		case .signedIn(let root, let measured):
			return measured ? Self.load(root) : (.measuring(root: root), [])
		case .measured:
			if case .measuring(let root) = self { return Self.load(root) }
			return (self, [])
		case .navigationStarted:
			return (navigationStarted, [])
		case .committed(let document):
			return committed(document)
		case .navigationEnded(let replaced):
			return (replaced ? self : navigationEnded, [])
		case .hello(let version):
			return hello(version: version)
		case .bye:
			return (self, askAgain)
		case .ready(let sequence):
			return (ready(sequence: sequence), [])
		}
	}

	/// The root's load: a navigation under way, no document committed since the sign-in.
	private static func load(_ root: URL) -> (WindowState, [Effect]) {
		(.loading(Loading(document: nil, navigation: Navigation())), [.load(root)])
	}

	private var navigationStarted: WindowState {
		switch self {
		case .loading(var loading):
			// A navigation replacing one under way keeps what the document said meanwhile.
			loading.navigation = loading.navigation ?? Navigation()
			return .loading(loading)
		case .shown(var shown):
			shown.navigating = true
			return .shown(shown)
		case .signingIn, .waitingForPi, .measuring:
			return self
		}
	}

	private func committed(_ document: Int) -> (WindowState, [Effect]) {
		switch self {
		case .loading, .shown:
			return (.loading(Loading(document: document)), [.askAgain])
		case .signingIn, .waitingForPi, .measuring:
			// The document of a sign-in given up: the window is signing in anew.
			return (self, [.askAgain])
		}
	}

	private var navigationEnded: WindowState {
		switch self {
		case .loading(var loading):
			// `ready` is kept only for a document with a number: it counts for nothing else.
			if loading.navigation?.readyMeanwhile == true, let document = loading.document {
				return .shown(Shown(document: document))
			}
			loading.navigation = nil
			return .loading(loading)
		case .shown(var shown):
			shown.navigating = false
			return .shown(shown)
		case .signingIn, .waitingForPi, .measuring:
			return self
		}
	}

	private func hello(version: Int) -> (WindowState, [Effect]) {
		guard version != HostBridge.version else {
			// A bridge in the app's version started in this document (at its start, or an apply of the plugin): it has
			// not heard of the pointer.
			return (self, askAgain)
		}
		switch self {
		case .shown(let shown):
			// A bridge of another version (an apply of the plugin brought it): its page is covered, its answers
			// unknown.
			return (.loading(Loading(document: shown.document, navigation: shown.navigating ? Navigation() : nil)), [.askAgain])
		case .loading(var loading):
			// A `ready` kept from the bridge before is dropped with it.
			loading.navigation = loading.navigation.map { _ in Navigation() }
			return (.loading(loading), [.askAgain])
		case .signingIn, .waitingForPi, .measuring:
			return (self, [])
		}
	}

	/// What a bridge in the app's version starting or stopping in the document asks for: the pointer given again, so
	/// that only the next bridge's answers count. Nothing while no document is there.
	private var askAgain: [Effect] {
		switch self {
		case .shown, .loading: [.askAgain]
		case .signingIn, .waitingForPi, .measuring: []
		}
	}

	private func ready(sequence: Int) -> WindowState {
		guard case .loading(var loading) = self, let document = loading.document,
			sequence >= document
		else { return self }
		guard loading.navigation != nil else { return .shown(Shown(document: document)) }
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
		case .shown(let shown): shown.navigating ? "shown, navigating" : "shown"
		}
	}
}

extension WindowState.Loading: CustomStringConvertible {
	/// The document's number, and a navigation under way.
	var description: String {
		let line = document.map { "document \($0)" } ?? "no document"
		guard let navigation else { return line }
		return navigation.readyMeanwhile ? "\(line), navigating, ready meanwhile" : "\(line), navigating"
	}
}
