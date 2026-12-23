// The window's table (WindowState.swift) as rows: a state and an event to the next state and its effects; and each
// state's facts. The rules that hold for every window the table reaches: WindowStateTests+Search.swift.

import Foundation
import Testing

@testable import PiCore

@Suite struct WindowStateTests {
	@Test(arguments: transitions)
	func `the window moves as the row says`(_ row: Transition) {
		row.check()
	}

	// MARK: - Beyond the rows

	@Test(arguments: [
		("/w/pi/s/1?tab=2#end", "/w/pi/s/1?tab=2#end"), (nil, "/"), ("/_pi-roam/sign-in/owner/x", "/"),
		("/_p4/sign-in/radius/x", "/"),
	])
	func `signed in, the last known route loads, the root when there is none, never one under Pi Roam's own prefixes`(
		route: String?, address: String
	) {
		var machine = WindowMachine(.checking(origin: origin), recovered: false, route: route)
		#expect(machine.take(.checked(.valid(measured: true))) == [.load(origin: origin, route: address)])
		#expect(machine.state == loading(document: false, navigating: true))
	}

	@Test(arguments: [("/_pi-roam/signed-in", "/w/pi"), ("/w/other", "/w/other"), (nil, "/w/pi")])
	func `a route the window learns replaces it, one under Pi Roam's own prefixes leaves it`(
		learned: String?, route: String
	) {
		var machine = WindowMachine(shown(.asked(4)), recovered: false, route: "/w/pi")
		_ = machine.take(.signInStarted(route: learned))
		#expect(machine.route == route)
		machine = WindowMachine(shown(.asked(4)), recovered: false, route: "/w/pi")
		_ = machine.take(.lost(route: learned))
		#expect(machine.route == route)
	}

	@Test func `the window lost the Pi when a document cut off mid-load is covered with no navigation under way`() {
		let cut = loading(.asking(5), cutOff: true)
		// The document's, not its handshakes': its bridge's bye or hello keeps it.
		#expect(cut.then(.bye).state.lostThePi)
		#expect(cut.then(.hello, .said(hello: 6)).state.lostThePi)
		// A commit, a show and a sign-in drop it.
		#expect(!cut.then(.committed(document: true, settled: true)).state.lostThePi)
		#expect(!cut.then(.ready(sequence: 5), .bye).state.lostThePi)
		#expect(!cut.then(.signInStarted(route: nil)).state.lostThePi)
	}

	// MARK: - Each state's facts

	@Test(arguments: facts)
	func `each state shows its line and indicator and takes the answers of its latest hello`(_ row: Facts) {
		#expect(row.state.description == row.line)
		#expect(row.state.isLoading == row.spinner)
		#expect(row.state.takesAnswers(5) == row.answers)
		#expect(row.state.speaksBridge == row.speaks)
	}

	@Test(arguments: facts)
	func `each state's cover says what happened and offers Show anyway over a document`(_ row: Facts) {
		#expect(row.state.trouble == row.trouble)
		#expect(row.state.offersShowAnyway == row.offersShowAnyway)
		#expect(row.state.lostThePi == row.lostThePi)
	}

	@Test(arguments: facts)
	func `each state's Reload: in place on a page shown, a sign-in under the cover, at once while waiting for the Pi`(
		_ row: Facts
	) {
		// Nothing while signed out or signing in: a browser's Reload never signs in.
		#expect(row.state.reload == row.reload)
	}

	@Test(arguments: facts)
	func `each state trusts the origin it names once signed in and allows its navigations`(_ row: Facts) {
		#expect(row.state.trustedOrigin == (row.trusted ? origin : nil))
		#expect(row.state.navigations == row.navigations)
	}
}

extension WindowStateTests {
	/// Every field of a window, for failures: the state's debug line leaves some out.
	///
	/// Four levels deep: the window, its state, the state's values, and theirs; a URL's insides below that are noise.
	static func describe(_ window: WindowMachine) -> String {
		var text = ""
		dump(window, to: &text, maxDepth: 4)
		return text
	}

	// MARK: - The rows

	/// A row of the table: a window in `from` takes `event`, and moves to `to` asking for `effects`.
	struct Transition: Sendable, CustomTestStringConvertible {
		/// What the row shows.
		let note: String
		let from: WindowState
		/// Whether the window is recovered before the event.
		let recovered: Bool
		/// The window's last known route before the event.
		let route: String?
		let event: WindowState.Event
		let to: WindowState
		let effects: [WindowState.Effect]
		/// Whether the window is recovered after the event.
		let recoveredAfter: Bool
		/// The window's last known route after the event.
		let routeAfter: String?
		/// Where the row is written, where its failures point.
		let sourceLocation: SourceLocation

		/// A row, named by what it shows; recovered as before and with the route before unless it says otherwise.
		init(
			_ note: String, _ from: WindowState, recovered: Bool = false, route: String? = nil,
			_ event: WindowState.Event, _ to: WindowState, _ effects: [WindowState.Effect] = [],
			recoveredAfter: Bool? = nil, learns: String? = nil, sourceLocation: SourceLocation = #_sourceLocation
		) {
			self.note = note
			self.from = from
			self.recovered = recovered
			self.route = route
			self.event = event
			self.to = to
			self.effects = effects
			self.recoveredAfter = recoveredAfter ?? recovered
			routeAfter = learns ?? route
			self.sourceLocation = sourceLocation
		}

		var testDescription: String { note }

		/// Takes the row's event and checks every field of the window it leads to.
		func check() {
			let (machine, effects) = from.taking(event, recovered: recovered, route: route)
			let window = Comment(rawValue: WindowStateTests.describe(machine))
			#expect(machine.state == to, window, sourceLocation: sourceLocation)
			#expect(effects == self.effects, sourceLocation: sourceLocation)
			#expect(machine.recovered == recoveredAfter, window, sourceLocation: sourceLocation)
			#expect(machine.route == routeAfter, window, sourceLocation: sourceLocation)
		}
	}

	/// A state and what it shows, offers and trusts.
	struct Facts: Sendable, CustomTestStringConvertible {
		var state: WindowState
		/// The debug line the cover shows.
		var line: String
		/// What the person's Reload does: given in every row, none included (a `let` has no default).
		let reload: WindowState.Reload?
		/// Whether the cover shows a loading indicator.
		var spinner = false
		/// Whether it takes the page's answers about the pointer with the values numbered 5.
		var answers = false
		/// Whether the app speaks the bridge to the page.
		var speaks = true
		/// Whether it trusts the origin it names: signed in.
		var trusted = true
		/// The main-frame navigations it allows.
		var navigations = WindowState.Navigations.pi(origin: origin)
		/// What the cover says happened.
		var trouble: WindowState.Reason?
		/// Whether the cover offers Show anyway.
		var offersShowAnyway = false
		/// Whether the window lost the Pi: a document cut off, covered, with no navigation under way.
		var lostThePi = false

		/// The state's case and the fields it sets but the origin, one level deep: rows with the same debug line differ
		/// in them.
		var testDescription: String {
			guard let payload = Mirror(reflecting: state).children.first else { return "\(state)" }
			let fields = Mirror(reflecting: payload.value).children.map { ($0.label ?? "", "\($0.value)") }
				.filter { $0.0 != "origin" && !["false", "nil", "clear"].contains($0.1) }
			let described = fields.map { "\($0): \($1)" }.joined(separator: ", ")
			return "\(payload.label ?? "")(\(described))".replacingOccurrences(of: "PiCore.WindowState.", with: "")
		}
	}

	/// Every row of the tables below.
	static let transitions = [
		signingIn, signingOut, waitingForThePerson, underTheFallback, recovering, failedScripts, slow, commits, readies,
		pageHellos, navigations, cutOffs,
	].flatMap { $0 }

	/// A sign-in step moves as the table says.
	static let signingIn: [Transition] =
		[
			Transition(
				"the channel's origin opens the sign-in", .connecting, .connected(origin: origin),
				.opening(origin: origin, document: false), [.open(origin: origin)]),
			Transition("no Pi waits", .connecting, .noPi, .waitingForPi, [.wait], recoveredAfter: false),
			Transition(
				"no Pi is no recovery: it spends nothing", .connecting, recovered: true, .noPi, .waitingForPi, [.wait],
				recoveredAfter: true),
			Transition("the wait is over", .waitingForPi, .waited, .connecting, [.ask], recoveredAfter: false),
			Transition(
				"the wait over keeps the recovery", .waitingForPi, recovered: true, .waited, .connecting, [.ask],
				recoveredAfter: true),
			Transition(
				"the sign-in's document committed", .opening(origin: origin, document: false),
				.committed(document: true, settled: true), .opening(origin: origin, document: true)),
			Transition(
				"an about: page after it", .opening(origin: origin, document: true),
				.committed(document: false, settled: true), .opening(origin: origin, document: false)),
			Transition(
				"another navigation of the sign-in may still commit", .opening(origin: origin, document: false),
				.committed(document: true, settled: false), .opening(origin: origin, document: true)),
			Transition(
				"committed and settled, the kept sign-in is checked", .opening(origin: origin, document: true),
				.navigationEnded(settled: true), .checking(origin: origin), [.check(origin: origin)]),
			Transition(
				"the sign-in's document never came: a recovery", .opening(origin: origin, document: false),
				.navigationEnded(settled: true), .waitingForPi, [.wait], recoveredAfter: true),
			Transition(
				"unsettled, another navigation may still commit", .opening(origin: origin, document: false),
				.navigationEnded(settled: false), .opening(origin: origin, document: false)),
			Transition(
				"unsettled after its commit", .opening(origin: origin, document: true),
				.navigationEnded(settled: false), .opening(origin: origin, document: true)),
			Transition(
				"a valid sign-in, measured, loads the root", .checking(origin: origin),
				.checked(.valid(measured: true)), rootLoads.state, rootLoads.effects),
			Transition(
				"a valid sign-in, not measured yet, waits for it", .checking(origin: origin),
				.checked(.valid(measured: false)), .measuring(origin: origin)),
			Transition(
				"no sign-in kept redeems an owner link", .checking(origin: origin), .checked(.none),
				.redeeming(origin: origin, refusedOnce: false), [.redeem(origin: origin)]),
			Transition(
				"a refused sign-in redeems an owner link", .checking(origin: origin), .checked(.refused),
				.redeeming(origin: origin, refusedOnce: false), [.redeem(origin: origin)]),
			Transition(
				"a check that failed waits once: a recovery", .checking(origin: origin), .checked(.failed),
				.waitingForPi, [.wait], recoveredAfter: true),
			Transition(
				"a link refused is tried once more", .redeeming(origin: origin, refusedOnce: false),
				.redeemed(.refused), .redeeming(origin: origin, refusedOnce: true), [.redeem(origin: origin)]),
			Transition(
				"a link refused twice is the fallback, no recovery spent",
				.redeeming(origin: origin, refusedOnce: true), .redeemed(.refused), fallback(.signInRefused),
				recoveredAfter: false),
			Transition(
				"signed in, the route loads once measured", .measuring(origin: origin), .measured, rootLoads.state,
				rootLoads.effects),
			Transition(
				"a page hello while measuring is owed its answer", .measuring(origin: origin), .hello,
				.measuring(origin: origin, helloOwed: true)),
			Transition(
				"a commit of the Pi's document while measuring is owed its hello", .measuring(origin: origin),
				.committed(document: true, settled: true), .measuring(origin: origin, helloOwed: true)),
			Transition(
				"another commit while measuring is no Pi's", .measuring(origin: origin),
				.committed(document: false, settled: true), .measuring(origin: origin)),
			Transition(
				"the hello owed goes once measured", .measuring(origin: origin, helloOwed: true), .measured,
				rootLoads.state, rootLoads.effects + [.hello]),
			Transition(
				"a bye takes the hello owed back", .measuring(origin: origin, helloOwed: true), .bye,
				.measuring(origin: origin)),
			Transition(
				"a hello in another version takes the hello owed back", .measuring(origin: origin, helloOwed: true),
				.foreignHello, .measuring(origin: origin)),
			Transition(
				"a bye while measuring with none owed", .measuring(origin: origin), .bye, .measuring(origin: origin)),
			Transition(
				"a hello in another version while measuring with none owed", .measuring(origin: origin), .foreignHello,
				.measuring(origin: origin)),
		]
		+ [(false, "the first link"), (true, "the second link")].flatMap { refusedOnce, link in
			let redeeming = WindowState.redeeming(origin: origin, refusedOnce: refusedOnce)
			return [
				Transition(
					"\(link) redeemed, measured, loads the root", redeeming,
					.redeemed(.kept(measured: true)), rootLoads.state, rootLoads.effects),
				Transition(
					"\(link) redeemed, not measured yet, waits for it", redeeming,
					.redeemed(.kept(measured: false)), .measuring(origin: origin)),
				Transition(
					"\(link)'s redeem failed: it waits once", redeeming, .redeemed(.failed), .waitingForPi,
					[.wait], recoveredAfter: true),
			]
		}

	/// A page that says it has no sign-in signs the window out.
	static let signingOut: [Transition] = [
		Transition("a covered page", loading(.asking(5)), .signedOut(sequence: 5), .signedOut(origin: origin)),
		Transition(
			"a page cut off", loading(.asking(5), cutOff: true), .signedOut(sequence: 5), .signedOut(origin: origin)),
		Transition(
			"a page shown, after its ready", shown(.asked(5)), .signedOut(sequence: 5), .signedOut(origin: origin)),
		Transition("a newer number", loading(.asking(5)), .signedOut(sequence: 6), .signedOut(origin: origin)),
		Transition(
			"during a navigation away it waits for its end", loading(.answered(4), navigating: true),
			.signedOut(sequence: 4), loadingHeard),
		Transition(
			"a newer one during a navigation away waits too", loading(.answered(4), navigating: true),
			.signedOut(sequence: 5), loadingHeard),
		Transition(
			"a newer one on a page shown during a navigation away waits too", shown(.asked(4), navigating: true),
			.signedOut(sequence: 5), shownHeard),
		Transition(
			"a page hello keeps it: the same document", loadingHeard, .hello,
			.loading(
				.init(
					origin: origin, document: true, bridge: .speaking(latestHello: 4),
					navigation: WindowState.Navigation(signedOutMeanwhile: true))),
			[.hello]),
		Transition(
			"a commit that may be followed by another drops it", loadingHeard,
			.committed(document: true, settled: false), loading(navigating: true), [.hello]),
		Transition(
			"a settled end applies it, also over a ready kept meanwhile", loadingHeard,
			.navigationEnded(settled: true), .signedOut(origin: origin)),
		Transition(
			"an unsettled end: another navigation is under way", loadingHeard, .navigationEnded(settled: false),
			loadingHeard),
		Transition(
			"a commit drops it: the next document speaks for itself", loadingHeard,
			.committed(document: true, settled: true), loading(), [.hello]),
		Transition(
			"a page shown during a navigation away waits for its end", shown(.asked(4), navigating: true),
			.signedOut(sequence: 4), shownHeard),
		Transition(
			"a settled end applies it on a page shown", shownHeard, .navigationEnded(settled: true),
			.signedOut(origin: origin)),
		Transition(
			"a commit drops it on a page shown", shownHeard, .committed(document: true, settled: true),
			loading(), [.hello]),
		Transition(
			"a bye covering it keeps it", shownHeard, .bye,
			.loading(
				.init(origin: origin, document: true, navigation: WindowState.Navigation(signedOutMeanwhile: true))),
			[.giveAgain]),
	]

	/// Signed out and the fallback wait for the person.
	static let waitingForThePerson: [Transition] =
		[
			Transition(
				"Show anyway over the document gives the recovery back", fallback(.unreachable, document: true),
				recovered: true, .showAnyway, shown(.silent(latestHello: nil)), recoveredAfter: false),
			Transition(
				"Show anyway over a page not ready", fallback(.notReady, document: true), recovered: true, .showAnyway,
				shown(.silent(latestHello: nil)), recoveredAfter: false),
			Transition(
				"a commit under the fallback takes its document away: an about: page",
				fallback(.unreachable, document: true), recovered: true, .committed(document: false, settled: true),
				fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a commit under the fallback sets its document", fallback(.unreachable), recovered: true,
				.committed(document: true, settled: true), fallback(.unreachable, document: true),
				recoveredAfter: true),
			Transition(
				"a commit under the fallback keeps its document", fallback(.unreachable, document: true),
				recovered: true, .committed(document: true, settled: true), fallback(.unreachable, document: true),
				recoveredAfter: true),
			Transition(
				"a crash takes the fallback's document away", fallback(.notReady, document: true), recovered: true,
				.crashed, fallback(.notReady), recoveredAfter: true),
			Transition(
				"a crash with no document under the fallback", fallback(.notReady), recovered: true, .crashed,
				fallback(.notReady), recoveredAfter: true),
		]
		+ [fallback(.crashed), fallback(.notReady, document: true)].map { state in
			Transition(
				"a settled end under the fallback changes nothing: \(state)", state, recovered: true,
				.navigationEnded(settled: true), state)
		}

	/// The fallback follows the page for Show anyway.
	static let underTheFallback: [Transition] = [
		Transition(
			"the fallback keeps a navigation under way and a retry owed",
			loading(.asking(4), navigating: true, retry: .owed), recovered: true, .lost(route: nil), lostWithARetryOwed,
			[.giveAgain]),
		Transition(
			"Show anyway brings them back", lostWithARetryOwed, recovered: true, .showAnyway,
			shown(.silent(latestHello: 4), navigating: true, retry: .owed), recoveredAfter: false),
		Transition(
			"shown anyway, a settled end asks the retry owed",
			shown(.silent(latestHello: 4), navigating: true, retry: .owed),
			.navigationEnded(settled: true), shown(.silent(latestHello: 4), retry: .asking), [.hello]),
		Transition(
			"a commit under the fallback settles them", lostWithARetryOwed, .committed(document: true, settled: true),
			fallback(.unreachable, document: true)),
		Transition(
			"a commit under the fallback with another navigation that may still commit", lostWithARetryOwed,
			.committed(document: true, settled: false), fallback(.unreachable, document: true, navigating: true)),
		Transition(
			"a settled end asks the retry owed under the fallback", lostWithARetryOwed, .navigationEnded(settled: true),
			fallback(.unreachable, document: true, latestHello: 4, retry: .asking), [.hello]),
		Transition(
			"an unsettled end under the fallback", lostWithARetryOwed, .navigationEnded(settled: false),
			lostWithARetryOwed),
		Transition(
			"an unsettled end under the fallback: one under way", fallback(.unreachable, document: true),
			.navigationEnded(settled: false), fallback(.unreachable, document: true, navigating: true)),
		Transition(
			"a navigation under the fallback is followed", fallback(.unreachable, document: true), .navigationStarted,
			fallback(.unreachable, document: true, navigating: true)),
		Transition(
			"the hello asked under the fallback ran: the retry ends",
			fallback(.unreachable, document: true, retry: .asking), .delivered, fallback(.unreachable, document: true)),
		Transition(
			"a failed script under a navigation is owed", fallback(.unreachable, document: true, navigating: true),
			.scriptFailed, fallback(.unreachable, document: true, navigating: true, retry: .owed)),
		Transition(
			"a failed script under a navigation, its retry asked, is owed",
			fallback(.unreachable, document: true, navigating: true, retry: .asking), .scriptFailed,
			fallback(.unreachable, document: true, navigating: true, retry: .owed)),
		Transition(
			"a failed script with none under way asks one fresh hello", fallback(.unreachable, document: true),
			.scriptFailed, fallback(.unreachable, document: true, retry: .asking), [.hello]),
		Transition(
			"its failure ends the retry", fallback(.unreachable, document: true, retry: .asking), .scriptFailed,
			fallback(.unreachable, document: true)),
	]

	/// A crash reloads once, the Pi lost waits once, then the fallback.
	static let recovering: [Transition] =
		pages.flatMap { page in
			[
				Transition(
					"a crash reloads in place once: \(page)", page, route: "/w/pi", .crashed,
					loading(document: false, navigating: true),
					[.giveAgain, .reload(origin: origin, route: "/w/pi")], recoveredAfter: true),
				Transition(
					"the Pi lost waits once and signs in again: \(page)", page, .lost(route: "/w/pi/s/1"),
					.waitingForPi, [.giveAgain, .wait], recoveredAfter: true, learns: "/w/pi/s/1"),
			]
		}
		// Recovered: a page covered, as a page shown never is.
		+ pages.filter { !$0.isShown }.flatMap { page in
			[
				Transition(
					"a second crash is the fallback: \(page)", page, recovered: true, .crashed,
					fallback(.crashed, navigating: page.isNavigating), [.giveAgain], recoveredAfter: true),
				Transition(
					"the Pi lost again is the fallback over the document there: \(page)", page, recovered: true,
					.lost(route: nil),
					fallback(
						.unreachable, document: page.page?.document ?? false, latestHello: page.awaitedNumber,
						navigating: page.isNavigating), [.giveAgain]),
			]
		}
		+ [
			Transition(
				"the sign-in's document never came again", .opening(origin: origin, document: false), recovered: true,
				.navigationEnded(settled: true), fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a check failed again: no retry from a sign-in step", .checking(origin: origin), recovered: true,
				.checked(.failed), fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a redeem failed again", .redeeming(origin: origin, refusedOnce: false), recovered: true,
				.redeemed(.failed), fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a second redeem failed again", .redeeming(origin: origin, refusedOnce: true), recovered: true,
				.redeemed(.failed), fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a ready shown gives the recovery back", loading(.asking(4)), recovered: true, .ready(sequence: 4),
				shown(.asked(4)), recoveredAfter: false),
			Transition(
				"a ready kept shown at a navigation's end gives it back", loading(.answered(4), navigating: true),
				recovered: true, .navigationEnded(settled: true), shown(.asked(4)), recoveredAfter: false),
			Transition(
				"Show anyway gives it back", loading(.asking(4), slow: true), recovered: true, .showAnyway,
				shown(.silent(latestHello: 4)), recoveredAfter: false),
		]

	/// A failed script is owed to a navigation's end, else one fresh hello, whose failure ends it.
	static let failedScripts: [Transition] = [
		Transition(
			"owed under a navigation", loading(.asking(4), navigating: true), .scriptFailed,
			loading(.asking(4), navigating: true, retry: .owed)),
		Transition(
			"owed under a navigation on a page shown", shown(.asked(4), navigating: true), .scriptFailed,
			shown(.asked(4), navigating: true, retry: .owed)),
		Transition(
			"owed under a navigation, its retry asked", loading(.asking(4), navigating: true, retry: .asking),
			.scriptFailed, loading(.asking(4), navigating: true, retry: .owed)),
		Transition(
			"owed under a navigation on a page shown, its retry asked",
			shown(.asked(4), navigating: true, retry: .asking),
			.scriptFailed, shown(.asked(4), navigating: true, retry: .owed)),
		Transition(
			"asked at the navigation's settled end", loading(.asking(4), navigating: true, retry: .owed),
			.navigationEnded(settled: true), loading(.asking(4), retry: .asking), [.hello]),
		Transition(
			"asked at the navigation's settled end on a page shown", shown(.asked(4), navigating: true, retry: .owed),
			.navigationEnded(settled: true), shown(.asked(4), retry: .asking), [.hello]),
		Transition(
			"asked at the end that shows a ready kept", loading(.answered(4), navigating: true, retry: .owed),
			.navigationEnded(settled: true), shown(.asked(4), retry: .asking), [.hello]),
		Transition(
			"still owed at an unsettled end", shown(.asked(4), navigating: true, retry: .owed),
			.navigationEnded(settled: false), shown(.asked(4), navigating: true, retry: .owed)),
		Transition(
			"a commit's hello carries it", shown(.asked(4), navigating: true, retry: .owed),
			.committed(document: true, settled: true), loading(), [.hello]),
		Transition(
			"none under way: one fresh hello", loading(.asking(4)), .scriptFailed, loading(.asking(4), retry: .asking),
			[.hello]),
		Transition(
			"none under way, one owed: one fresh hello", loading(.asking(4), retry: .owed), .scriptFailed,
			loading(.asking(4), retry: .asking), [.hello]),
		Transition(
			"none under way on a page shown: one fresh hello", shown(.asked(4)), .scriptFailed,
			shown(.asked(4), retry: .asking), [.hello]),
		Transition(
			"shown anyway: one fresh hello", shown(.silent(latestHello: nil)), .scriptFailed,
			shown(.silent(latestHello: nil), retry: .asking), [.hello]),
		Transition(
			"its number is the send, not its end", loading(.asking(4), retry: .asking), .said(hello: 5),
			loading(.asking(5), retry: .asking), [.giveAgain]),
		Transition("its run ends it", loading(.asking(4), retry: .asking), .delivered, loading(.asking(4))),
		Transition("its run ends it on a page shown", shown(.asked(4), retry: .asking), .delivered, shown(.asked(4))),
		Transition(
			"its failure leaves a page shown shown, asking no more", shown(.asked(4), retry: .asking), .scriptFailed,
			shown(.asked(4), retry: .asking)),
		Transition(
			"its failure gives a covered page the fallback", loading(.asking(4), retry: .asking), .scriptFailed,
			fallback(.notReady, document: true, latestHello: 4)),
		Transition(
			"its failure with no document of the Pi", loading(document: false, retry: .asking),
			.scriptFailed, fallback(.notReady)),
		Transition(
			"a bye covers, the retry kept", shown(.asked(4), retry: .asking), .bye, loading(retry: .asking),
			[.giveAgain]),
	]

	/// The 8 seconds offer Show anyway over a document and last while loading.
	static let slow: [Transition] =
		[
			Transition("the 8 seconds pass", loading(.asking(4)), .slow, loading(.asking(4), slow: true)),
			Transition(
				"a commit keeps them", loading(.asking(4), slow: true), .committed(document: true, settled: true),
				loading(slow: true), [.hello]),
			Transition(
				"a page hello keeps them", loading(.asking(4), slow: true), .hello,
				loading(.speaking(latestHello: 4), slow: true), [.hello]),
			Transition(
				"a crash's reload keeps them", loading(.asking(4), slow: true), .crashed,
				loading(document: false, navigating: true, slow: true),
				[.giveAgain, .reload(origin: origin, route: "/")], recoveredAfter: true),
			Transition(
				"Show anyway shows the document", loading(.asking(4), slow: true), .showAnyway,
				shown(.silent(latestHello: 4))),
			Transition(
				"Show anyway keeps a navigation under way and a retry",
				loading(.asking(4), navigating: true, retry: .owed, slow: true), .showAnyway,
				shown(.silent(latestHello: 4), navigating: true, retry: .owed)),
			Transition(
				"shown anyway, the page's hello covers it and is answered", shown(.silent(latestHello: nil)), .hello,
				loading(), [.hello]),
		]
		+ [WindowState.Event.bye, .foreignHello].flatMap { event in
			[
				Transition(
					"shown anyway, covered by \(event), stays silent", shown(.silent(latestHello: nil)), event,
					loading(.silent), [.giveAgain]),
				Transition(
					"silent, \(event) keeps it so", loading(.silent), event, loading(.silent), [.giveAgain]),
			]
		}
		+ [
			Transition(
				"silent, the page's hello ends it", loading(.silent), .hello, loading(), [.hello]),
			Transition(
				"silent, a commit ends it", loading(.silent),
				.committed(document: true, settled: true), loading(), [.hello]),
		]

	/// A commit covers and has the app say hello, whose number the state waits for.
	static let commits: [Transition] =
		[
			loading(document: false, navigating: true),
			loading(.answered(3), navigating: true), shown(.asked(3)),
			shown(.asked(3), navigating: true),
		].flatMap { state in
			[
				Transition(
					"a commit of the Pi's document: \(state)", state, .committed(document: true, settled: true),
					loading(), [.hello]),
				Transition(
					"a commit of an about: page counts for nothing: \(state)", state,
					.committed(document: false, settled: true), loading(document: false), [.hello]),
			]
		}
		+ [loading(document: false, navigating: true), shown(.asked(3), navigating: true)].map { state in
			Transition(
				"another navigation may still commit: it stays under way: \(state)", state,
				.committed(document: true, settled: false), loading(navigating: true), [.hello])
		}
		+ [loading(.asking(3)), shown(.asked(3))].map { state in
			Transition(
				"none was under way: \(state)", state, .committed(document: true, settled: false), loading(), [.hello])
		}
		+ [
			Transition(
				"the pointer is given again after the app's hello", loading(), .said(hello: 4),
				loading(.asking(4)), [.giveAgain]),
			Transition(
				"a fresh hello on a page shown moves the number its answers need", shown(.asked(3)), .said(hello: 4),
				shown(.asked(4)), [.giveAgain]),
		]

	/// Ready with the latest hello's number or a later one shows the document.
	static let readies: [Transition] = [
		Transition("its number", loading(.asking(4)), .ready(sequence: 4), shown(.asked(4))),
		Transition("later values", loading(.asking(4)), .ready(sequence: 9), shown(.asked(4))),
		Transition(
			"kept during a navigation away", loading(.asking(4), navigating: true), .ready(sequence: 4),
			loading(.answered(4), navigating: true)),
		Transition(
			"a newer one kept during a navigation away", loading(.asking(4), navigating: true), .ready(sequence: 5),
			loading(.answered(4), navigating: true)),
	]

	/// The page's hello and bye cover, drop what is awaited and answer or give the pointer again.
	static let pageHellos: [Transition] =
		[
			Transition(
				"a page hello covers a page shown", shown(.asked(4)), .hello, loading(.speaking(latestHello: 4)),
				[.hello]),
			Transition(
				"a page hello keeps a navigation under way", shown(.asked(4), navigating: true), .hello,
				loading(.speaking(latestHello: 4), navigating: true), [.hello]),
			Transition(
				"a page hello drops a ready kept", loading(.answered(4), navigating: true), .hello,
				loading(.speaking(latestHello: 4), navigating: true), [.hello]),
			Transition(
				"a page hello with no document of the Pi", loading(document: false, navigating: true),
				.hello, loading(document: false, navigating: true), [.hello]),
			Transition(
				"the answer's number is awaited", loading(navigating: true), .said(hello: 5),
				loading(.asking(5), navigating: true), [.giveAgain]),
		]
		+ [WindowState.Event.foreignHello, .bye].flatMap { event in
			[
				Transition("\(event) covers a page shown", shown(.asked(4)), event, loading(), [.giveAgain]),
				Transition(
					"\(event) keeps a navigation under way", shown(.asked(4), navigating: true), event,
					loading(navigating: true), [.giveAgain]),
				Transition(
					"\(event) drops what is awaited", loading(.asking(4)), event, loading(), [.giveAgain]),
				Transition(
					"\(event) drops a ready kept", loading(.answered(4), navigating: true), event,
					loading(navigating: true), [.giveAgain]),
			]
		}

	/// A navigation's end without a commit shows what was ready, also when another replaced it.
	static let navigations: [Transition] = [
		Transition(
			"a navigation starts", loading(.asking(4)), .navigationStarted, loading(.asking(4), navigating: true)),
		Transition(
			"a navigation starts on a page shown", shown(.asked(4)), .navigationStarted,
			shown(.asked(4), navigating: true)),
		Transition(
			"a ready kept shows at a settled end", loading(.answered(4), navigating: true),
			.navigationEnded(settled: true), shown(.asked(4))),
		Transition(
			"an unsettled end: another navigation is under way", loading(.answered(4), navigating: true),
			.navigationEnded(settled: false), loading(.answered(4), navigating: true)),
		Transition(
			"an unsettled end of one whose start went unseen", loading(.asking(4)), .navigationEnded(settled: false),
			loading(.asking(4), navigating: true)),
		Transition(
			"an unsettled end of one whose start went unseen on a page shown", shown(.asked(4)),
			.navigationEnded(settled: false), shown(.asked(4), navigating: true)),
		Transition(
			"a navigation replacing one under way keeps the ready", loading(.answered(4), navigating: true),
			.navigationStarted, loading(.answered(4), navigating: true)),
		Transition(
			"a settled end with no ready kept", loading(.asking(4), navigating: true), .navigationEnded(settled: true),
			loading(.asking(4))),
		Transition(
			"the root's load failed", loading(document: false, navigating: true),
			.navigationEnded(settled: true), loading(document: false)),
		Transition(
			"a settled end on a page shown", shown(.asked(4), navigating: true), .navigationEnded(settled: true),
			shown(.asked(4))),
	]

	/// A document cut off mid-load is marked.
	static let cutOffs: [Transition] = [
		Transition("a document cut off", loading(.asking(5)), .cutOff, loading(.asking(5), cutOff: true)),
		Transition(
			"no document of the Pi", loading(document: false), .cutOff, loading(document: false)),
	]

	/// What each state shows, offers and trusts.
	static let facts: [Facts] = [
		Facts(state: .connecting, line: "connecting", reload: nil, spinner: true, trusted: false, navigations: .none),
		Facts(state: .waitingForPi, line: "waiting for Pi", reload: .askAgain, trusted: false, navigations: .none),
		Facts(
			state: .opening(origin: origin, document: false), line: "opening the sign-in", reload: nil, spinner: true,
			trusted: false, navigations: .signInDocument(origin: origin)),
		Facts(
			state: .opening(origin: origin, document: true), line: "opening the sign-in", reload: nil, spinner: true,
			trusted: false, navigations: .signInDocument(origin: origin)),
		Facts(
			state: .checking(origin: origin), line: "checking the sign-in", reload: nil, spinner: true, trusted: false,
			navigations: .none),
		Facts(
			state: .redeeming(origin: origin, refusedOnce: false), line: "redeeming an owner link", reload: nil,
			spinner: true, trusted: false, navigations: .none),
		Facts(
			state: .redeeming(origin: origin, refusedOnce: true), line: "redeeming an owner link", reload: nil,
			spinner: true, trusted: false, navigations: .none),
		Facts(state: .signedOut(origin: origin), line: "signed out", reload: nil, speaks: false),
		Facts(state: .measuring(origin: origin), line: "measuring the window", reload: .signIn, spinner: true),
		Facts(
			state: .measuring(origin: origin, helloOwed: true), line: "measuring the window", reload: .signIn,
			spinner: true),
		Facts(state: loading(document: false), line: "loading: no document", reload: .signIn, spinner: true),
		Facts(
			state: loading(document: false, navigating: true), line: "loading: no document, navigating",
			reload: .signIn, spinner: true),
		Facts(
			state: loading(.asking(5), document: false), line: "loading: no document, asked 5", reload: .signIn,
			spinner: true),
		Facts(state: loading(), line: "loading: document", reload: .signIn, spinner: true),
		// The latest `hello`'s number, awaited no more: answers with it do not count.
		Facts(state: loading(.speaking(latestHello: 5)), line: "loading: document", reload: .signIn, spinner: true),
		Facts(
			state: loading(.asking(5)), line: "loading: document, asked 5", reload: .signIn, spinner: true,
			answers: true),
		Facts(state: loading(.asking(6)), line: "loading: document, asked 6", reload: .signIn, spinner: true),
		Facts(
			state: loading(.asking(5), navigating: true), line: "loading: document, asked 5, navigating",
			reload: .signIn, spinner: true, answers: true),
		Facts(
			state: loading(.asking(5), cutOff: true), line: "loading: document, cut off, asked 5", reload: .signIn,
			spinner: true, answers: true, lostThePi: true),
		Facts(
			state: loading(.asking(5), cutOff: true, navigating: true),
			line: "loading: document, cut off, asked 5, navigating", reload: .signIn, spinner: true, answers: true),
		Facts(
			state: loading(.answered(5), navigating: true),
			line: "loading: document, asked 5, navigating, ready meanwhile", reload: .signIn, spinner: true,
			answers: true),
		Facts(
			state: loadingHeard, line: "loading: document, asked 4, navigating, ready meanwhile, signed out meanwhile",
			reload: .signIn, spinner: true, answers: true),
		Facts(state: loading(.silent), line: "loading: document", reload: .signIn, spinner: true, speaks: false),
		Facts(
			state: loading(.asking(4), slow: true), line: "loading: document, asked 4, slow", reload: .signIn,
			spinner: true, answers: true, trouble: .notReady, offersShowAnyway: true),
		Facts(
			state: loading(.asking(5), retry: .owed, slow: true), line: "loading: document, asked 5, slow",
			reload: .signIn, spinner: true, answers: true, trouble: .notReady, offersShowAnyway: true),
		Facts(
			state: loading(document: false, retry: .asking, slow: true), line: "loading: no document, slow",
			reload: .signIn, spinner: true, trouble: .notReady),
		Facts(state: shown(.asked(5)), line: "shown", reload: .inPlace, answers: true),
		Facts(state: shown(.asked(4), navigating: true), line: "shown, navigating", reload: .inPlace, answers: true),
		Facts(state: shown(.asked(6)), line: "shown", reload: .inPlace),
		Facts(state: shown(.silent(latestHello: nil)), line: "shown", reload: .inPlace, speaks: false),
		Facts(state: shown(.silent(latestHello: 5)), line: "shown", reload: .inPlace, speaks: false),
		Facts(state: shown(.asked(5), retry: .asking), line: "shown", reload: .inPlace, answers: true),
		Facts(state: shownHeard, line: "shown, navigating", reload: .inPlace, answers: true),
		Facts(state: fallback(.crashed), line: "fallback: crashed", reload: .signIn, trouble: .crashed),
		Facts(
			state: fallback(.unreachable, document: true), line: "fallback: unreachable", reload: .signIn,
			trouble: .unreachable, offersShowAnyway: true),
		Facts(
			state: lostWithARetryOwed, line: "fallback: unreachable", reload: .signIn, trouble: .unreachable,
			offersShowAnyway: true),
		Facts(
			state: fallback(.signInRefused), line: "fallback: signInRefused", reload: .signIn, trouble: .signInRefused),
		Facts(
			state: fallback(.notReady, document: true), line: "fallback: notReady", reload: .signIn, trouble: .notReady,
			offersShowAnyway: true),
		Facts(
			state: fallback(.notReady, document: true, latestHello: 5), line: "fallback: notReady", reload: .signIn,
			trouble: .notReady, offersShowAnyway: true),
	]
}

// MARK: - The states

private let origin = URL(string: "http://127.0.0.1:8789")!

/// A covered state; the app speaking and awaiting no `ready` unless `bridge` says otherwise.
private func loading(
	_ bridge: WindowState.Loading.Bridge = .speaking(latestHello: nil), document: Bool = true, cutOff: Bool = false,
	navigating: Bool = false, retry: WindowState.Retry = .clear, slow: Bool = false
) -> WindowState {
	.loading(
		WindowState.Loading(
			origin: origin, document: document, cutOff: cutOff, bridge: bridge,
			navigation: navigating ? .init() : nil, retry: retry, slow: slow))
}

/// A shown state: asking, or shown anyway (silent).
private func shown(_ bridge: WindowState.Shown.Bridge, navigating: Bool = false, retry: WindowState.Retry = .clear)
	-> WindowState
{
	.shown(WindowState.Shown(origin: origin, bridge: bridge, navigation: navigating ? .init() : nil, retry: retry))
}

/// The fallback, with the page's navigation, retry and number of its latest `hello` it keeps.
private func fallback(
	_ reason: WindowState.Reason, document: Bool = false, latestHello: Int? = nil, navigating: Bool = false,
	retry: WindowState.Retry = .clear
) -> WindowState {
	.fallback(
		WindowState.Fallback(
			origin: origin, reason: reason, document: document, latestHello: latestHello,
			navigation: navigating ? .init() : nil, retry: retry))
}

/// The states with a page of the signed-in Pi.
private let pages = [
	loading(document: false, navigating: true), loading(.asking(5)), loading(.asking(5), cutOff: true),
	loading(.answered(5), navigating: true), shown(.asked(5)), shown(.asked(4), navigating: true),
]

/// The root's load, signed in to `origin`.
private let rootLoads = (
	state: loading(document: false, navigating: true),
	effects: [WindowState.Effect.load(origin: origin, route: "/")]
)

/// A covered page that said `ready` and then `signedOut` during a navigation away.
private let loadingHeard = WindowState.loading(
	.init(origin: origin, document: true, bridge: .answered(4), navigation: .init(signedOutMeanwhile: true)))

/// A page shown that said `signedOut` during a navigation away.
private let shownHeard = WindowState.shown(
	.init(origin: origin, bridge: .asked(4), navigation: .init(signedOutMeanwhile: true)))

/// The Pi lost again under a navigation with a retry owed: the fallback keeps both for Show anyway.
private let lostWithARetryOwed = fallback(
	.unreachable, document: true, latestHello: 4, navigating: true, retry: .owed)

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
}
