// What the window shows, as one explicit state at a time, and how events move it (owner, 2026-11-30): signing in,
// waiting for a Pi, measuring the window before the first load, a document covered until it is ready, the page on
// screen. The window model feeds it what happens (WebKit's navigations, the command channel, the page's bridge) and
// runs the effects it returns; the cover shows the state's debug line while the page is not on screen. The real
// unreachable cases and how they look (a connection lost, a hung page) are the fallback's (ERNDL-1185, ERNDL-1213).
//
// The cover follows the bridge's rules (ERNDL-1474, section 4, "The host"; the shared traces in
// `apps/p3/plugins/host-bridge/test/fixture/conformance.json` run against this state and the bridge's numbers):
//
// - The window covers the page at each commit, at each page `hello` in any version and at each `bye`. A commit and a
//   page `hello` in the app's version have the app send its `hello` (`Effect.hello`), whose number the state then
//   waits for (`Event.said`): only a `ready` with that number or a later one shows the page, an older one is for a
//   `hello` before (maybe the document before's). A `bye` and a `hello` in another version drop what the window waits
//   for: nothing shows the page until a `ready` answers a `hello` the app sends later. Never after a timer.
// - Which document a message belongs to is told by number, never by when it came: the app learns of a commit from a
//   navigation event on another channel than the page's messages, in no order with them, so it says `hello` after each
//   commit, and the new document's `ready` to it is the one that counts. The page's own messages come in order over
//   one channel, a document's `bye` at its `pagehide` before the next document's `hello`, as long as both documents are
//   in one web content process; WebKit swaps it only for another site, and the window keeps to the Pi's. The limit:
//   in a swap, a `bye` of the document before coming after the next one's `hello` would drop the ask, and the page
//   would stay covered (the audit's note on ERNDL-1474).
// - Nothing of the page counts before a document of this sign-in committed (the document before the sign-in may still
//   speak; the commit has the app say `hello`, which it answers). The page is shown on a `ready` that counts with no
//   navigation away from it under way. A `ready` during such a navigation is kept, also when another navigation
//   replaces it (the page says `ready` once per `hello`, and a navigation cancelled fires no `pagehide`, so no new
//   `hello` comes): the document is shown once the latest navigation ends without a commit. A commit, a page `hello`
//   and a `bye` drop it.
// - The page is given the pointer again after each `hello` the app sends and at each `bye` (`Effect.askAgain`).
import Foundation

/// What the window shows.
enum WindowState: Equatable {
	/// Asking the Pi's command channel for its port and an owner link, and redeeming it.
	case signingIn
	/// No Pi answered on this Mac: asked again every second (the app never starts one).
	case waitingForPi
	/// Signed in: the Pi's `root` loads once the window's first safe areas are measured; a page `hello` or a commit
	/// meanwhile (`helloOwed`: a document of the Pi already in the web view) has the app say `hello` then, once it has
	/// values to say it with (ERNDL-1474, section 4, the host's rule 2; Astra, review rounds 31 and 32).
	case measuring(root: URL, helloOwed: Bool = false)
	/// The page of the signed-in Pi is covered until it is ready.
	case loading(Loading)
	/// The page is on screen.
	case shown(Shown)

	/// What a covered window waits for, and a navigation away from its document.
	struct Loading: Equatable {
		/// Whether a document committed since the sign-in: its dialogs come to the window.
		var committed: Bool
		/// Whether that document's load failed after its commit (the connection lost mid-document): it may never say
		/// `ready`. The document's, not its handshakes' (Astra and Opus, review rounds 29 and 30).
		var cutOff = false
		/// The number of the latest `hello` the app sent, while its `ready` is awaited; none while no `ready` counts.
		var asked: Int?
		/// None, or a navigation away from the document under way and whether it said `ready` meanwhile.
		var navigation: Navigation?
	}

	/// The document on screen.
	struct Shown: Equatable {
		/// The number of the latest `hello` the app sent: the page's answers about the pointer count with it or later.
		var asked: Int
		/// Whether a navigation away from it is under way.
		var navigating = false
	}

	/// A navigation away from the covered document under way.
	struct Navigation: Equatable {
		/// Whether the document said a `ready` that counts meanwhile.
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
		/// A new document committed.
		case committed
		/// A navigation ended without a commit (cancelled or failed); `replaced` if another one is under way.
		case navigationEnded(replaced: Bool)
		/// The document's load failed after its commit: the connection to the Pi was lost mid-document.
		case cutOff
		/// The page's bridge said `hello` in the app's version.
		case hello
		/// The page's bridge said `hello` in another version: it speaks nothing the app does.
		case foreignHello
		/// The page's bridge said `bye`: the document is going away, or its bridge stopped.
		case bye
		/// The page said the values numbered `sequence` (or newer) are on screen.
		case ready(sequence: Int)
		/// The app sent its `hello` numbered `hello` (`Effect.hello`).
		case said(hello: Int)
	}

	/// What the window model does for a transition.
	enum Effect: Equatable {
		/// Load the Pi's page.
		case load(URL)
		/// Send the app's `hello` and tell its number (`Event.said`).
		case hello
		/// Give the page the pointer again, forgetting its answers: after a `hello` the page answers anew; a bridge
		/// that ended (a `bye`) answers no more.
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

	/// Whether the page's answer about the pointer with the values numbered `sequence` counts: one with the latest
	/// `hello`'s values or later, from a document of this sign-in.
	func takesAnswers(_ sequence: Int) -> Bool {
		switch self {
		case .loading(let loading): loading.committed && loading.asked.map { sequence >= $0 } ?? false
		case .shown(let shown): sequence >= shown.asked
		case .signingIn, .waitingForPi, .measuring: false
		}
	}

	/// Whether the window lost the Pi: the document cut off mid-load (`Event.cutOff`) is still covered with no
	/// navigation under way, so it may never say `ready` (as the Windows app's `LostThePi`). A document that said
	/// `ready` meanwhile is shown, not lost; a commit and a sign-in start anew.
	var lostThePi: Bool {
		guard case .loading(let loading) = self else { return false }
		return loading.cutOff && loading.navigation == nil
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
			guard case .measuring(let root, let helloOwed) = self else { return (self, []) }
			let (loading, effects) = Self.load(root)
			return (loading, helloOwed ? effects + [.hello] : effects)
		case .navigationStarted:
			return (navigationStarted, [])
		case .committed:
			return committed
		case .navigationEnded(let replaced):
			// Replaced: another navigation is under way, also one whose start the window missed (WebPage's navigation
			// events of a load that failed end with it: Astra, review round 30).
			return (replaced ? navigationStarted : navigationEnded, [])
		case .cutOff:
			guard case .loading(var loading) = self, loading.committed else { return (self, []) }
			loading.cutOff = true
			return (.loading(loading), [])
		case .hello:
			if case .measuring(let root, _) = self { return (.measuring(root: root, helloOwed: true), []) }
			return covered(asking: true)
		case .foreignHello, .bye:
			if case .measuring(let root, _) = self { return (.measuring(root: root), []) }
			return covered(asking: false)
		case .ready(let sequence):
			return (ready(sequence: sequence), [])
		case .said(let hello):
			return said(hello)
		}
	}

	/// The root's load: a navigation under way, no document committed since the sign-in.
	private static func load(_ root: URL) -> (WindowState, [Effect]) {
		(.loading(Loading(committed: false, navigation: Navigation())), [.load(root)])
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

	private var committed: (WindowState, [Effect]) {
		switch self {
		case .loading, .shown:
			return (.loading(Loading(committed: true)), [.hello])
		case .measuring(let root, _):
			// A document of the Pi in the web view before the window was measured: it is owed the app's `hello` once
			// the app has values (Astra, review round 32); nothing of it counts before the root commits.
			return (.measuring(root: root, helloOwed: true), [.askAgain])
		case .signingIn, .waitingForPi:
			// The document of a sign-in given up: the window is signing in anew, and the bridge sends nothing.
			return (self, [.askAgain])
		}
	}

	private var navigationEnded: WindowState {
		switch self {
		case .loading(var loading):
			if loading.navigation?.readyMeanwhile == true, let asked = loading.asked {
				return .shown(Shown(asked: asked))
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

	/// The page covered, a `ready` kept dropped, nothing awaited; then the app's `hello` sent if `asking`, else the
	/// pointer given again. Nothing while no page of the signed-in Pi is there.
	private func covered(asking: Bool) -> (WindowState, [Effect]) {
		let loading: Loading
		switch self {
		case .loading(let current):
			loading = Loading(
				committed: current.committed, cutOff: current.cutOff, navigation: current.navigation.map { _ in Navigation() })
		case .shown(let shown):
			// The document on screen stays the window's: its dialogs still come.
			loading = Loading(committed: true, navigation: shown.navigating ? Navigation() : nil)
		case .signingIn, .waitingForPi, .measuring:
			return (self, [])
		}
		return (.loading(loading), [asking ? .hello : .askAgain])
	}

	private func said(_ hello: Int) -> (WindowState, [Effect]) {
		guard case .loading(var loading) = self else { return (self, []) }
		loading.asked = hello
		return (.loading(loading), [.askAgain])
	}

	private func ready(sequence: Int) -> WindowState {
		// Nothing of the page counts before a document of this sign-in committed: the document before the sign-in may
		// say `hello` and `ready` while the root loads (Opus and Astra, review round 29), and the commit asks anew.
		guard case .loading(var loading) = self, loading.committed, let asked = loading.asked, sequence >= asked else {
			return self
		}
		guard loading.navigation != nil else { return .shown(Shown(asked: asked)) }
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
	/// Whether a document committed and was cut off, the `hello` awaited, and a navigation under way.
	var description: String {
		var parts = [committed ? "document" : "no document"]
		if cutOff { parts.append("cut off") }
		if let asked { parts.append("asked \(asked)") }
		if let navigation { parts.append(navigation.readyMeanwhile ? "navigating, ready meanwhile" : "navigating") }
		return parts.joined(separator: ", ")
	}
}
