// Every window the table reaches from one just opened (WindowState.swift), found by a breadth-first search over every
// event, and the table's rules checked at every step from each: the window reached, an event, the window it leads to
// and the effects. Two origins, the numbers 4, 5 and 6, a route and one under `/_p4/` keep the windows finite.
//
// The search feeds the table as the window model does in one respect, its precondition: the app says a `hello`
// (`said`) and learns of a failed script (`scriptFailed`) only while it speaks the bridge, as `BridgeOutbox` says none
// while silent and drops the outcomes of what it sent before falling silent. Which states are silent the search reads
// from their fields itself; a rule checks that the table's `speaksBridge` agrees. Every other event comes in any state,
// in any order.
//
// Each rule is stated from its source in WindowState.swift (its header, a doc comment, a comment in the table) or in
// ERNDL-1474 and ERNDL-1185, not from the code it checks, and reads the state through the readers at the end of this
// file. A failure prints the shortest path of events from a window just opened.

import Foundation
import Testing

@testable import PiKit

extension WindowStateTests {
	@Suite struct Search {
		@Test func `the search reaches every window within its bound`() throws {
			let graph = try Graph.reached.get()
			// Each count moves only when what the table can reach does: a new field or value, a state merged, one no
			// longer reached, or an event fed where it was not.
			#expect(graph.windowsByKind == Self.windowsByKind)
			#expect(graph.unfed == Self.unfed)
			#expect(graph.steps == graph.windows.count * Graph.events.count - graph.unfed)
		}

		/// How many windows of each kind of state the search reaches: 4,360 in all.
		private static let windowsByKind: [StateKind: Int] = [
			.connecting: 4, .waitingForPi: 4, .opening: 16, .checking: 8, .redeeming: 16, .signedOut: 8,
			.measuring: 16, .loading: 3056, .shown: 224, .fallback: 1008,
		]

		/// How many `said` and `scriptFailed` the search does not feed, as the app is silent.
		private static let unfed = 1056

		@Test func `the search tries every event and every result`() {
			#expect(Set(Graph.events.map(EventKind.init)) == Set(EventKind.allCases))
			let checked = Graph.events.compactMap { event -> WindowState.Checked? in
				if case .checked(let result) = event { result } else { nil }
			}
			#expect(Set(checked.map(CheckedKind.init)) == Set(CheckedKind.allCases))
			let redeemed = Graph.events.compactMap { event -> WindowState.Redeemed? in
				if case .redeemed(let result) = event { result } else { nil }
			}
			#expect(Set(redeemed.map(RedeemedKind.init)) == Set(RedeemedKind.allCases))
		}

		@Test(arguments: Corner.allCases)
		func `the search reaches the state`(_ corner: Corner) throws {
			let graph = try Graph.reached.get()
			#expect(graph.windows.contains { corner.matches($0.state) })
		}

		@Test(arguments: Rule.allCases)
		func `the rule holds at every step from every window reached`(_ rule: Rule) throws {
			let graph = try Graph.reached.get()
			guard let step = graph.counterexamples[rule] else { return }
			Issue.record(Comment(rawValue: graph.path(to: step)))
		}
	}
}

// MARK: - The rules

extension WindowStateTests.Search {
	/// A rule of the table that holds for every window reached and every event, with its source.
	enum Rule: CaseIterable, Sendable {
		// MARK: Origins and trust

		/// The bridge, the navigation decider and the dialogs trust the origin a signed-in state names, and none while
		/// signing in (the header: "the bridge, the navigation decider and the dialogs trust what the state names";
		/// `trustedOrigin`).
		case theSignedInOriginIsTrusted
		/// A window names another origin only as the command channel gives it (`Event.connected`).
		case anOriginComesOnlyFromTheChannel
		/// Each effect that names an origin names the state's (`Effect`: open, check, redeem, load and reload of
		/// `origin`).
		case effectsNameTheStatesOrigin

		// MARK: Effects

		/// A sign-in step's effect (`ask`, `wait`, `open`, `check`, `redeem`) leaves the window in the step that
		/// waits for its result (`Effect`: "take time and bring their result back as an event").
		case signInEffectsLeaveTheirStep
		/// Entering a sign-in step asks for the result it waits for (`WindowState`'s cases: connecting asks, waiting
		/// waits, opening loads, checking checks, redeeming redeems).
		case enteringASignInStepAsksItsEffect
		/// The page's effects (`hello`, `load`, `reload`) only with a page of the signed-in Pi, never while signing in
		/// (`page`: "the page of the signed-in Pi, loading or shown"; the fallback follows it), or a `hello` into
		/// `signedOut` (`theSignedOutHelloExactly`).
		case pageEffectsOnlyWithAPage
		/// A navigation's settled end that applies a `signedOut` kept meanwhile with a retry owed asks exactly that
		/// `hello`, which the silent app answers `delivered`; no other move into `signedOut` asks one
		/// (`navigationEnded` asks the owed `hello` before it applies the `signedOut`, as the reference host does,
		/// until ERNDL-1474 decides otherwise).
		case theSignedOutHelloExactly
		/// A load and a reload carry the last known route, the root when there is none (`load(_:)`: "the root only
		/// when there is none").
		case loadsCarryTheRoute

		// MARK: Events

		/// An event outside the states it is for leaves the state, the recovery and the route and asks for nothing
		/// (the table's rows; the number is `theLatestHelloExactly`'s).
		case anEventMovesOnlyItsStates
		/// A run started again starts a sign-in step over, its recovery and route kept (`Event.runStarted`: "a sign-in
		/// step's effect went with the run before"; anywhere else the window picks up where it is).
		case aRunStartedAgainStartsASignInStepOver
		/// A sign-in starts from every state but a sign-in under way, giving the recovery back and learning the page's
		/// route unless it is under `/_p4/` (`signInStarted`: "one sign-in at a time"; `signIn(_:)`; `learn(_:)`).
		case aSignInStartsFromEveryOtherState

		// MARK: Shown and covered

		/// The page is shown exactly by a `ready` that counts (over a document of the Pi, with the latest `hello`'s
		/// number or a later one, no navigation under way), a navigation's settled end that kept one and no
		/// `signedOut`, or Show anyway over a document (the header, the cover's rules).
		case aPageIsShownExactlyByItsReadyOrShowAnyway
		/// A `ready` that does not count (nothing awaited, an older number, no document of the Pi, no page) changes
		/// nothing (the header: "which document a message belongs to is told by number").
		case aReadyThatDoesNotCountChangesNothing
		/// The page takes the answers about the pointer with the values numbered `n` exactly over a document of the Pi
		/// loading or shown whose awaited number is `n` or older (`takesAnswers(_:)`).
		case answersCountWithTheAwaitedNumber
		/// A page shown is left only for a commit, a page `hello` in any version, a `bye`, a crash, the Pi lost, a
		/// sign-in, or a `signedOut` that counts (the header: "the window covers the page at each commit, at each page
		/// `hello` in any version and at each `bye`"; ERNDL-1185's recovery).
		case aShownPageIsLeftOnlyByItsDocumentItsBridgeOrTheWindow
		/// From a page loading or shown, a commit and a page `hello` cover it awaiting nothing yet, speaking, and ask
		/// the app's `hello`; a `hello` in another version and a `bye` cover it and give the pointer again (the
		/// header's first rule; `covered(asking:)`).
		case theCoverAnswersAHelloAndGivesThePointerAgain
		/// Show anyway shows the page silent, with the navigation, the retry and the `signedOut` kept that were there
		/// (`showAnyway()`: "shown without the bridge …, a navigation under way and a retry still so").
		case showAnywayShowsThePageAsItWas
		/// A commit starts no navigation that was not under way (`commit`: "a navigation that may still commit stays
		/// under way").
		case aCommitStartsNoNavigation
		/// A page shown gives the recovery back (`recovered`: "cleared when a page is shown").
		case aPageShownIsNotRecovered

		// MARK: What a navigation keeps

		/// A `ready` is kept only from a `ready` that counts while a navigation is under way
		/// (`Navigation.readyMeanwhile`; the header: "a `ready` during such a navigation is kept").
		///
		/// Overlaps the exact rule below, and also covers a window that gains one with no navigation under way.
		case aReadyIsKeptOnlyWhenItCountsDuringANavigation
		/// During a navigation away, a `ready` that counts is kept, also one newer than the number awaited; one kept
		/// lasts through a navigation replacing the one under way and every other event of its document, and goes
		/// with a commit, a page `hello` in any version, a `bye` and a crash (the header: "a `ready` during such a
		/// navigation is kept, also when another navigation replaces it … A commit, a page `hello` and a `bye` drop
		/// it").
		case aReadyIsKeptExactlyWhileItsDocumentStays
		/// The app asks no `hello` while a `ready` is kept: its number stays the one the kept `ready` answered, so the
		/// model never says one there; the search, which feeds `said` in any state that speaks, may (the header: "the
		/// page says `ready` once per `hello`").
		case noHelloWhileAReadyIsKept
		/// A `signedOut` is kept only from one that counts over a document of the Pi while a navigation is under way
		/// (`Navigation.signedOutMeanwhile`; the header: "one heard during a navigation away waits for its end").
		///
		/// Overlaps the exact rule below, and also covers one gained in the fallback or with no navigation under way.
		case aSignedOutIsKeptOnlyWhenItCountsDuringANavigation
		/// During a navigation away, a `signedOut` that counts is kept, also one newer than the latest `hello`; one
		/// kept lasts through every event of its document (a page `hello` in any version, a `bye`, `said`,
		/// `delivered`, a failed script, the 8 s, a navigation replacing the one under way, Show anyway, the fallback
		/// over the document) and goes with a commit, settled or not, and a crash (the header: "one heard during a
		/// navigation away waits for its end …: a commit drops it …; a crash and a sign-in drop it with their
		/// document").
		case aSignedOutIsKeptExactlyWhileItsDocumentStays
		/// A `signedOut` kept meanwhile only with a navigation under way (`Navigation.signedOutMeanwhile`: "applied
		/// when the navigation ends without a commit, dropped by a commit").
		case aSignedOutKeptOnlyDuringANavigation
		/// A navigation replacing one under way, or ended unsettled, keeps what was kept; a settled end leaves none
		/// under way and nothing kept (`navigationStarted`: "a navigation replacing one under way keeps what the
		/// document said meanwhile"; `navigationEnded`).
		case aNavigationReplacedKeepsWhatWasKeptAndOneEndedSettlesIt

		// MARK: The retry

		/// A retry is owed only by a failed script under a navigation (`scriptFailed()`: "aborted by a navigation,
		/// owed to its end").
		case aRetryIsOwedOnlyByAFailedScriptUnderANavigation
		/// A retry is asked only by a failed script with none under way, or at a settled end that owed it
		/// (`scriptFailed()`; `owedHello()`).
		case aRetryIsAskedOnlyByAFailedScriptOrASettledEnd
		/// A retry ends only as its asked `hello` ran (an owed one waits for its navigation's end), a commit, its
		/// failure, or a crash (`Event.delivered`; `Retry.owed`; `commit`: "its `hello` carries what a failed script
		/// carried"; `scriptFailed()`: "its failure ends it").
		case aRetryEndsOnlyAsItRanACommitItsFailureOrACrash

		// MARK: Signed out

		/// The window signs out exactly on a `signedOut` that counts (the latest `hello`'s number or a newer one)
		/// over a document of the Pi with no navigation under way, or at a navigation's settled end that kept one
		/// (the header; ERNDL-1474, section 6).
		case signedOutExactlyWhenItCounts
		/// A `signedOut` that does not count (older than the latest `hello`, none sent, no document of the Pi, the
		/// fallback) changes nothing (ERNDL-1474, section 6; `signedOut`: "the fallback waits for the person").
		case aSignedOutThatDoesNotCountChangesNothing

		// MARK: Measuring

		/// While measuring, a `hello` is owed only after a page `hello` or a commit of a document of the Pi, and a
		/// `bye` or a `hello` in another version takes it back (`measuring(origin:helloOwed:)`).
		case aHelloIsOwedWhileMeasuringOnlyToTheDocumentThere

		// MARK: The fallback

		/// From a page into the fallback, the page's document (none after a crash), its navigation, its retry (ended by
		/// a failed script) and its `signedOut` kept over a document come along (`fallback(_:_:document:)`: "keeping
		/// a page's navigation under way and its retry for Show anyway").
		case theFallbackKeepsThePage
		/// The fallback waits for the person: it stays the fallback with its origin and reason, except for Show anyway
		/// over a document, a sign-in, or a settled end that applies a `signedOut` kept meanwhile; a `said`, a `bye`, a
		/// `hello` in another version and a `delivered` change only the number and the retry and ask for nothing
		/// (ERNDL-1185; `Fallback`).
		case theFallbackWaitsForThePerson
		/// The crashed and unreachable fallbacks come only from a window recovered once already (`recovered`: "a
		/// failure that finds it set goes to the fallback").
		case theFallbackOnlyAfterARecovery

		// MARK: The hello's number

		/// The latest `hello`'s number: none outside a page and the fallback, the one said, none once its document
		/// left (a `bye`, a `hello` in another version, a commit, a crash), else kept (`WindowMachine.latestHello`).
		case theLatestHelloExactly
		/// The number a state awaits is the latest `hello`'s (`Loading.asked`, `Shown.asked`).
		case theAwaitedNumberIsTheLatestHellos
		/// The number a state awaits changes only to the one the app said, or to none (`Event.said`).
		case theAwaitedNumberComesOnlyFromSaid

		// MARK: The bridge

		/// The table's `speaksBridge` agrees with the fields: silent only shown anyway, covered after it, and signed
		/// out (`speaksBridge`; `Loading.silent`).
		case theBridgeSpeaksAsTheFieldsSay
		/// Silent after Show anyway, the window awaits no `hello` (`Loading.silent`: "the app still says nothing").
		case silenceAndAskingNeverBoth
		/// The app falls silent only by Show anyway or signing out (ERNDL-1474, section 5; `speaksBridge`).
		case theBridgeFallsSilentOnlyByShowAnywayOrSigningOut
		/// The app speaks again only by the page's `hello`, a commit, or a page that ends (a crash, the Pi lost, a
		/// sign-in) (ERNDL-1474, section 5).
		case theBridgeSpeaksAgainOnlyByAHelloACommitOrANewStart

		// MARK: The route

		/// The last known route is never one under `/_p4/`, and changes only to the route a sign-in or the Pi lost
		/// tells; none told keeps it (`WindowMachine.route`; `learn(_:)`).
		case theRouteIsLearnedOnlyFromThePage

		// MARK: Recovery

		/// The recovery is spent only by a crash, the Pi lost, or a sign-in step that could not reach the Pi
		/// (ERNDL-1185; `Event.noPi`'s row: "waiting for the local Pi's socket is not a recovery").
		case recoveryIsSpentOnlyByAFailure
		/// The recovery comes back only with a page shown or a sign-in (ERNDL-1185: cleared when a page is shown or
		/// the person reloads or signs in).
		case recoveryComesBackOnlyWithAPageShownOrASignIn

		// MARK: The 8 seconds

		/// The 8 s, once passed, last while the window stays in `loading` (`take(_:)`: "the 8 s timer runs while the
		/// window stays in `loading`").
		case slowLastsWhileLoading
		/// Only the timer makes a window slow; it keeps what it found in `loading` (`Event.slow`).
		case slowOnlyByTheTimer
		/// The 8 s only offer Reload and Show anyway: they change nothing else (the header: "no timer decides an
		/// outcome").
		case theTimerDecidesNothing

		// MARK: The cover's facts

		/// The cover offers Show anyway exactly where Show anyway shows the page (`offersShowAnyway`).
		case showAnywayIsOfferedExactlyWhereItShows
		/// What the cover says happened: the fallback's reason, or `notReady` exactly while loading after the 8 s
		/// (`trouble`).
		case theTroubleIsTheFallbacksReasonOrSlow

		/// Whether `step` keeps the rule.
		func holds(_ step: Step) -> Bool {
			let (from, event, to, effects) = (step.from.state, step.event, step.to.state, step.effects)
			switch self {
			case .theSignedInOriginIsTrusted:
				return to.trustedOrigin == (to.isSignInStep ? nil : to.origin)
			case .anOriginComesOnlyFromTheChannel:
				guard let origin = to.origin, origin != from.origin else { return true }
				return event == .connected(origin: origin)
			case .effectsNameTheStatesOrigin:
				return effects.allSatisfy { $0.origin == nil || $0.origin == to.origin }
			case .signInEffectsLeaveTheirStep:
				return effects.allSatisfy { effect in
					switch (effect, to) {
					case (.ask, .connecting), (.wait, .waitingForPi), (.open, .opening), (.check, .checking),
						(.redeem, .redeeming):
						true
					case (.ask, _), (.wait, _), (.open, _), (.check, _), (.redeem, _): false
					case (.load, _), (.reload, _), (.hello, _), (.giveAgain, _): true
					}
				}
			case .enteringASignInStepAsksItsEffect:
				guard StateKind(to) != StateKind(from), let asked = to.signInEffect else { return true }
				return effects.contains(asked)
			case .pageEffectsOnlyWithAPage:
				return effects.allSatisfy { effect in
					switch (effect, to) {
					case (.load, .loading), (.reload, .loading), (.hello, .loading), (.hello, .shown),
						(.hello, .fallback), (.hello, .signedOut):
						true
					case (.load, _), (.reload, _), (.hello, _): false
					case (.ask, _), (.wait, _), (.open, _), (.check, _), (.redeem, _), (.giveAgain, _): true
					}
				}
			case .theSignedOutHelloExactly:
				guard case .signedOut = to, StateKind(from) != .signedOut else { return true }
				let owed = event == .navigationEnded(settled: true) && from.keptSignedOut && from.retry == .owed
				return effects.contains(.hello) == owed && (!owed || effects == [.hello])
			case .loadsCarryTheRoute:
				return effects.allSatisfy { effect in
					switch effect {
					case .load(_, let route), .reload(_, let route): route == step.to.route ?? "/"
					case .ask, .wait, .open, .check, .redeem, .hello, .giveAgain: true
					}
				}
			case .anEventMovesOnlyItsStates:
				guard !EventKind(event).isFor(from) else { return true }
				return to == from && step.to.recovered == step.from.recovered && step.to.route == step.from.route
					&& effects.isEmpty
			case .aRunStartedAgainStartsASignInStepOver:
				guard event == .runStarted, from.isSignInStep else { return true }
				return to == .connecting && step.to.recovered == step.from.recovered
					&& step.to.route == step.from.route && effects == [.giveAgain, .ask]
			case .aSignInStartsFromEveryOtherState:
				guard case .signInStarted(let route) = event, !from.isSignInStep else { return true }
				let learned = route.flatMap { $0.hasPrefix("/_p4/") ? nil : $0 } ?? step.from.route
				return to == .connecting && !step.to.recovered && step.to.route == learned
					&& effects == [.giveAgain, .ask]
			case .aPageIsShownExactlyByItsReadyOrShowAnyway:
				guard !from.isShown else { return true }
				let shows =
					switch event {
					case .ready(let sequence): from.readyCounts(sequence) && !from.isNavigating
					case .navigationEnded(settled: true):
						from.isCovered && from.keptReady && !from.keptSignedOut && from.awaitedNumber != nil
					case .showAnyway: from.hasADocumentToShow
					default: false
					}
				return to.isShown == shows
			case .aReadyThatDoesNotCountChangesNothing:
				guard case .ready(let sequence) = event, !from.readyCounts(sequence) else { return true }
				return step.to == step.from && effects.isEmpty
			case .answersCountWithTheAwaitedNumber:
				return Graph.numbers.allSatisfy { number in
					let counts =
						(to.isCovered && to.hasDocument || to.isShown) && to.awaitedNumber.map { $0 <= number } == true
					return to.takesAnswers(number) == counts
				}
			case .aShownPageIsLeftOnlyByItsDocumentItsBridgeOrTheWindow:
				guard from.isShown, !to.isShown else { return true }
				switch event {
				case .committed, .hello, .foreignHello, .bye, .crashed, .lost, .signInStarted, .signedOut: return true
				case .navigationEnded(settled: true): return from.keptSignedOut
				default: return false
				}
			case .theCoverAnswersAHelloAndGivesThePointerAgain:
				guard from.isCovered || from.isShown else { return true }
				switch event {
				case .committed, .hello:
					return to.isCovered && to.awaitedNumber == nil && !to.isSilent && effects == [.hello]
				case .foreignHello, .bye:
					return to.isCovered && to.awaitedNumber == nil && effects == [.giveAgain]
				default:
					return true
				}
			case .showAnywayShowsThePageAsItWas:
				guard event == .showAnyway, !from.isShown, to.isShown else { return true }
				return to.isSilent && to.isNavigating == from.isNavigating && to.retry == from.retry
					&& to.keptSignedOut == from.keptSignedOut
			case .aCommitStartsNoNavigation:
				guard case .committed = event, !from.isNavigating else { return true }
				return !to.isNavigating
			case .aPageShownIsNotRecovered:
				return !to.isShown || !step.to.recovered
			case .aReadyIsKeptOnlyWhenItCountsDuringANavigation:
				guard !from.keptReady, to.keptReady else { return true }
				guard case .ready(let sequence) = event else { return false }
				return from.readyCounts(sequence) && from.isNavigating
			case .aReadyIsKeptExactlyWhileItsDocumentStays:
				guard to.isCovered, to.isNavigating else { return true }
				switch event {
				case .committed, .hello, .foreignHello, .bye, .crashed: return !to.keptReady
				case .ready(let sequence):
					return to.keptReady == (from.keptReady || (from.readyCounts(sequence) && from.isNavigating))
				default: return to.keptReady == from.keptReady
				}
			case .noHelloWhileAReadyIsKept:
				return !effects.contains(.hello) || !to.keptReady
			case .aSignedOutIsKeptOnlyWhenItCountsDuringANavigation:
				guard !from.keptSignedOut, to.keptSignedOut else { return true }
				guard case .signedOut(let sequence) = event else { return false }
				return from.signedOutCounts(sequence, latestHello: step.from.latestHello) && from.isNavigating
			case .aSignedOutIsKeptExactlyWhileItsDocumentStays:
				guard to.isNavigating else { return true }
				switch event {
				case .committed, .crashed: return !to.keptSignedOut
				case .signedOut(let sequence):
					let counts = from.signedOutCounts(sequence, latestHello: step.from.latestHello) && from.isNavigating
					return to.keptSignedOut == (from.keptSignedOut || counts)
				default:
					if case .fallback = to, StateKind(from) != .fallback {
						return to.keptSignedOut == (from.keptSignedOut && to.hasDocument)
					}
					return to.keptSignedOut == from.keptSignedOut
				}
			case .aSignedOutKeptOnlyDuringANavigation:
				return !to.keptSignedOut || to.isNavigating
			case .aNavigationReplacedKeepsWhatWasKeptAndOneEndedSettlesIt:
				switch event {
				case .navigationStarted, .navigationEnded(settled: false):
					guard from.isNavigating, StateKind(to) == StateKind(from) else { return true }
					return to.isNavigating && to.keptReady == from.keptReady && to.keptSignedOut == from.keptSignedOut
				case .navigationEnded(settled: true):
					return !to.isNavigating && !to.keptReady && !to.keptSignedOut
				default:
					return true
				}
			case .aRetryIsOwedOnlyByAFailedScriptUnderANavigation:
				guard to.retry == .owed, from.retry != .owed else { return true }
				return event == .scriptFailed && from.isNavigating
			case .aRetryIsAskedOnlyByAFailedScriptOrASettledEnd:
				guard to.retry == .asking, from.retry != .asking else { return true }
				return event == .scriptFailed || (event == .navigationEnded(settled: true) && from.retry == .owed)
			case .aRetryEndsOnlyAsItRanACommitItsFailureOrACrash:
				guard let before = from.retry, before != .clear, to.retry == .clear else { return true }
				switch event {
				case .delivered: return before == .asking
				case .committed, .scriptFailed, .crashed: return true
				default: return false
				}
			case .signedOutExactlyWhenItCounts:
				guard StateKind(from) != .signedOut else { return true }
				let signsOut =
					switch event {
					case .signedOut(let sequence):
						from.signedOutCounts(sequence, latestHello: step.from.latestHello) && !from.isNavigating
					case .navigationEnded(settled: true): from.keptSignedOut
					default: false
					}
				return (StateKind(to) == .signedOut) == signsOut
			case .aSignedOutThatDoesNotCountChangesNothing:
				guard case .signedOut(let sequence) = event,
					!from.signedOutCounts(sequence, latestHello: step.from.latestHello)
				else {
					return true
				}
				return step.to == step.from && effects.isEmpty
			case .aHelloIsOwedWhileMeasuringOnlyToTheDocumentThere:
				guard case .measuring(_, let owedBefore) = from, case .measuring(_, let owedAfter) = to else {
					return true
				}
				switch event {
				case .hello, .committed(document: true, _): return owedAfter
				case .bye, .foreignHello: return !owedAfter
				default: return owedAfter == owedBefore
				}
			case .theFallbackKeepsThePage:
				guard from.isCovered || from.isShown, case .fallback = to else { return true }
				let retry = event == .scriptFailed ? WindowState.Retry.clear : from.retry
				return to.hasDocument == (event != .crashed && from.hasDocument)
					&& to.isNavigating == from.isNavigating && to.retry == retry
					&& to.keptSignedOut == (to.hasDocument && from.keptSignedOut)
			case .theFallbackWaitsForThePerson:
				guard case .fallback(let before) = from else { return true }
				switch (event, to) {
				case (.showAnyway, .shown): return before.document
				case (.signInStarted, .connecting): return true
				case (.navigationEnded(settled: true), .signedOut): return before.signedOutMeanwhile
				case (.said, .fallback(let after)), (.bye, .fallback(let after)), (.foreignHello, .fallback(let after)),
					(.delivered, .fallback(let after)):
					var unchanged = after
					unchanged.retry = before.retry
					return unchanged == before && effects.isEmpty
				case (_, .fallback(let after)): return after.origin == before.origin && after.reason == before.reason
				default: return false
				}
			case .theFallbackOnlyAfterARecovery:
				guard case .fallback(let after) = to, StateKind(from) != .fallback,
					after.reason == .crashed || after.reason == .unreachable
				else { return true }
				return step.from.recovered
			case .theLatestHelloExactly:
				let expected: Int? =
					switch (event, to) {
					case (_, .connecting), (_, .waitingForPi), (_, .opening), (_, .checking), (_, .redeeming),
						(_, .signedOut), (_, .measuring):
						nil
					case (.said(let hello), _): hello
					case (.bye, _), (.foreignHello, _), (.committed, _), (.crashed, _): nil
					default: step.from.latestHello
					}
				return step.to.latestHello == expected
			case .theAwaitedNumberIsTheLatestHellos:
				return to.awaitedNumber == nil || to.awaitedNumber == step.to.latestHello
			case .theAwaitedNumberComesOnlyFromSaid:
				let said: Int? = if case .said(let hello) = event { hello } else { nil }
				return [nil, said, from.awaitedNumber].contains(to.awaitedNumber)
			case .theBridgeSpeaksAsTheFieldsSay:
				return to.speaksBridge == !to.isSilent
			case .silenceAndAskingNeverBoth:
				return !(to.isCovered && to.isSilent) || to.awaitedNumber == nil
			case .theBridgeFallsSilentOnlyByShowAnywayOrSigningOut:
				guard !from.isSilent, to.isSilent else { return true }
				return event == .showAnyway || StateKind(to) == .signedOut
			case .theBridgeSpeaksAgainOnlyByAHelloACommitOrANewStart:
				guard from.isSilent, !to.isSilent else { return true }
				switch event {
				case .hello, .committed, .crashed, .lost, .signInStarted: return true
				default: return false
				}
			case .theRouteIsLearnedOnlyFromThePage:
				guard step.to.route?.hasPrefix("/_p4/") != true else { return false }
				guard step.to.route != step.from.route else { return true }
				switch event {
				case .signInStarted(let route), .lost(let route): return route != nil && step.to.route == route
				default: return false
				}
			case .recoveryIsSpentOnlyByAFailure:
				guard !step.from.recovered, step.to.recovered else { return true }
				switch event {
				case .crashed, .lost, .checked(.failed), .redeemed(.failed): return true
				case .navigationEnded(settled: true):
					if case .opening(_, document: false) = from { return true }
					return false
				default: return false
				}
			case .recoveryComesBackOnlyWithAPageShownOrASignIn:
				guard step.from.recovered, !step.to.recovered else { return true }
				if case .signInStarted = event { return true }
				return to.isShown
			case .slowLastsWhileLoading:
				guard from.isSlow, to.isCovered else { return true }
				return to.isSlow
			case .slowOnlyByTheTimer:
				guard to.isSlow, !from.isSlow else { return true }
				return event == .slow
			case .theTimerDecidesNothing:
				guard event == .slow, case .loading(var loading) = from else { return true }
				loading.slow = true
				return to == .loading(loading) && step.to.recovered == step.from.recovered
					&& step.to.route == step.from.route && step.to.latestHello == step.from.latestHello
					&& effects.isEmpty
			case .showAnywayIsOfferedExactlyWhereItShows:
				guard event == .showAnyway, !from.isShown else { return true }
				return from.offersShowAnyway == to.isShown
			case .theTroubleIsTheFallbacksReasonOrSlow:
				let expected: WindowState.Reason? =
					switch to {
					case .fallback(let fallback): fallback.reason
					default: to.isCovered && to.isSlow ? .notReady : nil
					}
				return to.trouble == expected
			}
		}
	}
}

// MARK: - The states the search must reach

extension WindowStateTests.Search {
	/// A state the search must reach: each case of the state, and the fields only a long path sets.
	enum Corner: CaseIterable, Sendable {
		/// Waiting for the local Pi's socket.
		case waitingForPi
		/// The sign-in's document committed.
		case openingWithItsDocument
		/// A link refused once, a fresh one redeemed.
		case redeemingRefusedOnce
		/// The page said it has no sign-in.
		case signedOut
		/// A page `hello` or a commit heard before the window was measured.
		case measuringWithAHelloOwed
		/// Covered after Show anyway: the app says nothing.
		case loadingSilent
		/// The document's load failed after its commit.
		case loadingCutOff
		/// A `ready` kept during a navigation away.
		case loadingReadyDuringANavigation
		/// A `signedOut` kept during a navigation away.
		case loadingSignedOutDuringANavigation
		/// The 8 s passed with a retry owed.
		case loadingSlowWithARetryOwed
		/// Shown without the bridge.
		case shownAnyway
		/// A `signedOut` kept during a navigation away from a page shown.
		case shownSignedOutDuringANavigation
		/// A page shown whose fresh `hello` is asked.
		case shownAskingARetry
		/// The page's process ended twice.
		case fallbackCrashed
		/// The Pi could not be reached twice.
		case fallbackUnreachable
		/// Two owner links refused.
		case fallbackSignInRefused
		/// A covered page's fresh `hello` failed too.
		case fallbackNotReady
		/// The page's navigation followed under the fallback.
		case fallbackNavigating
		/// The page's retry owed under the fallback.
		case fallbackWithARetryOwed
		/// The page's retry asked under the fallback.
		case fallbackAskingARetry
		/// A `signedOut` kept under the fallback.
		case fallbackSignedOutDuringANavigation

		/// Whether `state` is this corner.
		func matches(_ state: WindowState) -> Bool {
			switch (self, state) {
			case (.waitingForPi, .waitingForPi): true
			case (.openingWithItsDocument, .opening(_, let document)): document
			case (.redeemingRefusedOnce, .redeeming(_, let refusedOnce)): refusedOnce
			case (.signedOut, .signedOut): true
			case (.measuringWithAHelloOwed, .measuring(_, let helloOwed)): helloOwed
			case (.loadingSilent, .loading(let loading)): loading.silent
			case (.loadingCutOff, .loading(let loading)): loading.cutOff
			case (.loadingReadyDuringANavigation, .loading(let loading)): loading.navigation?.readyMeanwhile == true
			case (.loadingSignedOutDuringANavigation, .loading(let loading)):
				loading.navigation?.signedOutMeanwhile == true
			case (.loadingSlowWithARetryOwed, .loading(let loading)): loading.slow && loading.retry == .owed
			case (.shownAnyway, .shown(let shown)): shown.asked == nil
			case (.shownSignedOutDuringANavigation, .shown(let shown)): shown.signedOutMeanwhile
			case (.shownAskingARetry, .shown(let shown)): shown.retry == .asking
			case (.fallbackCrashed, .fallback(let fallback)): fallback.reason == .crashed
			case (.fallbackUnreachable, .fallback(let fallback)): fallback.reason == .unreachable
			case (.fallbackSignInRefused, .fallback(let fallback)): fallback.reason == .signInRefused
			case (.fallbackNotReady, .fallback(let fallback)): fallback.reason == .notReady
			case (.fallbackNavigating, .fallback(let fallback)): fallback.navigating
			case (.fallbackWithARetryOwed, .fallback(let fallback)): fallback.retry == .owed
			case (.fallbackAskingARetry, .fallback(let fallback)): fallback.retry == .asking
			case (.fallbackSignedOutDuringANavigation, .fallback(let fallback)): fallback.signedOutMeanwhile
			default: false
			}
		}
	}

	/// A state's case, without its values.
	enum StateKind: CaseIterable, Sendable {
		case connecting, waitingForPi, opening, checking, redeeming, signedOut, measuring, loading, shown, fallback

		/// The case of `state`.
		init(_ state: WindowState) {
			switch state {
			case .connecting: self = .connecting
			case .waitingForPi: self = .waitingForPi
			case .opening: self = .opening
			case .checking: self = .checking
			case .redeeming: self = .redeeming
			case .signedOut: self = .signedOut
			case .measuring: self = .measuring
			case .loading: self = .loading
			case .shown: self = .shown
			case .fallback: self = .fallback
			}
		}
	}
}

// MARK: - The events

extension WindowStateTests.Search {
	/// An event's case, without its values.
	enum EventKind: CaseIterable, Sendable {
		case signInStarted, connected, noPi, waited, checked, redeemed, signedOut, measured, navigationStarted
		case committed, navigationEnded, cutOff, crashed, lost, hello, foreignHello, bye, ready, said, delivered
		case scriptFailed, slow, showAnyway, runStarted

		/// The case of `event`.
		init(_ event: WindowState.Event) {
			switch event {
			case .signInStarted: self = .signInStarted
			case .connected: self = .connected
			case .noPi: self = .noPi
			case .waited: self = .waited
			case .checked: self = .checked
			case .redeemed: self = .redeemed
			case .signedOut: self = .signedOut
			case .measured: self = .measured
			case .navigationStarted: self = .navigationStarted
			case .committed: self = .committed
			case .navigationEnded: self = .navigationEnded
			case .cutOff: self = .cutOff
			case .crashed: self = .crashed
			case .lost: self = .lost
			case .hello: self = .hello
			case .foreignHello: self = .foreignHello
			case .bye: self = .bye
			case .ready: self = .ready
			case .said: self = .said
			case .delivered: self = .delivered
			case .scriptFailed: self = .scriptFailed
			case .slow: self = .slow
			case .showAnyway: self = .showAnyway
			case .runStarted: self = .runStarted
			}
		}

		/// Whether the event may change the state, the recovery or the route of a window in `state`: the states the
		/// table's rows for it start from.
		func isFor(_ state: WindowState) -> Bool {
			switch (self, state) {
			case (.connected, .connecting), (.noPi, .connecting), (.waited, .waitingForPi), (.checked, .checking),
				(.redeemed, .redeeming), (.measured, .measuring):
				true
			case (.runStarted, _): state.isSignInStep
			case (.signInStarted, _): !state.isSignInStep
			case (.cutOff, .loading), (.slow, .loading), (.ready, .loading): true
			case (.showAnyway, _): state.hasADocumentToShow
			case (.signedOut, .loading), (.signedOut, .shown): true
			case (.lost, .loading), (.lost, .shown): true
			case (.hello, .measuring), (.hello, .loading), (.hello, .shown): true
			case (.foreignHello, .measuring), (.foreignHello, .loading), (.foreignHello, .shown): true
			case (.bye, .measuring), (.bye, .loading), (.bye, .shown): true
			case (.committed, .opening), (.committed, .measuring): true
			case (.navigationEnded, .opening): true
			case (.said, .loading), (.said, .shown): true
			case (.delivered, .loading), (.delivered, .shown), (.delivered, .fallback): true
			case (.scriptFailed, .loading), (.scriptFailed, .shown), (.scriptFailed, .fallback): true
			case (.committed, .loading), (.committed, .shown), (.committed, .fallback): true
			case (.navigationStarted, .loading), (.navigationStarted, .shown), (.navigationStarted, .fallback): true
			case (.navigationEnded, .loading), (.navigationEnded, .shown), (.navigationEnded, .fallback): true
			case (.crashed, .loading), (.crashed, .shown), (.crashed, .fallback): true
			default: false
			}
		}
	}

	/// A `check` result's case, without its values.
	enum CheckedKind: CaseIterable, Sendable {
		case valid, none, refused, failed

		/// The case of `checked`.
		init(_ checked: WindowState.Checked) {
			switch checked {
			case .valid: self = .valid
			case .none: self = .none
			case .refused: self = .refused
			case .failed: self = .failed
			}
		}
	}

	/// A `redeem` result's case, without its values.
	enum RedeemedKind: CaseIterable, Sendable {
		case kept, refused, failed

		/// The case of `redeemed`.
		init(_ redeemed: WindowState.Redeemed) {
			switch redeemed {
			case .kept: self = .kept
			case .refused: self = .refused
			case .failed: self = .failed
			}
		}
	}
}

// MARK: - The search

extension WindowStateTests.Search {
	/// A step of the table: a window reached, an event, the window it leads to and what the window model does for it.
	struct Step: Sendable {
		/// The window the step starts from, and its index among the windows reached.
		let from: WindowMachine
		let fromIndex: Int
		let event: WindowState.Event
		let to: WindowMachine
		let effects: [WindowState.Effect]
	}

	/// The windows the table reaches from one just opened, how each was first reached, and the first step that
	/// breaks each rule.
	struct Graph: Sendable {
		/// How a window was first reached: the window before it and the event.
		struct Edge: Sendable {
			let fromIndex: Int
			let event: WindowState.Event
		}

		/// What stopped the search.
		enum SearchError: Error {
			/// It reached more windows than `limit`: some value leaks into the state without bound.
			case unbounded(limit: Int)
		}

		/// The two origins a channel gives: a window signs in to one, then maybe to the other.
		static let origins = [URL(string: "http://127.0.0.1:8789")!, URL(string: "http://127.0.0.1:8790")!]

		/// Every event, each with the values that tell its rows apart.
		static let events: [WindowState.Event] =
			routes.map { .signInStarted(route: $0) } + routes.map { .lost(route: $0) }
			+ origins.map { .connected(origin: $0) } + [.noPi, .waited]
			+ [WindowState.Checked.valid(measured: false), .valid(measured: true), .none, .refused, .failed].map {
				.checked($0)
			}
			+ [WindowState.Redeemed.kept(measured: false), .kept(measured: true), .refused, .failed].map {
				.redeemed($0)
			}
			+ numbers.map { .signedOut(sequence: $0) } + numbers.map { .ready(sequence: $0) }
			+ numbers.map { .said(hello: $0) }
			+ [false, true].flatMap { document in
				[false, true].map { WindowState.Event.committed(document: document, settled: $0) }
			}
			+ [.measured, .navigationStarted, .navigationEnded(settled: false), .navigationEnded(settled: true)]
			+ [.cutOff, .crashed, .hello, .foreignHello, .bye, .delivered, .scriptFailed, .slow, .showAnyway]
			+ [.runStarted]

		/// The routes a page tells: none, one of the Pi's, and one under `/_p4/`, which the window never keeps.
		private static let routes = [nil, "/w/pi", "/_p4/signed-in"]

		/// The `hello` numbers: one before, one equal and one after the one a state awaits.
		static let numbers = [4, 5, 6]

		/// The search, run once for every test that reads it.
		static let reached = Result { try Graph.search() }

		/// Every window reached, in the order the search found them.
		let windows: [WindowMachine]
		/// How each window but the first was first reached: a shortest path from a window just opened.
		let edges: [Edge?]
		/// How many steps the search took: one per window reached and event fed.
		let steps: Int
		/// How many events the search did not feed, as the window model never does: `said` and `scriptFailed` while
		/// the app is silent.
		let unfed: Int
		/// The first step that breaks each rule broken.
		///
		/// Checked as the search takes each step, on one thread, and only the first witness kept: the rules' test
		/// cases reading stored steps at once would contend for the reference count of the states' shared origin.
		let counterexamples: [Rule: Step]

		/// How many windows of each kind of state the search reached.
		var windowsByKind: [StateKind: Int] {
			windows.reduce(into: [:]) { counts, window in counts[StateKind(window.state), default: 0] += 1 }
		}

		/// A breadth-first search from a window just opened.
		///
		/// - Throws: `SearchError.unbounded` past 40,000 windows: some value leaks into the state, as a number that
		///   grows with each event would.
		static func search() throws -> Graph {
			let limit = 40_000
			var seen: Set<Reached> = [Reached(WindowMachine())]
			var windows = [WindowMachine()]
			var edges: [Edge?] = [nil]
			var steps = 0
			var unfed = 0
			var counterexamples: [Rule: Step] = [:]
			var next = 0
			while next < windows.count {
				let from = windows[next]
				let fromIndex = next
				next += 1
				for event in events {
					guard !from.state.isSilent || !event.needsTheBridge else {
						unfed += 1
						continue
					}
					var to = from
					let effects = to.take(event)
					steps += 1
					let step = Step(from: from, fromIndex: fromIndex, event: event, to: to, effects: effects)
					for rule in Rule.allCases where counterexamples[rule] == nil && !rule.holds(step) {
						counterexamples[rule] = step
					}
					guard seen.insert(Reached(to)).inserted else { continue }
					windows.append(to)
					edges.append(Edge(fromIndex: fromIndex, event: event))
					guard windows.count <= limit else { throw SearchError.unbounded(limit: limit) }
				}
			}
			return Graph(windows: windows, edges: edges, steps: steps, unfed: unfed, counterexamples: counterexamples)
		}

		/// The events from a window just opened to the step's window, then the step, each window with every field.
		func path(to step: Step) -> String {
			var events: [WindowState.Event] = []
			var index = step.fromIndex
			while let edge = edges[index] {
				events.append(edge.event)
				index = edge.fromIndex
			}
			let path = events.reversed().map { WindowStateTests.describe($0) }.joined(separator: ", ")
			return """
				from a window just opened, after [\(path)]:
				  window: \(WindowStateTests.describe(step.from))
				  event: \(WindowStateTests.describe(step.event))
				  leads to: \(WindowStateTests.describe(step.to))
				  effects: \(WindowStateTests.describe(step.effects))
				"""
		}

		/// A window as the search keeps it: equal as the table's, hashed by some of its fields.
		///
		/// The table's types are only `Equatable`, and Swift synthesizes `Hashable` only in their file. Equal windows
		/// have equal fields; windows the hashed ones do not tell apart only share a bucket.
		private struct Reached: Hashable {
			let window: WindowMachine

			init(_ window: WindowMachine) {
				self.window = window
			}

			static func == (left: Reached, right: Reached) -> Bool {
				left.window == right.window
			}

			func hash(into hasher: inout Hasher) {
				let state = window.state
				hasher.combine(StateKind(state))
				hasher.combine(state.origin)
				hasher.combine(state.awaitedNumber)
				hasher.combine(state.retry)
				hasher.combine(state.isNavigating)
				hasher.combine(state.isSlow)
				hasher.combine(state.hasDocument)
				hasher.combine(window.recovered)
				hasher.combine(window.route)
				hasher.combine(window.latestHello)
			}
		}
	}
}

// MARK: - Reading the state

extension WindowState {
	/// Whether the state is a step of the sign-in.
	fileprivate var isSignInStep: Bool {
		switch self {
		case .connecting, .waitingForPi, .opening, .checking, .redeeming: true
		case .signedOut, .measuring, .loading, .shown, .fallback: false
		}
	}

	/// The effect a sign-in step waits for the result of.
	fileprivate var signInEffect: Effect? {
		switch self {
		case .connecting: .ask
		case .waitingForPi: .wait
		case .opening(let origin, _): .open(origin: origin)
		case .checking(let origin): .check(origin: origin)
		case .redeeming(let origin, _): .redeem(origin: origin)
		case .signedOut, .measuring, .loading, .shown, .fallback: nil
		}
	}

	/// Whether the page is covered while it loads (`loading`).
	fileprivate var isCovered: Bool {
		if case .loading = self { true } else { false }
	}

	/// Whether the app says nothing to the page: shown anyway, covered after it, or signed out.
	fileprivate var isSilent: Bool {
		switch self {
		case .loading(let loading): loading.silent
		case .shown(let shown): shown.asked == nil
		case .signedOut: true
		case .connecting, .waitingForPi, .opening, .checking, .redeeming, .measuring, .fallback: false
		}
	}

	/// Whether a document of the Pi is there: one loading, one shown, the fallback's.
	fileprivate var hasDocument: Bool {
		switch self {
		case .loading(let loading): loading.document
		case .shown: true
		case .fallback(let fallback): fallback.document
		case .connecting, .waitingForPi, .opening, .checking, .redeeming, .signedOut, .measuring: false
		}
	}

	/// Whether a document of the Pi is there to show anyway.
	fileprivate var hasADocumentToShow: Bool {
		switch self {
		case .loading(let loading): loading.slow && loading.document
		case .fallback(let fallback): fallback.document
		case .connecting, .waitingForPi, .opening, .checking, .redeeming, .signedOut, .measuring, .shown: false
		}
	}

	/// The number of the `hello` a page loading or shown awaits: the tests' own reading, which the rows' expected
	/// numbers use too.
	var awaitedNumber: Int? {
		switch self {
		case .loading(let loading): loading.asked
		case .shown(let shown): shown.asked
		default: nil
		}
	}

	/// Whether a `signedOut` numbered `sequence` counts: the number of the latest `hello` or a newer one, over a
	/// document of the Pi loading or shown.
	fileprivate func signedOutCounts(_ sequence: Int, latestHello: Int?) -> Bool {
		guard let latestHello, sequence >= latestHello else { return false }
		return hasDocument && (isCovered || isShown)
	}

	/// Whether a `ready` numbered `sequence` counts: over a document of the Pi loading, with the number it awaits
	/// or a later one.
	fileprivate func readyCounts(_ sequence: Int) -> Bool {
		guard case .loading(let loading) = self, loading.document, let asked = loading.asked else { return false }
		return sequence >= asked
	}

	/// The retry of a page loading or shown, or the one the fallback keeps.
	fileprivate var retry: Retry? {
		switch self {
		case .loading(let loading): loading.retry
		case .shown(let shown): shown.retry
		case .fallback(let fallback): fallback.retry
		default: nil
		}
	}

	/// Whether a navigation away from the page is under way, also one the fallback follows.
	fileprivate var isNavigating: Bool {
		switch self {
		case .loading(let loading): loading.navigation != nil
		case .shown(let shown): shown.navigating
		case .fallback(let fallback): fallback.navigating
		default: false
		}
	}

	/// Whether a `ready` was kept during a navigation away.
	fileprivate var keptReady: Bool {
		guard case .loading(let loading) = self else { return false }
		return loading.navigation?.readyMeanwhile == true
	}

	/// Whether a `signedOut` was kept during a navigation away.
	fileprivate var keptSignedOut: Bool {
		switch self {
		case .loading(let loading): loading.navigation?.signedOutMeanwhile == true
		case .shown(let shown): shown.signedOutMeanwhile
		case .fallback(let fallback): fallback.signedOutMeanwhile
		default: false
		}
	}

	/// Whether the 8 s passed in `loading`.
	fileprivate var isSlow: Bool {
		guard case .loading(let loading) = self else { return false }
		return loading.slow
	}
}

extension WindowState.Event {
	/// Whether the window model takes the event only while the app speaks the bridge: the outbox's own.
	fileprivate var needsTheBridge: Bool {
		switch self {
		case .said, .scriptFailed: true
		default: false
		}
	}
}

extension WindowState.Effect {
	/// The origin the effect names, if any.
	fileprivate var origin: URL? {
		switch self {
		case .open(let origin), .check(let origin), .redeem(let origin), .load(let origin, _), .reload(let origin, _):
			origin
		case .ask, .wait, .hello, .giveAgain: nil
		}
	}
}
