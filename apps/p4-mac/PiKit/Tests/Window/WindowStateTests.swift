// The window's states and their transitions (WindowState.swift), row by row of ERNDL-1474's "The window's states" and
// ERNDL-1185's "Recovery", beyond the shared traces (ConformanceTests.swift). Signing in: a run started again starts a
// sign-in step over and leaves any other state as it is; a sign-in starts from a page, a signed-out cover or the
// fallback, and one under way goes on; the channel's origin opens `/_p4/signed-in`, whose commit and settled end check
// the kept sign-in, a valid one signs in, none or a refused one redeems an owner link, a refused link is tried once
// more, then the fallback; signed in, the last known route loads once measured, the root when there is none, never one
// under `/_p4/`. A page that says `signedOut` signs the window out (a crashed or replaced document's counts for
// nothing; one during a navigation away at its end without a commit), which takes nothing but a sign-in, its `ready`
// after it neither. Recovery: a page's process ended reloads it in place once; the Pi lost, or a sign-in step that
// could not reach it, waits once (no Pi answering is no recovery); a second failure before a page is shown is the
// fallback, which takes a sign-in and Show anyway over the document there (a crash takes it away, a commit sets it),
// and follows the page's navigation and retry for Show anyway (a settled end asks a retry owed, whose run ends it);
// shown anyway, the bridge is silent until the page's next `hello` or a commit, and signed out; a page shown and a
// sign-in give the recovery back, a run started again keeps it. A failed script: owed while a navigation is under way
// and asked at its end, else one fresh `hello`, whose run ends it and whose failure leaves a shown page shown, asking
// no more, and gives a covered one the fallback; a commit drops it. The 8 s in `loading` offer Show anyway over a
// document and last while the window stays there. The cover: a page `hello` or a commit of a document of the Pi heard
// while measuring is answered once measured; a commit covers, has the app say `hello`, whose number the state waits
// for, the pointer given again; a fresh `hello` on a shown page moves the number its pointer answers need; `ready` with
// that number or a later one shows the document, an older one nothing; a page `hello` in the app's version covers and
// is answered, one in another version and a `bye` cover and drop what is awaited, each dropping a kept `ready` and
// giving the pointer again; a `ready` during a navigation away from the document is kept and shows it when the latest
// navigation ends without a commit, also when another one replaced the first, and a navigation ended unsettled has one
// under way also when its start went unseen; nothing of the page counts while no page of the signed-in Pi is there, nor
// a `ready` before a document of the Pi committed since the sign-in; the page's answers about the pointer count only
// with the latest `hello`'s number; the window lost the Pi when a document cut off mid-load is covered with no
// navigation under way, also after its bridge said `bye`. Each state's debug line, loading indicator, what the cover
// says and offers, trusted origin and the navigations it allows.

import Foundation
import Testing

@testable import PiKit

@Suite struct WindowStateTests {
	private let origin = URL(string: "http://127.0.0.1:8789")!

	/// A covered state.
	private func loading(
		document: Bool = true, cutOff: Bool = false, asked: Int?, navigating: Bool = false,
		readyMeanwhile: Bool = false,
		retry: WindowState.Retry = .clear, slow: Bool = false, silent: Bool = false
	) -> WindowState {
		let navigation = navigating ? WindowState.Navigation(readyMeanwhile: readyMeanwhile) : nil
		return .loading(
			WindowState.Loading(
				origin: origin, document: document, cutOff: cutOff, asked: asked, navigation: navigation, retry: retry,
				slow: slow,
				silent: silent))
	}

	/// A shown state; shown anyway, without the bridge, if `asked` is none.
	private func shown(_ asked: Int?, navigating: Bool = false, retry: WindowState.Retry = .clear) -> WindowState {
		.shown(WindowState.Shown(origin: origin, asked: asked, navigating: navigating, retry: retry))
	}

	/// The fallback, with the page's navigation and retry it keeps.
	private func fallback(
		_ reason: WindowState.Reason, document: Bool = false, navigating: Bool = false,
		retry: WindowState.Retry = .clear
	) -> WindowState {
		.fallback(
			WindowState.Fallback(
				origin: origin, reason: reason, document: document, navigating: navigating, retry: retry))
	}

	/// Whether `state`, a page's, has a navigation under way.
	private func navigating(_ state: WindowState) -> Bool {
		switch state {
		case .loading(let loading): loading.navigation != nil
		case .shown(let shown): shown.navigating
		default: false
		}
	}

	/// The states that sign in.
	private var signingIn: [WindowState] {
		[
			.connecting, .waitingForPi, .opening(origin: origin, document: false),
			.opening(origin: origin, document: true),
			.checking(origin: origin), .redeeming(origin: origin, refusedOnce: false),
			.redeeming(origin: origin, refusedOnce: true),
		]
	}

	/// The states with no page of the signed-in Pi.
	private var before: [WindowState] { signingIn + [.signedOut(origin: origin), .measuring(origin: origin)] }

	/// The states that wait for the person: signed out and the fallback.
	private var waitingForThePerson: [WindowState] {
		[.signedOut(origin: origin), fallback(.crashed), fallback(.notReady, document: true)]
	}

	/// The states with a page of the signed-in Pi.
	private var pages: [WindowState] {
		[
			loading(document: false, asked: nil, navigating: true), loading(asked: 5), loading(cutOff: true, asked: 5),
			loading(asked: 5, navigating: true, readyMeanwhile: true), shown(5), shown(4, navigating: true),
		]
	}

	/// Every state the transitions reach, with whether it takes the page's answers with the values numbered 5, its
	/// debug line and whether the cover shows a loading indicator in it.
	private var table: [(state: WindowState, answers: Bool, line: String, spinner: Bool)] {
		[
			(.connecting, false, "connecting", true),
			(.waitingForPi, false, "waiting for Pi", false),
			(.opening(origin: origin, document: false), false, "opening the sign-in", true),
			(.opening(origin: origin, document: true), false, "opening the sign-in", true),
			(.checking(origin: origin), false, "checking the sign-in", true),
			(.redeeming(origin: origin, refusedOnce: false), false, "redeeming an owner link", true),
			(.redeeming(origin: origin, refusedOnce: true), false, "redeeming an owner link", true),
			(.signedOut(origin: origin), false, "signed out", false),
			(.measuring(origin: origin), false, "measuring the window", true),
			(.measuring(origin: origin, helloOwed: true), false, "measuring the window", true),
			(loading(document: false, asked: nil), false, "loading: no document", true),
			(loading(document: false, asked: nil, navigating: true), false, "loading: no document, navigating", true),
			(loading(document: false, asked: 5), false, "loading: no document, asked 5", true),
			(loading(asked: nil), false, "loading: document", true),
			(loading(asked: 5), true, "loading: document, asked 5", true),
			(loading(asked: 6), false, "loading: document, asked 6", true),
			(loading(asked: 5, navigating: true), true, "loading: document, asked 5, navigating", true),
			(loading(cutOff: true, asked: 5), true, "loading: document, cut off, asked 5", true),
			(
				loading(asked: 5, navigating: true, readyMeanwhile: true), true,
				"loading: document, asked 5, navigating, ready meanwhile", true
			),
			(shown(5), true, "shown", false),
			(shown(4, navigating: true), true, "shown, navigating", false),
			(shown(6), false, "shown", false),
			(shown(nil), false, "shown", false),
			(loading(asked: 5, retry: .owed, slow: true), true, "loading: document, asked 5, slow", true),
			(
				loading(document: false, asked: nil, retry: .asking, slow: true), false, "loading: no document, slow",
				true
			),
			(shown(5, retry: .asking), true, "shown", false),
			(fallback(.crashed), false, "fallback: crashed", false),
			(fallback(.unreachable, document: true), false, "fallback: unreachable", false),
			(fallback(.signInRefused), false, "fallback: signInRefused", false),
			(fallback(.notReady, document: true), false, "fallback: notReady", false),
		]
	}

	/// Every state the transitions reach.
	private var every: [WindowState] { table.map(\.state) }

	/// The root's load, signed in to `origin`.
	private var rootLoads: (WindowState, [WindowState.Effect]) {
		(loading(document: false, asked: nil, navigating: true), [.load(origin: origin, route: "/")])
	}

	@Test func aRunStartedAgainStartsASignInStepOverAndLeavesAnyOtherStateAsItIs() {
		// Owner, 2026-12-05: the window picks up where it is; a sign-in step's effect went with the run before.
		for state in every {
			for recovered in [false, true] {
				let (machine, effects) = state.taking(.runStarted, recovered: recovered, route: "/w/pi")
				// The sign-in steps by the test's own list, not the production predicate (Astra, review round 52).
				if signingIn.contains(state) {
					#expect(machine == WindowMachine(.connecting, recovered: recovered, route: "/w/pi"), "\(state)")
					#expect(effects == [.giveAgain, .ask], "\(state)")
				} else {
					// (A shown page has given the recovery back already: `take` keeps it so.)
					let kept = WindowMachine(state, recovered: recovered && !state.isShown, route: "/w/pi")
					#expect(machine == kept && effects.isEmpty, "\(state)")
				}
			}
		}
	}

	@Test func aSignInStartsFromAPageASignedOutCoverOrTheFallbackAndOneUnderWayGoesOn() {
		for state in pages + waitingForThePerson + [.measuring(origin: origin)] {
			let (machine, effects) = state.taking(.signInStarted(route: "/w/pi?tab=2#top"), recovered: true)
			#expect(machine == WindowMachine(.connecting, recovered: false, route: "/w/pi?tab=2#top"), "\(state)")
			#expect(effects == [.giveAgain, .ask], "\(state)")
		}
		for state in signingIn {
			let (machine, effects) = state.taking(.signInStarted(route: "/w/pi"), recovered: true)
			#expect(machine == WindowMachine(state, recovered: true) && effects.isEmpty, "\(state)")
		}
	}

	@Test func signedInTheLastKnownRouteLoadsTheRootWhenThereIsNoneNeverOneUnderP4() {
		let checking = WindowState.checking(origin: origin)
		let loads = loading(document: false, asked: nil, navigating: true)
		for (route, address) in [
			("/w/pi/s/1?tab=2#end", "/w/pi/s/1?tab=2#end"), (nil, "/"), ("/_p4/sign-in/owner/x", "/"),
		] {
			var machine = WindowMachine(checking, recovered: false, route: route)
			#expect(machine.take(.checked(.valid(measured: true))) == [.load(origin: origin, route: address)])
			#expect(machine.state == loads)
		}
		// A route the window learns later replaces it; one under /_p4/ leaves it as it was.
		for (learned, route) in [("/_p4/signed-in", "/w/pi"), ("/w/other", "/w/other"), (nil, "/w/pi")] {
			var machine = WindowMachine(shown(4), recovered: false, route: "/w/pi")
			_ = machine.take(.signInStarted(route: learned))
			#expect(machine.route == route, "\(learned ?? "none")")
			machine = WindowMachine(shown(4), recovered: false, route: "/w/pi")
			_ = machine.take(.lost(route: learned))
			#expect(machine.route == route, "\(learned ?? "none")")
		}
		#expect(
			PiWindowModel.address(of: "/w/pi?x=1#y", on: origin).absoluteString == "http://127.0.0.1:8789/w/pi?x=1#y")
		#expect(
			PiWindowModel.address(of: "//notes/today", on: origin).absoluteString
				== "http://127.0.0.1:8789//notes/today", "a path, not a host")
		#expect(PiWindowModel.route(of: URL(string: "http://127.0.0.1:8789/w/pi?x=1#y")!) == "/w/pi?x=1#y")
		#expect(PiWindowModel.route(of: URL(string: "http://127.0.0.1:8789")!) == "/")
		#expect(PiWindowModel.route(of: URL(string: "http://127.0.0.1:8789/_p4/signed-in")!) == nil)
	}

	@Test func theChannelsOriginOpensTheSignInAndNoPiWaits() {
		#expect(
			WindowState.connecting.after(.connected(origin: origin)) == (
				.opening(origin: origin, document: false), [.open(origin: origin)]
			))
		#expect(WindowState.connecting.after(.noPi) == (.waitingForPi, [.wait]))
		#expect(WindowState.waitingForPi.after(.waited) == (.connecting, [.ask]))
		// Each result moves only the state that asked for it.
		for state in every where state != .connecting {
			#expect(state.after(.connected(origin: origin)) == (state, []), "\(state)")
			#expect(state.after(.noPi) == (state, []), "\(state)")
		}
		for state in every where state != .waitingForPi { #expect(state.after(.waited) == (state, []), "\(state)") }
	}

	@Test func theSignInsDocumentIsCheckedOnceItCommittedAndNoNavigationMayStillCommit() {
		let opening = WindowState.opening(origin: origin, document: false)
		let opened = WindowState.opening(origin: origin, document: true)
		#expect(opening.after(.committed(document: true, settled: true)) == (opened, []))
		#expect(opened.after(.committed(document: false, settled: true)) == (opening, []), "an about: page")
		#expect(opened.after(.navigationEnded(settled: true)) == (.checking(origin: origin), [.check(origin: origin)]))
		#expect(opening.after(.navigationEnded(settled: true)) == (.waitingForPi, [.wait]), "it never came")
		#expect(opening.taking(.navigationEnded(settled: true)).0.recovered, "a recovery")
		for state in [opening, opened] {
			#expect(state.after(.navigationEnded(settled: false)) == (state, []), "another navigation may still commit")
			#expect(state.after(.navigationStarted) == (state, []))
		}
	}

	@Test func aValidSignInSignsInNoneOrARefusedOneRedeemsAnOwnerLinkAndAFailureWaitsOnce() {
		let checking = WindowState.checking(origin: origin)
		#expect(checking.after(.checked(.valid(measured: true))) == rootLoads)
		#expect(checking.after(.checked(.valid(measured: false))) == (.measuring(origin: origin), []))
		for found in [WindowState.Checked.none, .refused] {
			#expect(
				checking.after(.checked(found)) == (
					.redeeming(origin: origin, refusedOnce: false), [.redeem(origin: origin)]
				), "\(found)")
		}
		#expect(checking.after(.checked(.failed)) == (.waitingForPi, [.wait]))
		#expect(checking.taking(.checked(.failed)).0.recovered, "a recovery")
		for state in every where state != checking {
			#expect(state.after(.checked(.valid(measured: true))) == (state, []), "\(state)")
		}
	}

	@Test func aRedeemedLinkSignsInARefusedOneIsTriedOnceMoreThenTheFallback() {
		let redeeming = WindowState.redeeming(origin: origin, refusedOnce: false)
		let again = WindowState.redeeming(origin: origin, refusedOnce: true)
		for state in [redeeming, again] {
			#expect(state.after(.redeemed(.kept(measured: true))) == rootLoads, "\(state)")
			#expect(state.after(.redeemed(.kept(measured: false))) == (.measuring(origin: origin), []), "\(state)")
			#expect(state.after(.redeemed(.failed)) == (.waitingForPi, [.wait]), "\(state)")
		}
		#expect(redeeming.after(.redeemed(.refused)) == (again, [.redeem(origin: origin)]))
		#expect(again.after(.redeemed(.refused)) == (fallback(.signInRefused), []))
		#expect(!again.taking(.redeemed(.refused)).0.recovered, "no recovery spent")
		for state in every where ![redeeming, again].contains(state) {
			#expect(state.after(.redeemed(.kept(measured: true))) == (state, []), "\(state)")
		}
	}

	@Test func signedInTheRouteLoadsOnceTheWindowIsMeasured() {
		let measuring = WindowState.measuring(origin: origin)
		let owing = WindowState.measuring(origin: origin, helloOwed: true)
		#expect(measuring.after(.measured) == rootLoads)
		// A page hello or a commit of a document of the Pi heard while measuring is answered once measured (Astra,
		// review rounds 31 and 32); a bye or a hello in another version takes it back; another commit is no Pi's.
		#expect(measuring.after(.hello) == (owing, []))
		#expect(measuring.after(.committed(document: true, settled: true)) == (owing, []))
		#expect(measuring.after(.committed(document: false, settled: true)) == (measuring, []))
		#expect(owing.after(.measured) == (rootLoads.0, rootLoads.1 + [.hello]))
		#expect(owing.after(.bye) == (measuring, []))
		#expect(owing.after(.foreignHello) == (measuring, []))
		// A measurement anywhere else loads nothing.
		for state in every where ![measuring, owing].contains(state) {
			#expect(state.after(.measured) == (state, []), "\(state)")
		}
	}

	@Test func aPageThatShowsItselfSignedOutSignsTheWindowOutWhichTakesNothingButASignIn() {
		let signedOut = WindowState.signedOut(origin: origin)
		// With a navigation under way it waits for its end (aSignedOutHeardDuringANavigationAwayWaitsForItsEnd).
		for state in pages where state.page?.document == true && !navigating(state) {
			#expect(state.after(.signedOut(sequence: 5)) == (signedOut, []), "\(state)")
		}
		// No document of the Pi there (a dead or replaced one's result: Astra, review round 40).
		let noDocument = loading(document: false, asked: nil, navigating: true)
		#expect(noDocument.after(.signedOut(sequence: 5)) == (noDocument, []))
		for state in before + [fallback(.notReady, document: true)] {
			#expect(state.after(.signedOut(sequence: 5)) == (state, []), "\(state)")
		}
	}

	@Test func aSignedOutCountsWithTheNumberOfTheLatestHelloOrANewerOne() {
		// ERNDL-1474, section 6 (owner, 2026-12-05): told by number, as `ready`, so a document before's late one counts
		// for nothing.
		let signedOut = WindowState.signedOut(origin: origin)
		#expect(loading(asked: 5).after(.signedOut(sequence: 4)) == (loading(asked: 5), []), "older")
		#expect(loading(asked: 5).after(.signedOut(sequence: 6)) == (signedOut, []), "newer")
		#expect(shown(5).after(.signedOut(sequence: 5)) == (signedOut, []), "after its ready")
		#expect(loading(asked: nil).after(.signedOut(sequence: 5)) == (loading(asked: nil), []), "nothing asked")
		// The document leaves: a bye, a hello in another version, a commit (until the new one is asked), a crash.
		for left: WindowState.Event in [.bye, .foreignHello, .committed(document: true, settled: true), .crashed] {
			let machine = loading(asked: 5).then(left, .signedOut(sequence: 5))
			#expect(machine.state != signedOut && machine.latestHello == nil, "\(left): \(machine.state)")
		}
		let asked = loading(asked: 5).then(.committed(document: true, settled: true), .said(hello: 6))
		#expect(asked.then(.signedOut(sequence: 5)).state == loading(asked: 6), "the document before's")
		#expect(asked.then(.signedOut(sequence: 6)).state == signedOut)
		// The fallback waits for the person, keeping the number; shown anyway, the page is still that document.
		let (lost, _) = loading(asked: 5).taking(.lost(route: nil), recovered: true)
		#expect(lost.state.trouble == .unreachable && lost.latestHello == 5)
		#expect(lost.then(.signedOut(sequence: 5)).state == lost.state)
		#expect(lost.then(.showAnyway, .signedOut(sequence: 5)).state == signedOut)
		// A retry's hello said under the fallback is the latest (Astra and Opus, review round 58): an older one, late
		// after Show anyway, counts for nothing; the retry's own counts, also after a commit under the fallback.
		var retrying = WindowMachine(loading(asked: 4, navigating: true), recovered: true).then(
			.scriptFailed, .lost(route: nil))
		#expect(retrying.state.trouble == .unreachable)
		#expect(retrying.take(.navigationEnded(settled: true)) == [.hello])
		let retried = retrying.then(.said(hello: 7))
		#expect(retried.latestHello == 7)
		#expect(retried.then(.signedOut(sequence: 7)).state == retried.state, "the fallback waits for the person")
		#expect(retried.then(.showAnyway, .signedOut(sequence: 4)).state.isShown, "older than the retry's")
		#expect(retried.then(.showAnyway, .signedOut(sequence: 7)).state == signedOut)
		let committedUnder = lost.then(.committed(document: true, settled: true))
		#expect(committedUnder.latestHello == nil)
		#expect(committedUnder.then(.said(hello: 6), .showAnyway, .signedOut(sequence: 6)).state == signedOut)
	}

	@Test func aSignedOutHeardDuringANavigationAwayWaitsForItsEnd() {
		// ERNDL-1474, the window's states (the audit session, from the macOS app): a commit drops it, the next
		// document speaking for itself; an end without one applies it, also over a ready kept meanwhile.
		let signedOut = WindowState.signedOut(origin: origin)
		var heard = WindowState.Navigation(readyMeanwhile: true)
		heard.signedOutMeanwhile = true
		let loadingHeard = WindowState.loading(.init(origin: origin, document: true, asked: 4, navigation: heard))
		#expect(
			loading(asked: 4, navigating: true, readyMeanwhile: true).after(.signedOut(sequence: 4)) == (
				loadingHeard, []
			))
		#expect(loadingHeard.after(.navigationEnded(settled: true)) == (signedOut, []))
		#expect(
			loadingHeard.after(.navigationEnded(settled: false)).0 == loadingHeard, "another navigation is under way")
		#expect(loadingHeard.after(.committed(document: true, settled: true)) == (loading(asked: nil), [.hello]))
		let shownHeard = WindowState.shown(.init(origin: origin, asked: 4, navigating: true, signedOutMeanwhile: true))
		#expect(shown(4, navigating: true).after(.signedOut(sequence: 4)) == (shownHeard, []))
		#expect(shownHeard.after(.navigationEnded(settled: true)) == (signedOut, []))
		#expect(shownHeard.after(.committed(document: true, settled: true)) == (loading(asked: nil), [.hello]))
		// A page hello or a bye covering it keeps it.
		#expect(shownHeard.after(.bye).0.after(.navigationEnded(settled: true)).0 == signedOut)
		// No navigation under way: at once.
		#expect(shown(4).after(.signedOut(sequence: 4)) == (signedOut, []))
		// Show anyway keeps it; the fallback keeps it, a commit there drops it, a settled end there applies it; a crash
		// drops it with its document (Opus and Astra, review round 48).
		var slowHeard = WindowState.Loading(origin: origin, document: true, asked: 4, navigation: heard)
		slowHeard.slow = true
		let shownAnyway = WindowState.loading(slowHeard).after(.showAnyway).0
		#expect(shownAnyway.after(.navigationEnded(settled: true)).0 == signedOut)
		let (lost, _) = loadingHeard.taking(.lost(route: nil), recovered: true)
		guard case .fallback(let kept) = lost.state else {
			Issue.record("no fallback: \(lost.state)")
			return
		}
		#expect(kept.signedOutMeanwhile)
		#expect(lost.state.after(.navigationEnded(settled: true)).0 == signedOut)
		#expect(lost.state.after(.showAnyway).0.after(.navigationEnded(settled: true)).0 == signedOut)
		let committed = lost.state.after(.committed(document: true, settled: true)).0
		#expect(
			committed.after(.showAnyway).0.after(.navigationStarted).0.after(.navigationEnded(settled: true)).0.isShown)
		// A crash under the fallback: its document and what it said are gone; the unreachable fallback stays.
		let crashedUnder = lost.state.after(.crashed).0
		#expect(crashedUnder.after(.navigationEnded(settled: true)).0.trouble == .unreachable)
		let (crashed, _) = loadingHeard.taking(.crashed)
		#expect(crashed.state.after(.navigationEnded(settled: true)).0 == loading(document: false, asked: nil))
	}

	@Test func signedOutAndTheFallbackTakeNothingButASignInAndShowAnywayOverADocument() {
		let events: [WindowState.Event] = [
			.connected(origin: origin), .noPi, .waited, .checked(.valid(measured: true)),
			.redeemed(.kept(measured: true)),
			.signedOut(sequence: 5), .measured, .navigationEnded(settled: true), .cutOff,
			.lost(route: "/w/pi"), .hello, .foreignHello, .bye,
			.ready(sequence: 9), .said(hello: 9), .delivered, .slow,
		]
		for state in waitingForThePerson {
			for event in events {
				let (machine, effects) = state.taking(event, recovered: true)
				// The state and the recovery; a hello said there is the latest (round 58), which the state ignores.
				#expect(machine.state == state && machine.recovered && effects.isEmpty, "\(state), \(event)")
			}
		}
		for state in [WindowState.signedOut(origin: origin), fallback(.crashed), fallback(.unreachable)] {
			#expect(state.after(.showAnyway) == (state, []), "no document of the Pi there: \(state)")
		}
		for reason in [WindowState.Reason.unreachable, .notReady] {
			let (machine, effects) = fallback(reason, document: true).taking(.showAnyway, recovered: true)
			#expect(machine == WindowMachine(shown(nil), recovered: false) && effects.isEmpty, "\(reason)")
		}
		// A commit: signed out stays so; the fallback offers Show anyway over the document there now (Astra, review
		// round 38: an about: page after the Pi's).
		let signedOut = WindowState.signedOut(origin: origin)
		#expect(signedOut.after(.committed(document: true, settled: true)) == (signedOut, []))
		#expect(signedOut.after(.scriptFailed) == (signedOut, []))
		for (from, to) in [(true, false), (false, true), (true, true)] {
			let (machine, effects) = fallback(.unreachable, document: from).taking(
				.committed(document: to, settled: true), recovered: true)
			#expect(machine == WindowMachine(fallback(.unreachable, document: to), recovered: true) && effects.isEmpty)
		}
		// A crash: signed out stays so; the fallback's document is gone, so no Show anyway over it.
		#expect(
			WindowState.signedOut(origin: origin).taking(.crashed, recovered: true) == (
				WindowMachine(.signedOut(origin: origin), recovered: true), []
			))
		for document in [false, true] {
			let (machine, effects) = fallback(.notReady, document: document).taking(.crashed, recovered: true)
			#expect(machine == WindowMachine(fallback(.notReady), recovered: true) && effects.isEmpty)
		}
	}

	@Test func theFallbackKeepsThePagesNavigationAndRetryForShowAnywayAndACommitUnderItSettlesThem() {
		// Astra, review round 40, as the reference: a navigation under way and an owed retry come back with Show
		// anyway.
		let (lost, _) = loading(asked: 4, navigating: true, retry: .owed).taking(.lost(route: nil), recovered: true)
		let expected = WindowState.Fallback(
			origin: origin, reason: .unreachable, document: true, navigating: true, retry: .owed)
		#expect(lost.state == .fallback(expected))
		let (shownAgain, _) = lost.state.taking(.showAnyway, recovered: true)
		#expect(shownAgain.state == shown(nil, navigating: true, retry: .owed))
		#expect(shownAgain.state.after(.navigationEnded(settled: true)) == (shown(nil, retry: .asking), [.hello]))
		// A commit under the fallback settles them; from a sign-in step there are none.
		let committed = lost.state.after(.committed(document: true, settled: true)).0
		#expect(committed == .fallback(.init(origin: origin, reason: .unreachable, document: true)))
		let (signIn, _) = WindowState.checking(origin: origin).taking(.checked(.failed), recovered: true)
		#expect(signIn.state == fallback(.unreachable))
		// Navigations under the cover are followed for Show anyway, a retry owed asked at a settled end (Astra and
		// Opus, review round 41; the audit session).
		#expect(
			lost.state.after(.navigationEnded(settled: true)) == (
				fallback(.unreachable, document: true, retry: .asking), [.hello]
			))
		#expect(lost.state.after(.navigationEnded(settled: false)).0 == lost.state)
		let started = fallback(.unreachable, document: true).after(.navigationStarted)
		#expect(started == (fallback(.unreachable, document: true, navigating: true), []))
		// The hello asked there ran: the retry ends (Astra, review round 42); an unsettled end, another navigation
		// under way.
		let asked = fallback(.unreachable, document: true, retry: .asking)
		#expect(asked.after(.delivered) == (fallback(.unreachable, document: true), []))
		// A failed script there follows the page too: owed under a navigation, else one fresh hello, whose failure
		// ends the retry where a covered page would get the fallback (Astra, review round 44).
		#expect(
			fallback(.unreachable, document: true, navigating: true).after(.scriptFailed) == (
				fallback(.unreachable, document: true, navigating: true, retry: .owed), []
			))
		#expect(fallback(.unreachable, document: true).after(.scriptFailed) == (asked, [.hello]))
		#expect(asked.after(.scriptFailed) == (fallback(.unreachable, document: true), []))
		#expect(
			fallback(.unreachable, document: true).after(.navigationEnded(settled: false)).0
				== fallback(.unreachable, document: true, navigating: true))
	}

	@Test func aPagesProcessEndedReloadsItInPlaceOnceThenTheFallback() {
		for state in pages {
			let (machine, effects) = state.taking(.crashed, route: "/w/pi")
			#expect(
				machine
					== WindowMachine(
						loading(document: false, asked: nil, navigating: true), recovered: true, route: "/w/pi"),
				"\(state)")
			#expect(effects == [.giveAgain, .reload(origin: origin, route: "/w/pi")], "\(state)")
			let expected = fallback(.crashed, navigating: navigating(state))
			#expect(
				state.taking(.crashed, recovered: true) == (WindowMachine(expected, recovered: true), [.giveAgain]),
				"\(state)")
		}
		// Never a sign-in: a sign-in step reaches it as its effect's failure; nothing is loaded while measuring.
		for state in before {
			#expect(state.taking(.crashed) == (WindowMachine(state, recovered: false), []), "\(state)")
		}
	}

	@Test func thePiLostWaitsOnceAndSignsInAgainThenTheFallbackOfferingShowAnywayOverADocument() {
		for state in pages {
			let (machine, effects) = state.taking(.lost(route: "/w/pi/s/1"))
			#expect(machine == WindowMachine(.waitingForPi, recovered: true, route: "/w/pi/s/1"), "\(state)")
			#expect(effects == [.giveAgain, .wait], "\(state)")
			let document = state.page?.document ?? false
			let expected = fallback(.unreachable, document: document, navigating: navigating(state))
			let (lost, giving) = state.taking(.lost(route: nil), recovered: true)
			// The fallback keeps the document's latest hello (aSignedOutCountsWithTheNumberOfTheLatestHello…).
			#expect(lost.state == expected && lost.recovered && giving == [.giveAgain], "\(state)")
		}
		for state in before {
			#expect(state.taking(.lost(route: "/w/pi")) == (WindowMachine(state, recovered: false), []), "\(state)")
		}
		// A sign-in step that could not reach the Pi, the second time.
		let steps: [(WindowState, WindowState.Event)] = [
			(.opening(origin: origin, document: false), .navigationEnded(settled: true)),
			(.checking(origin: origin), .checked(.failed)),
			(.redeeming(origin: origin, refusedOnce: false), .redeemed(.failed)),
			(.redeeming(origin: origin, refusedOnce: true), .redeemed(.failed)),
		]
		for (state, event) in steps {
			#expect(
				state.taking(event, recovered: true) == (WindowMachine(fallback(.unreachable), recovered: true), []),
				"\(state)")
		}
		// Waiting for the local Pi's socket is no recovery: it spends and sets nothing.
		for recovered in [false, true] {
			#expect(
				WindowState.connecting.taking(.noPi, recovered: recovered) == (
					WindowMachine(.waitingForPi, recovered: recovered), [.wait]
				))
			#expect(
				WindowState.waitingForPi.taking(.waited, recovered: recovered) == (
					WindowMachine(.connecting, recovered: recovered), [.ask]
				))
		}
	}

	@Test func aPageShownGivesTheRecoveryBack() {
		#expect(
			loading(asked: 4).taking(.ready(sequence: 4), recovered: true).0
				== WindowMachine(shown(4), recovered: false))
		let kept = loading(asked: 4, navigating: true, readyMeanwhile: true)
		#expect(
			kept.taking(.navigationEnded(settled: true), recovered: true).0 == WindowMachine(shown(4), recovered: false)
		)
		let anyway = loading(asked: 4, slow: true).taking(.showAnyway, recovered: true).0
		#expect(anyway.state == shown(nil) && !anyway.recovered)
		// Covered, it keeps it.
		#expect(loading(asked: 4).taking(.ready(sequence: 3), recovered: true).0.recovered)
		#expect(shown(4).taking(.committed(document: true, settled: true), recovered: true).0.recovered)
	}

	@Test func aFailedScriptIsOwedToANavigationsEndElseOneFreshHelloWhoseFailureEndsIt() {
		// A navigation under way: owed, asked at its end, settled.
		#expect(
			loading(asked: 4, navigating: true).after(.scriptFailed) == (
				loading(asked: 4, navigating: true, retry: .owed), []
			))
		#expect(shown(4, navigating: true).after(.scriptFailed) == (shown(4, navigating: true, retry: .owed), []))
		#expect(
			loading(asked: 4, navigating: true, retry: .owed).after(.navigationEnded(settled: true)) == (
				loading(asked: 4, retry: .asking), [.hello]
			))
		#expect(
			shown(4, navigating: true, retry: .owed).after(.navigationEnded(settled: true)) == (
				shown(4, retry: .asking), [.hello]
			))
		#expect(
			loading(asked: 4, navigating: true, readyMeanwhile: true, retry: .owed).after(
				.navigationEnded(settled: true)) == (shown(4, retry: .asking), [.hello]))
		#expect(
			shown(4, navigating: true, retry: .owed).after(.navigationEnded(settled: false)) == (
				shown(4, navigating: true, retry: .owed), []
			))
		// A commit's hello carries it.
		#expect(
			shown(4, navigating: true, retry: .owed).after(.committed(document: true, settled: true)) == (
				loading(asked: nil), [.hello]
			))
		// None under way: one fresh hello; its run ends it (not its number: Event.said is the send).
		#expect(loading(asked: 4).after(.scriptFailed) == (loading(asked: 4, retry: .asking), [.hello]))
		#expect(loading(asked: 4, retry: .owed).after(.scriptFailed) == (loading(asked: 4, retry: .asking), [.hello]))
		#expect(shown(4).after(.scriptFailed) == (shown(4, retry: .asking), [.hello]))
		#expect(
			loading(asked: 4, retry: .asking).after(.said(hello: 5)) == (
				loading(asked: 5, retry: .asking), [.giveAgain]
			))
		#expect(loading(asked: 4, retry: .asking).after(.delivered) == (loading(asked: 4), []))
		#expect(shown(4, retry: .asking).after(.delivered) == (shown(4), []))
		#expect(shown(4, retry: .owed).after(.delivered) == (shown(4, retry: .owed), []))
		// Its failure: a shown page stays shown and asks no more, until a later hello ran or a commit (Astra, review
		// round 38: the pointer given again with the fresh hello failed and asked again without end); a covered one
		// gets the fallback.
		#expect(shown(4, retry: .asking).after(.scriptFailed) == (shown(4, retry: .asking), []))
		#expect(shown(4, retry: .asking).after(.scriptFailed).0.after(.scriptFailed) == (shown(4, retry: .asking), []))
		#expect(
			shown(4, retry: .asking).after(.delivered).0.after(.scriptFailed) == (shown(4, retry: .asking), [.hello]))
		// The retry ends there: shown anyway, the next failure is owed one fresh hello (Opus and Astra, review round
		// 41).
		#expect(loading(asked: 4, retry: .asking).after(.scriptFailed) == (fallback(.notReady, document: true), []))
		#expect(loading(document: false, asked: nil, retry: .asking).after(.scriptFailed) == (fallback(.notReady), []))
		let shownAnyway = fallback(.notReady, document: true).after(.showAnyway).0
		#expect(shownAnyway.after(.scriptFailed) == (shown(nil, retry: .asking), [.hello]))
		// A page hello or a bye covers, the retry kept.
		#expect(shown(4, retry: .asking).after(.bye) == (loading(asked: nil, retry: .asking), [.giveAgain]))
		for state in before {
			#expect(state.after(.scriptFailed) == (state, []) && state.after(.delivered) == (state, []), "\(state)")
		}
	}

	@Test func the8SecondsOfferShowAnywayOverADocumentAndLastWhileTheWindowStaysLoading() {
		#expect(loading(asked: 4).after(.slow) == (loading(asked: 4, slow: true), []))
		let slow = loading(asked: 4, slow: true)
		// Loading to loading keeps it: a commit, a page hello, a crash's reload.
		#expect(slow.after(.committed(document: true, settled: true)).0 == loading(asked: nil, slow: true))
		#expect(slow.after(.hello).0 == loading(asked: nil, slow: true))
		#expect(slow.taking(.crashed).0.state == loading(document: false, asked: nil, navigating: true, slow: true))
		// Entering it again starts anew.
		#expect(shown(4).after(.committed(document: true, settled: true)).0 == loading(asked: nil))
		#expect(slow.after(.ready(sequence: 4)).0.after(.bye).0 == loading(asked: nil))
		#expect(
			loading(document: false, asked: nil, slow: true).after(.showAnyway) == (
				loading(document: false, asked: nil, slow: true), []
			), "no document")
		#expect(loading(asked: 4).after(.showAnyway) == (loading(asked: 4), []), "not slow")
		#expect(slow.after(.showAnyway) == (shown(nil), []))
		// Shown anyway, without the bridge until the page's next hello, which covers it and is answered; a navigation
		// under way and a retry stay.
		let navigating = loading(asked: 4, navigating: true, retry: .owed, slow: true)
		#expect(navigating.after(.showAnyway) == (shown(nil, navigating: true, retry: .owed), []))
		#expect(!shown(nil).speaksBridge && shown(4).speaksBridge && loading(asked: nil).speaksBridge)
		// Waiting for the person, the app says nothing (Astra, review round 41: a late signed-out result over a page
		// shown anyway made it speak again).
		#expect(slow.then(.showAnyway, .signedOut(sequence: 4)).state == .signedOut(origin: origin))
		#expect(!WindowState.signedOut(origin: origin).speaksBridge)
		#expect(shown(nil).after(.hello) == (loading(asked: nil), [.hello]))
		// Covered by a bye or a hello in another version, it stays silent until the page's hello or a commit (Astra,
		// review round 39).
		for event in [WindowState.Event.bye, .foreignHello] {
			let (covered, effects) = shown(nil).after(event)
			#expect(covered == loading(asked: nil, silent: true) && effects == [.giveAgain] && !covered.speaksBridge)
			#expect(covered.after(.bye).0 == loading(asked: nil, silent: true))
			#expect(covered.after(.hello) == (loading(asked: nil), [.hello]))
			#expect(covered.after(.committed(document: true, settled: true)).0 == loading(asked: nil))
		}
		#expect(!shown(nil).takesAnswers(.max))
		for state in before + [shown(4)] { #expect(state.after(.slow) == (state, []), "\(state)") }
	}

	@Test func aCommitCoversHasTheAppSayHelloAndWaitsForItsNumber() {
		for state in [
			loading(document: false, asked: nil, navigating: true),
			loading(asked: 3, navigating: true, readyMeanwhile: true), shown(3), shown(3, navigating: true),
		] {
			#expect(
				state.after(.committed(document: true, settled: true)) == (loading(asked: nil), [.hello]), "\(state)")
			// No document of the Pi (an about: page): nothing of it counts.
			#expect(
				state.after(.committed(document: false, settled: true)) == (
					loading(document: false, asked: nil), [.hello]
				), "\(state)")
		}
		// Another navigation may still commit (WebView2's; never on macOS): it stays under way, if one was.
		for state in [loading(document: false, asked: nil, navigating: true), shown(3, navigating: true)] {
			#expect(
				state.after(.committed(document: true, settled: false)) == (
					loading(asked: nil, navigating: true), [.hello]
				), "\(state)")
		}
		for state in [loading(asked: 3), shown(3)] {
			#expect(
				state.after(.committed(document: true, settled: false)) == (loading(asked: nil), [.hello]),
				"none was under way: \(state)")
		}
		#expect(
			loading(asked: nil).after(.said(hello: 4)) == (loading(asked: 4), [.giveAgain]),
			"the pointer given again after it")
		// The document before the sign-in, or of a sign-in given up: it counts for nothing.
		for state in signingIn
		where state != .opening(origin: origin, document: false) && state != .opening(origin: origin, document: true) {
			#expect(state.after(.committed(document: true, settled: true)) == (state, []), "\(state)")
		}
		for state in before { #expect(state.after(.said(hello: 4)) == (state, []), "\(state)") }
		// A fresh hello on a shown page (a failed script's): its answers about the pointer count from it on (Astra,
		// review round 37).
		#expect(shown(3).after(.said(hello: 4)) == (shown(4), [.giveAgain]))
	}

	@Test func readyWithTheLatestHellosNumberOrALaterOneShowsTheDocument() {
		#expect(loading(asked: 4).after(.ready(sequence: 4)) == (shown(4), []))
		#expect(loading(asked: 4).after(.ready(sequence: 9)) == (shown(4), []), "later values")
		#expect(loading(asked: 4).after(.ready(sequence: 3)) == (loading(asked: 4), []), "a hello before's")
		#expect(loading(asked: nil).after(.ready(sequence: 9)) == (loading(asked: nil), []), "nothing awaited")
		// The document before the sign-in, also once its hello was answered (Opus and Astra, review round 29).
		for state in [loading(document: false, asked: 7), loading(document: false, asked: 7, navigating: true)] {
			#expect(state.after(.ready(sequence: 9)) == (state, []), "\(state)")
		}
		#expect(
			loading(asked: 4, navigating: true).after(.ready(sequence: 4)) == (
				loading(asked: 4, navigating: true, readyMeanwhile: true), []
			))
		#expect(shown(4, navigating: true).after(.ready(sequence: 5)) == (shown(4, navigating: true), []))
		for state in before { #expect(state.after(.ready(sequence: 9)) == (state, []), "\(state)") }
	}

	@Test func aPageHelloCoversAndIsAnsweredDroppingAKeptReady() {
		// ERNDL-1474, section 4: one path for an apply of the plugin and a document whose hello beat its commit.
		#expect(shown(4).after(.hello) == (loading(asked: nil), [.hello]))
		#expect(shown(4, navigating: true).after(.hello) == (loading(asked: nil, navigating: true), [.hello]))
		#expect(
			loading(asked: 4, navigating: true, readyMeanwhile: true).after(.hello) == (
				loading(asked: nil, navigating: true), [.hello]
			))
		#expect(
			loading(document: false, asked: nil, navigating: true).after(.hello) == (
				loading(document: false, asked: nil, navigating: true), [.hello]
			))
		#expect(
			loading(asked: nil, navigating: true).after(.said(hello: 5)) == (
				loading(asked: 5, navigating: true), [.giveAgain]
			))
		for state in signingIn + [.signedOut(origin: origin)] {
			#expect(state.after(.hello) == (state, []), "\(state)")
		}
	}

	@Test func aHelloInAnotherVersionAndAByeCoverDropWhatIsAwaitedAndGiveThePointerAgain() {
		for event in [WindowState.Event.foreignHello, .bye] {
			#expect(shown(4).after(event) == (loading(asked: nil), [.giveAgain]), "\(event)")
			#expect(
				shown(4, navigating: true).after(event) == (loading(asked: nil, navigating: true), [.giveAgain]),
				"\(event)")
			#expect(loading(asked: 4).after(event) == (loading(asked: nil), [.giveAgain]), "\(event)")
			#expect(
				loading(asked: 4, navigating: true, readyMeanwhile: true).after(event) == (
					loading(asked: nil, navigating: true), [.giveAgain]
				), "\(event)")
			for state in signingIn + [.signedOut(origin: origin), .measuring(origin: origin)] {
				#expect(state.after(event) == (state, []), "\(event), \(state)")
			}
		}
	}

	@Test func aNavigationEndingWithoutACommitShowsWhatWasReadyAlsoWhenAnotherReplacedIt() {
		#expect(loading(asked: 4).after(.navigationStarted) == (loading(asked: 4, navigating: true), []))
		#expect(shown(4).after(.navigationStarted) == (shown(4, navigating: true), []))
		let kept = loading(asked: 4, navigating: true, readyMeanwhile: true)
		#expect(kept.after(.navigationEnded(settled: true)) == (shown(4), []))
		#expect(kept.after(.navigationEnded(settled: false)) == (kept, []), "another navigation is under way")
		// One whose start the window missed (WebPage's events of the load that failed end with it): under way all the
		// same (Astra, review round 30).
		#expect(loading(asked: 4).after(.navigationEnded(settled: false)) == (loading(asked: 4, navigating: true), []))
		#expect(shown(4).after(.navigationEnded(settled: false)) == (shown(4, navigating: true), []))
		// A navigation replacing the one under way keeps it: the page says ready once per hello.
		#expect(kept.after(.navigationStarted) == (kept, []))
		#expect(loading(asked: 4, navigating: true).after(.navigationEnded(settled: true)) == (loading(asked: 4), []))
		#expect(
			loading(document: false, asked: nil, navigating: true).after(.navigationEnded(settled: true)) == (
				loading(document: false, asked: nil), []
			), "the root's load failed")
		#expect(shown(4, navigating: true).after(.navigationEnded(settled: true)) == (shown(4), []))
		for state in signingIn + [.signedOut(origin: origin), .measuring(origin: origin)] {
			#expect(state.after(.navigationStarted) == (state, []), "\(state)")
		}
		for state in [
			WindowState.connecting, .waitingForPi, .checking(origin: origin),
			.redeeming(origin: origin, refusedOnce: false), .measuring(origin: origin),
		] {
			#expect(state.after(.navigationEnded(settled: true)) == (state, []), "\(state)")
		}
	}

	@Test func theWindowLostThePiWhenTheDocumentCutOffIsCoveredWithNoNavigationUnderWay() {
		let cut = loading(cutOff: true, asked: 5)
		#expect(loading(asked: 5).after(.cutOff) == (cut, []))
		#expect(cut.lostThePi)
		#expect(!loading(asked: 5).lostThePi)
		#expect(!loading(cutOff: true, asked: 5, navigating: true).lostThePi, "a navigation is under way")
		#expect(
			loading(document: false, asked: nil).after(.cutOff) == (loading(document: false, asked: nil), []),
			"no document of the Pi")
		#expect(shown(5).after(.cutOff) == (shown(5), []), "it said ready meanwhile")
		for state in before { #expect(state.after(.cutOff) == (state, []) && !state.lostThePi, "\(state)") }
		// The document's, not its handshakes' (Astra, review round 29): its bridge's bye or hello keeps it.
		#expect(cut.after(.bye).0.lostThePi)
		#expect(cut.after(.hello).0.after(.said(hello: 6)).0.lostThePi)
		// A commit, a show and a sign-in drop it (Opus, review round 30).
		#expect(!cut.after(.committed(document: true, settled: true)).0.lostThePi)
		#expect(!cut.after(.ready(sequence: 5)).0.after(.bye).0.lostThePi)
		#expect(!cut.after(.signInStarted(route: nil)).0.lostThePi)
	}

	@Test func eachStateTakesTheAnswersOfItsLatestHelloAndShowsItsLineAndIndicator() {
		for row in table {
			#expect(row.state.takesAnswers(5) == row.answers, "\(row.state)")
			#expect(row.state.description == row.line)
			#expect(row.state.isLoading == row.spinner, "\(row.state)")
		}
	}

	@Test func theCoverSaysWhatHappenedAndOffersShowAnywayOverADocument() {
		#expect(fallback(.crashed).trouble == .crashed && !fallback(.crashed).offersShowAnyway)
		#expect(
			fallback(.unreachable, document: true).trouble == .unreachable
				&& fallback(.unreachable, document: true).offersShowAnyway)
		#expect(loading(asked: 4, slow: true).trouble == .notReady && loading(asked: 4, slow: true).offersShowAnyway)
		#expect(loading(document: false, asked: nil, slow: true).trouble == .notReady)
		#expect(!loading(document: false, asked: nil, slow: true).offersShowAnyway)
		for state in before + [loading(asked: 4), shown(4)] {
			#expect(state.trouble == nil && !state.offersShowAnyway, "\(state)")
		}
	}

	@Test func eachStateTrustsTheOriginItNamesOnceSignedInAndAllowsItsNavigations() {
		for state in [WindowState.connecting, .waitingForPi] {
			#expect(state.trustedOrigin == nil && state.navigations == .none, "\(state)")
		}
		for state in [
			WindowState.opening(origin: origin, document: true), .checking(origin: origin),
			.redeeming(origin: origin, refusedOnce: false),
		] {
			#expect(state.trustedOrigin == nil, "the document before the sign-in, or the sign-in's: \(state)")
		}
		#expect(WindowState.opening(origin: origin, document: false).navigations == .signInDocument(origin: origin))
		#expect(WindowState.checking(origin: origin).navigations == .none)
		#expect(WindowState.redeeming(origin: origin, refusedOnce: true).navigations == .none)
		for state in pages + waitingForThePerson + [.measuring(origin: origin)] {
			#expect(state.trustedOrigin == origin && state.navigations == .pi(origin: origin), "\(state)")
		}
	}
}

extension WindowMachine {
	/// The window after `events`, one after the other.
	func then(_ events: WindowState.Event...) -> WindowMachine {
		then(events)
	}

	/// The window after `events`, one after the other.
	func then(_ events: [WindowState.Event]) -> WindowMachine {
		var machine = self
		for event in events { _ = machine.take(event) }
		return machine
	}
}

extension WindowState {
	/// The window in this state, not recovered and with no route, after `events`, one after the other.
	func then(_ events: WindowState.Event...) -> WindowMachine {
		WindowMachine(self, recovered: false).then(events)
	}

	/// The window in this state with its fields as given, and what it asks for, after `event`.
	func taking(_ event: Event, recovered: Bool = false, route: String? = nil) -> (WindowMachine, [Effect]) {
		var machine = WindowMachine(self, recovered: recovered, route: route)
		let effects = machine.take(event)
		return (machine, effects)
	}

	/// The state this one leads to after `event`, its window not recovered and with no route, and what it asks for.
	func after(_ event: Event) -> (WindowState, [Effect]) {
		let (machine, effects) = taking(event)
		return (machine.state, effects)
	}
}
