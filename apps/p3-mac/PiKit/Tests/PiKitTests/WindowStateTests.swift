// The window's states and their transitions (WindowState.swift), event by event: signing in, waiting for a Pi and
// measuring before the first load; a commit, which starts a covered document numbered by the values sent to it again
// and asks the page about the pointer again; `ready` with that number or a later one shows the document, an older
// number nothing; a `ready` during a navigation away from the document is kept and shows it when the latest navigation
// ends without a commit, also when another one replaced the first; a `hello` in another version covers a shown page,
// one in the app's asks again, and so does a `bye`; the page's answers about the pointer count only with the current
// document's number; the window lost the Pi when a document cut off mid-load is covered with no navigation under way;
// each reachable state's debug line and loading indicator, in the words the Windows app uses too.
import Foundation
import Testing
@testable import PiKit

@Suite struct WindowStateTests {
	private let root = URL(string: "http://127.0.0.1:8789")!

	/// A loading state.
	private func loading(_ document: Int?, navigating: Bool = false, readyMeanwhile: Bool = false) -> WindowState {
		.loading(WindowState.Loading(document: document, navigation: navigating ? WindowState.Navigation(readyMeanwhile: readyMeanwhile) : nil))
	}

	/// A shown state.
	private func shown(_ document: Int, navigating: Bool = false) -> WindowState {
		.shown(WindowState.Shown(document: document, navigating: navigating))
	}

	/// Every state the transitions reach, with whether it takes the page's answers with the values numbered 5, its
	/// debug line and whether the cover shows a loading indicator in it.
	private var table: [(state: WindowState, answers: Bool, line: String, spinner: Bool)] {
		[
			(.signingIn, false, "signing in", true),
			(.waitingForPi, false, "waiting for Pi", false),
			(.measuring(root: root), false, "measuring the window", true),
			(loading(nil), false, "loading: no document", true),
			(loading(nil, navigating: true), false, "loading: no document, navigating", true),
			(loading(5), true, "loading: document 5", true),
			(loading(6), false, "loading: document 6", true),
			(loading(5, navigating: true), true, "loading: document 5, navigating", true),
			(loading(5, navigating: true, readyMeanwhile: true), true, "loading: document 5, navigating, ready meanwhile", true),
			(shown(5), true, "shown", false),
			(shown(4, navigating: true), true, "shown, navigating", false),
			(shown(6), false, "shown", false),
		]
	}

	/// Every state the transitions reach.
	private var every: [WindowState] { table.map(\.state) }

	@Test func signingInWaitsForAPiAndMeasuresTheWindowBeforeTheFirstLoad() {
		for state in every { #expect(state.after(.signInStarted) == (.signingIn, [.askAgain]), "\(state)") }
		#expect(WindowState.signingIn.after(.noPi) == (.waitingForPi, []))
		#expect(WindowState.waitingForPi.after(.signedIn(root: root, measured: false)) == (.measuring(root: root), []))
		#expect(WindowState.measuring(root: root).after(.measured) == (loading(nil, navigating: true), [.load(root)]))
		#expect(WindowState.signingIn.after(.signedIn(root: root, measured: true)) == (loading(nil, navigating: true), [.load(root)]))
		// A measurement anywhere else loads nothing.
		for state in every where state != .measuring(root: root) { #expect(state.after(.measured) == (state, []), "\(state)") }
	}

	@Test func aCommitStartsACoveredDocumentNumberedByTheValuesSentToItAgain() {
		for state in [loading(nil, navigating: true), loading(3, navigating: true, readyMeanwhile: true), shown(3), shown(3, navigating: true)] {
			#expect(state.after(.committed(document: 4)) == (loading(4), [.askAgain]), "\(state)")
		}
		// The document of a sign-in given up: the window keeps signing in.
		for state in [WindowState.signingIn, .waitingForPi, .measuring(root: root)] {
			#expect(state.after(.committed(document: 4)) == (state, [.askAgain]))
		}
	}

	@Test func readyWithTheDocumentsNumberOrALaterOneShowsIt() {
		#expect(loading(4).after(.ready(sequence: 4)) == (shown(4), []))
		#expect(loading(4).after(.ready(sequence: 9)) == (shown(4), []), "later values of the same document")
		#expect(loading(4).after(.ready(sequence: 3)) == (loading(4), []), "the document before's")
		#expect(loading(nil).after(.ready(sequence: 9)) == (loading(nil), []), "no document of the signed-in Pi")
		#expect(loading(4, navigating: true).after(.ready(sequence: 4)) == (loading(4, navigating: true, readyMeanwhile: true), []))
		#expect(shown(4, navigating: true).after(.ready(sequence: 5)) == (shown(4, navigating: true), []))
		for state in [WindowState.signingIn, .waitingForPi, .measuring(root: root)] {
			#expect(state.after(.ready(sequence: 9)) == (state, []))
		}
	}

	@Test func helloInAnotherVersionCoversAShownPageAndDropsAKeptReadyAndInTheAppsAsksAgain() {
		#expect(shown(4).after(.hello(version: 2)) == (loading(4), [.askAgain]))
		#expect(shown(4, navigating: true).after(.hello(version: 2)) == (loading(4, navigating: true), [.askAgain]))
		#expect(loading(4, navigating: true, readyMeanwhile: true).after(.hello(version: 2)) == (loading(4, navigating: true), [.askAgain]))
		// The app's version: the state stays; a document's new bridge has not heard of the pointer (opus and astra,
		// review round 5).
		#expect(shown(4).after(.hello(version: 1)) == (shown(4), [.askAgain]))
		#expect(loading(4, navigating: true, readyMeanwhile: true).after(.hello(version: 1)) == (loading(4, navigating: true, readyMeanwhile: true), [.askAgain]))
		for state in [WindowState.signingIn, .waitingForPi, .measuring(root: root)] {
			#expect(state.after(.hello(version: 1)) == (state, []))
		}
	}

	@Test func byeAsksAgainWhileADocumentIsThere() {
		// Astra, review round 6: a stopped bridge's answers count no more.
		for state in every {
			let effects: [WindowState.Effect] = switch state {
			case .loading, .shown: [.askAgain]
			case .signingIn, .waitingForPi, .measuring: []
			}
			#expect(state.after(.bye) == (state, effects), "\(state)")
		}
	}

	@Test func aNavigationEndingWithoutACommitShowsWhatWasReadyAlsoWhenAnotherReplacedIt() {
		#expect(loading(4).after(.navigationStarted) == (loading(4, navigating: true), []))
		#expect(shown(4).after(.navigationStarted) == (shown(4, navigating: true), []))
		let kept = loading(4, navigating: true, readyMeanwhile: true)
		#expect(kept.after(.navigationEnded(replaced: false)) == (shown(4), []))
		#expect(kept.after(.navigationEnded(replaced: true)) == (kept, []), "another navigation is under way")
		// A navigation replacing the one under way keeps it: the page says ready once for its values.
		#expect(kept.after(.navigationStarted) == (kept, []))
		#expect(loading(4, navigating: true).after(.navigationEnded(replaced: false)) == (loading(4), []))
		#expect(loading(nil, navigating: true).after(.navigationEnded(replaced: false)) == (loading(nil), []), "the root's load failed")
		#expect(shown(4, navigating: true).after(.navigationEnded(replaced: false)) == (shown(4), []))
		for state in [WindowState.signingIn, .waitingForPi, .measuring(root: root)] {
			#expect(state.after(.navigationStarted) == (state, []))
			#expect(state.after(.navigationEnded(replaced: false)) == (state, []))
		}
	}

	@Test func theWindowLostThePiWhenTheDocumentCutOffIsCoveredWithNoNavigationUnderWay() {
		#expect(loading(5).lostThePi(cutOff: 5))
		#expect(!loading(5).lostThePi(cutOff: nil))
		#expect(!loading(6).lostThePi(cutOff: 5), "another document committed since")
		#expect(!loading(5, navigating: true).lostThePi(cutOff: 5), "a navigation is under way")
		#expect(!shown(5).lostThePi(cutOff: 5), "it said ready meanwhile")
		#expect(!loading(nil).lostThePi(cutOff: nil))
		for state in [WindowState.signingIn, .waitingForPi, .measuring(root: root)] { #expect(!state.lostThePi(cutOff: 5)) }
	}

	@Test func eachStateTakesTheAnswersOfItsDocumentAndShowsItsLineAndIndicator() {
		for row in table {
			#expect(row.state.takesAnswers(5) == row.answers, "\(row.state)")
			#expect(row.state.description == row.line)
			#expect(row.state.isLoading == row.spinner, "\(row.state)")
		}
	}
}
