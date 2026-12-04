// The window's states and their transitions (WindowState.swift), event by event, beyond the shared traces
// (ConformanceTests.swift): signing in, waiting for a Pi and measuring before the first load, a page `hello` heard
// while measuring answered once measured; a commit covers and has the app say `hello`, whose number the state waits
// for, and the pointer given again; `ready` with that number or a later one shows the document, an older one nothing; a
// page `hello` in the app's version covers and is answered, one in another version and a `bye` cover and drop what is
// awaited, each dropping a kept `ready` and giving the pointer again; a `ready` during a navigation away from the
// document is kept and shows it when the latest navigation ends without a commit, also when another one replaced the
// first, and a navigation ended while another is under way has that one under way also when its start went unseen;
// nothing of the page counts while no page of the signed-in Pi is there, nor a `ready` before a document of this
// sign-in committed, also to a `hello` answered; the page's answers about the pointer count only with the latest
// `hello`'s number; the window lost the Pi when a document cut off mid-load is covered with no navigation under way,
// also after its bridge said `bye`; each reachable state's debug line and loading indicator.
import Foundation
import Testing
@testable import PiKit

@Suite struct WindowStateTests {
	private let root = URL(string: "http://127.0.0.1:8789")!

	/// A covered state.
	private func loading(
		committed: Bool = true, cutOff: Bool = false, asked: Int?, navigating: Bool = false, readyMeanwhile: Bool = false
	) -> WindowState {
		let navigation = navigating ? WindowState.Navigation(readyMeanwhile: readyMeanwhile) : nil
		return .loading(WindowState.Loading(committed: committed, cutOff: cutOff, asked: asked, navigation: navigation))
	}

	/// A shown state.
	private func shown(_ asked: Int, navigating: Bool = false) -> WindowState {
		.shown(WindowState.Shown(asked: asked, navigating: navigating))
	}

	/// The states with no page of the signed-in Pi.
	private var before: [WindowState] { [.signingIn, .waitingForPi, .measuring(root: root)] }

	/// Every state the transitions reach, with whether it takes the page's answers with the values numbered 5, its
	/// debug line and whether the cover shows a loading indicator in it.
	private var table: [(state: WindowState, answers: Bool, line: String, spinner: Bool)] {
		[
			(.signingIn, false, "signing in", true),
			(.waitingForPi, false, "waiting for Pi", false),
			(.measuring(root: root), false, "measuring the window", true),
			(loading(committed: false, asked: nil), false, "loading: no document", true),
			(loading(committed: false, asked: nil, navigating: true), false, "loading: no document, navigating", true),
			(loading(committed: false, asked: 5), false, "loading: no document, asked 5", true),
			(loading(asked: nil), false, "loading: document", true),
			(loading(asked: 5), true, "loading: document, asked 5", true),
			(loading(asked: 6), false, "loading: document, asked 6", true),
			(loading(asked: 5, navigating: true), true, "loading: document, asked 5, navigating", true),
			(loading(cutOff: true, asked: 5), true, "loading: document, cut off, asked 5", true),
			(loading(asked: 5, navigating: true, readyMeanwhile: true), true, "loading: document, asked 5, navigating, ready meanwhile", true),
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
		let rootLoads = loading(committed: false, asked: nil, navigating: true)
		#expect(WindowState.waitingForPi.after(.signedIn(root: root, measured: false)) == (.measuring(root: root), []))
		#expect(WindowState.measuring(root: root).after(.measured) == (rootLoads, [.load(root)]))
		#expect(WindowState.signingIn.after(.signedIn(root: root, measured: true)) == (rootLoads, [.load(root)]))
		// A page hello heard while measuring is answered once measured (Astra, review round 31); a bye or a hello in
		// another version takes it back.
		let measuring = WindowState.measuring(root: root)
		let owing = WindowState.measuring(root: root, helloOwed: true)
		#expect(measuring.after(.hello) == (owing, []))
		#expect(owing.after(.measured) == (rootLoads, [.load(root), .hello]))
		#expect(owing.after(.bye) == (measuring, []))
		#expect(owing.after(.foreignHello) == (measuring, []))
		// A measurement anywhere else loads nothing.
		for state in every where state != .measuring(root: root) { #expect(state.after(.measured) == (state, []), "\(state)") }
	}

	@Test func aCommitCoversHasTheAppSayHelloAndWaitsForItsNumber() {
		let committed = loading(asked: nil)
		for state in [loading(committed: false, asked: nil, navigating: true), loading(asked: 3, navigating: true, readyMeanwhile: true), shown(3), shown(3, navigating: true)] {
			#expect(state.after(.committed) == (committed, [.hello]), "\(state)")
		}
		#expect(committed.after(.said(hello: 4)) == (loading(asked: 4), [.askAgain]), "the pointer given again after it")
		// The document of a sign-in given up: the window keeps signing in, and the app says nothing.
		for state in [WindowState.signingIn, .waitingForPi] { #expect(state.after(.committed) == (state, [.askAgain]), "\(state)") }
		// One before the window was measured is owed the app's hello (Astra, review round 32).
		#expect(WindowState.measuring(root: root).after(.committed) == (.measuring(root: root, helloOwed: true), [.askAgain]))
		for state in before + [shown(3)] { #expect(state.after(.said(hello: 4)) == (state, []), "\(state)") }
	}

	@Test func readyWithTheLatestHellosNumberOrALaterOneShowsTheDocument() {
		#expect(loading(asked: 4).after(.ready(sequence: 4)) == (shown(4), []))
		#expect(loading(asked: 4).after(.ready(sequence: 9)) == (shown(4), []), "later values")
		#expect(loading(asked: 4).after(.ready(sequence: 3)) == (loading(asked: 4), []), "a hello before's")
		#expect(loading(asked: nil).after(.ready(sequence: 9)) == (loading(asked: nil), []), "nothing awaited")
		// The document of the sign-in before, also once its hello was answered (Opus and Astra, review round 29).
		for state in [loading(committed: false, asked: 7), loading(committed: false, asked: 7, navigating: true)] {
			#expect(state.after(.ready(sequence: 9)) == (state, []), "\(state)")
		}
		#expect(loading(asked: 4, navigating: true).after(.ready(sequence: 4)) == (loading(asked: 4, navigating: true, readyMeanwhile: true), []))
		#expect(shown(4, navigating: true).after(.ready(sequence: 5)) == (shown(4, navigating: true), []))
		for state in before { #expect(state.after(.ready(sequence: 9)) == (state, []), "\(state)") }
	}

	@Test func aPageHelloCoversAndIsAnsweredDroppingAKeptReady() {
		// ERNDL-1474, section 4: one path for an apply of the plugin and a document whose hello beat its commit.
		#expect(shown(4).after(.hello) == (loading(asked: nil), [.hello]))
		#expect(shown(4, navigating: true).after(.hello) == (loading(asked: nil, navigating: true), [.hello]))
		#expect(loading(asked: 4, navigating: true, readyMeanwhile: true).after(.hello) == (loading(asked: nil, navigating: true), [.hello]))
		#expect(loading(committed: false, asked: nil, navigating: true).after(.hello) == (loading(committed: false, asked: nil, navigating: true), [.hello]))
		#expect(loading(asked: nil, navigating: true).after(.said(hello: 5)) == (loading(asked: 5, navigating: true), [.askAgain]))
		for state in [WindowState.signingIn, .waitingForPi] { #expect(state.after(.hello) == (state, []), "\(state)") }
	}

	@Test func aHelloInAnotherVersionAndAByeCoverDropWhatIsAwaitedAndGiveThePointerAgain() {
		for event in [WindowState.Event.foreignHello, .bye] {
			#expect(shown(4).after(event) == (loading(asked: nil), [.askAgain]), "\(event)")
			#expect(shown(4, navigating: true).after(event) == (loading(asked: nil, navigating: true), [.askAgain]), "\(event)")
			#expect(loading(asked: 4).after(event) == (loading(asked: nil), [.askAgain]), "\(event)")
			#expect(loading(asked: 4, navigating: true, readyMeanwhile: true).after(event) == (loading(asked: nil, navigating: true), [.askAgain]), "\(event)")
			for state in before { #expect(state.after(event) == (state, []), "\(event), \(state)") }
		}
	}

	@Test func aNavigationEndingWithoutACommitShowsWhatWasReadyAlsoWhenAnotherReplacedIt() {
		#expect(loading(asked: 4).after(.navigationStarted) == (loading(asked: 4, navigating: true), []))
		#expect(shown(4).after(.navigationStarted) == (shown(4, navigating: true), []))
		let kept = loading(asked: 4, navigating: true, readyMeanwhile: true)
		#expect(kept.after(.navigationEnded(replaced: false)) == (shown(4), []))
		#expect(kept.after(.navigationEnded(replaced: true)) == (kept, []), "another navigation is under way")
		// One whose start the window missed (WebPage's events of the load that failed end with it): under way all the
		// same (Astra, review round 30).
		#expect(loading(asked: 4).after(.navigationEnded(replaced: true)) == (loading(asked: 4, navigating: true), []))
		#expect(shown(4).after(.navigationEnded(replaced: true)) == (shown(4, navigating: true), []))
		// A navigation replacing the one under way keeps it: the page says ready once per hello.
		#expect(kept.after(.navigationStarted) == (kept, []))
		#expect(loading(asked: 4, navigating: true).after(.navigationEnded(replaced: false)) == (loading(asked: 4), []))
		#expect(loading(committed: false, asked: nil, navigating: true).after(.navigationEnded(replaced: false)) == (loading(committed: false, asked: nil), []), "the root's load failed")
		#expect(shown(4, navigating: true).after(.navigationEnded(replaced: false)) == (shown(4), []))
		for state in before {
			#expect(state.after(.navigationStarted) == (state, []))
			#expect(state.after(.navigationEnded(replaced: false)) == (state, []))
		}
	}

	@Test func theWindowLostThePiWhenTheDocumentCutOffIsCoveredWithNoNavigationUnderWay() {
		let cut = loading(cutOff: true, asked: 5)
		#expect(loading(asked: 5).after(.cutOff) == (cut, []))
		#expect(cut.lostThePi)
		#expect(!loading(asked: 5).lostThePi)
		#expect(!loading(cutOff: true, asked: 5, navigating: true).lostThePi, "a navigation is under way")
		#expect(loading(committed: false, asked: nil).after(.cutOff) == (loading(committed: false, asked: nil), []), "no document of this sign-in")
		#expect(shown(5).after(.cutOff) == (shown(5), []), "it said ready meanwhile")
		for state in before { #expect(state.after(.cutOff) == (state, []) && !state.lostThePi, "\(state)") }
		// The document's, not its handshakes' (Astra, review round 29): its bridge's bye or hello keeps it.
		#expect(cut.after(.bye).0.lostThePi)
		#expect(cut.after(.hello).0.after(.said(hello: 6)).0.lostThePi)
		// A commit, a show and a sign-in drop it (Opus, review round 30).
		#expect(!cut.after(.committed).0.lostThePi)
		#expect(!cut.after(.ready(sequence: 5)).0.after(.bye).0.lostThePi)
		#expect(!cut.after(.signInStarted).0.lostThePi)
	}

	@Test func eachStateTakesTheAnswersOfItsLatestHelloAndShowsItsLineAndIndicator() {
		for row in table {
			#expect(row.state.takesAnswers(5) == row.answers, "\(row.state)")
			#expect(row.state.description == row.line)
			#expect(row.state.isLoading == row.spinner, "\(row.state)")
		}
	}
}
