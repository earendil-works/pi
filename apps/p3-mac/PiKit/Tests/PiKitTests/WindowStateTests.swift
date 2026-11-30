// The window's states and their transitions (WindowState.swift), event by event: signing in, waiting for a Pi and
// measuring before the first load; a commit, which starts a covered document (trusted only once signed in) and clears
// the controls; hello in the app's version greets, another version covers again; ready shows a greeted document, or is
// kept during a navigation away from it and shows it when that navigation ends without a commit, unless another one
// replaced it (a replacing navigation keeps it); the page's controls count only from a greeted or shown document; each
// reachable state's debug line and loading indicator, in the words the Windows app uses too.
import Foundation
import Testing
@testable import PiKit

@Suite struct WindowStateTests {
	private let root = URL(string: "http://127.0.0.1:8789")!

	/// A loading state.
	private func loading(_ document: WindowState.Document, navigating: Bool = false, readyMeanwhile: Bool = false) -> WindowState {
		.loading(WindowState.Loading(document: document, navigation: navigating ? WindowState.Navigation(readyMeanwhile: readyMeanwhile) : nil))
	}

	/// Every state the transitions reach, with whether it takes the page's controls, its debug line and whether the cover
	/// shows a loading indicator in it.
	private var table: [(state: WindowState, controls: Bool, line: String, spinner: Bool)] {
		[
			(.signingIn, false, "signing in", true),
			(.waitingForPi, false, "waiting for Pi", false),
			(.measuring(root: root), false, "measuring the window", true),
			(loading(.notCommitted), false, "loading: not committed", true),
			(loading(.notCommitted, navigating: true), false, "loading: not committed, navigating", true),
			(loading(.committed), false, "loading: committed", true),
			(loading(.committed, navigating: true), false, "loading: committed, navigating", true),
			(loading(.greeted), true, "loading: greeted", true),
			(loading(.greeted, navigating: true), true, "loading: greeted, navigating", true),
			(loading(.greeted, navigating: true, readyMeanwhile: true), true, "loading: greeted, navigating, ready meanwhile", true),
			(.shown(navigating: false), true, "shown", false),
			(.shown(navigating: true), true, "shown, navigating", false),
		]
	}

	/// Every state the transitions reach.
	private var every: [WindowState] { table.map(\.state) }

	@Test func signingInWaitsForAPiAndMeasuresTheWindowBeforeTheFirstLoad() {
		for state in every { #expect(state.after(.signInStarted) == (.signingIn, [.clearControls]), "\(state)") }
		#expect(WindowState.signingIn.after(.noPi) == (.waitingForPi, []))
		#expect(WindowState.waitingForPi.after(.signedIn(root: root, measured: false)) == (.measuring(root: root), []))
		#expect(WindowState.measuring(root: root).after(.measured) == (loading(.notCommitted, navigating: true), [.load(root)]))
		#expect(WindowState.signingIn.after(.signedIn(root: root, measured: true)) == (loading(.notCommitted, navigating: true), [.load(root)]))
		// A measurement anywhere else loads nothing.
		for state in every where state != .measuring(root: root) { #expect(state.after(.measured) == (state, []), "\(state)") }
	}

	@Test func aCommitStartsACoveredDocumentTrustedOnlyOnceSignedIn() {
		for state in [loading(.greeted, navigating: true, readyMeanwhile: true), .shown(navigating: true)] {
			#expect(state.after(.committed(trusted: true)) == (loading(.committed), [.clearControls]))
			// Not the signed-in Pi's: a navigation under way stays under way, with nothing kept.
			#expect(state.after(.committed(trusted: false)) == (loading(.notCommitted, navigating: true), [.clearControls]))
		}
		#expect(WindowState.shown(navigating: false).after(.committed(trusted: false)) == (loading(.notCommitted), [.clearControls]))
		// The document of a sign-in given up: the window keeps signing in.
		for state in [WindowState.signingIn, .waitingForPi, .measuring(root: root)] {
			#expect(state.after(.committed(trusted: true)) == (state, [.clearControls]))
		}
	}

	@Test func helloInTheAppsVersionGreetsAndAnotherVersionCoversAgain() {
		#expect(loading(.committed).after(.hello(version: 1)) == (loading(.greeted), []))
		#expect(loading(.committed, navigating: true).after(.hello(version: 1)) == (loading(.greeted, navigating: true), []))
		#expect(loading(.notCommitted).after(.hello(version: 1)) == (loading(.notCommitted), []), "the previous sign-in's document")
		#expect(loading(.committed).after(.hello(version: 2)) == (loading(.committed), [.clearControls]))
		#expect(loading(.greeted, navigating: true, readyMeanwhile: true).after(.hello(version: 2))
			== (loading(.committed, navigating: true), [.clearControls]), "a ready kept before is forgotten")
		#expect(WindowState.shown(navigating: false).after(.hello(version: 2)) == (loading(.committed), [.clearControls]))
		#expect(WindowState.shown(navigating: true).after(.hello(version: 2)) == (loading(.committed, navigating: true), [.clearControls]))
		#expect(WindowState.shown(navigating: false).after(.hello(version: 1)) == (.shown(navigating: false), []))
	}

	@Test func readyShowsAGreetedDocumentOrIsKeptDuringANavigationAwayFromIt() {
		#expect(loading(.greeted).after(.ready) == (.shown(navigating: false), []))
		#expect(loading(.committed).after(.ready) == (loading(.committed), []), "hello alone or none: not shown")
		#expect(loading(.notCommitted).after(.ready) == (loading(.notCommitted), []))
		#expect(loading(.greeted, navigating: true).after(.ready) == (loading(.greeted, navigating: true, readyMeanwhile: true), []))
		#expect(WindowState.shown(navigating: true).after(.ready) == (.shown(navigating: true), []))
	}

	@Test func aNavigationEndingWithoutACommitShowsWhatWasReadyUnlessAnotherReplacedIt() {
		#expect(loading(.greeted).after(.navigationStarted) == (loading(.greeted, navigating: true), []))
		#expect(WindowState.shown(navigating: false).after(.navigationStarted) == (.shown(navigating: true), []))
		let kept = loading(.greeted, navigating: true, readyMeanwhile: true)
		#expect(kept.after(.navigationEnded(replaced: false)) == (.shown(navigating: false), []))
		#expect(kept.after(.navigationEnded(replaced: true)) == (kept, []), "another navigation is under way")
		// A navigation replacing the one under way keeps it: the document says ready once (Windows session's trace).
		#expect(kept.after(.navigationStarted) == (kept, []))
		#expect(loading(.greeted, navigating: true).after(.navigationEnded(replaced: false)) == (loading(.greeted), []))
		#expect(WindowState.shown(navigating: true).after(.navigationEnded(replaced: false)) == (.shown(navigating: false), []))
		for state in [WindowState.signingIn, .waitingForPi, .measuring(root: root)] {
			#expect(state.after(.navigationStarted) == (state, []))
			#expect(state.after(.navigationEnded(replaced: false)) == (state, []))
		}
	}

	@Test func eachStateTakesTheControlsOrNotAndShowsItsLineAndIndicator() {
		for row in table {
			#expect(row.state.takesControls == row.controls, "\(row.state)")
			#expect(row.state.description == row.line)
			#expect(row.state.isLoading == row.spinner, "\(row.state)")
		}
	}
}
