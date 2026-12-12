// The window's table (WindowState.swift), row by row of ERNDL-1474's "The window's states" and ERNDL-1185's
// "Recovery", beyond the shared traces (ConformanceTests.swift): its transitions as tables of a state and an event to
// the next state and the effects, a few paths that need several events, and each state's facts (its debug line, what
// the cover offers, what it trusts). The rules that hold in every state reached, and the events that change nothing
// outside the states they are for, are checked over a search of the table (WindowStateTests+Search.swift). The rows'
// states are built by the helpers below on one origin; a row's window has no route and is not recovered unless the row
// says so, and keeps both unless the row says otherwise. A row may start where the search feeds nothing (a `said` or a
// failed script while the app is silent): it pins what the table does there all the same.

import Foundation
import Testing

@testable import PiKit

@Suite struct WindowStateTests {
	// MARK: - Transitions

	@Test(arguments: signingIn)
	func `a sign-in step moves as the table says`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: signingOut)
	func `a page that says it has no sign-in signs the window out`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: waitingForThePerson)
	func `signed out and the fallback wait for the person`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: underTheFallback)
	func `the fallback follows the page for Show anyway`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: recovering)
	func `a crash reloads once, the Pi lost waits once, then the fallback`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: failedScripts)
	func `a failed script is owed to a navigation's end, else one fresh hello, whose failure ends it`(
		_ row: Transition
	) {
		row.check()
	}

	@Test(arguments: slow)
	func `the 8 seconds offer Show anyway over a document and last while loading`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: commits)
	func `a commit covers and has the app say hello, whose number the state waits for`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: readies)
	func `ready with the latest hello's number or a later one shows the document`(_ row: Transition) {
		row.check()
	}

	@Test(arguments: pageHellos)
	func `the page's hello and bye cover, drop what is awaited and answer or give the pointer again`(
		_ row: Transition
	) {
		row.check()
	}

	@Test(arguments: navigations)
	func `a navigation's end without a commit shows what was ready, also when another replaced it`(
		_ row: Transition
	) {
		row.check()
	}

	@Test(arguments: cutOffs)
	func `a document cut off mid-load is marked`(_ row: Transition) {
		row.check()
	}

	// MARK: - Paths

	@Test(arguments: [
		("/w/pi/s/1?tab=2#end", "/w/pi/s/1?tab=2#end"), (nil, "/"), ("/_p4/sign-in/owner/x", "/"),
	])
	func `signed in, the last known route loads, the root when there is none, never one under p4`(
		route: String?, address: String
	) {
		var machine = WindowMachine(.checking(origin: origin), recovered: false, route: route)
		#expect(machine.take(.checked(.valid(measured: true))) == [.load(origin: origin, route: address)])
		#expect(machine.state == loading(document: false, asked: nil, navigating: true))
	}

	@Test(arguments: [("/_p4/signed-in", "/w/pi"), ("/w/other", "/w/other"), (nil, "/w/pi")])
	func `a route the window learns replaces it, one under p4 leaves it`(learned: String?, route: String) {
		var machine = WindowMachine(shown(4), recovered: false, route: "/w/pi")
		_ = machine.take(.signInStarted(route: learned))
		#expect(machine.route == route)
		machine = WindowMachine(shown(4), recovered: false, route: "/w/pi")
		_ = machine.take(.lost(route: learned))
		#expect(machine.route == route)
	}

	@Test func `the window model's address and route of a page`() {
		#expect(
			PiWindowModel.address(of: "/w/pi?x=1#y", on: origin).absoluteString == "http://127.0.0.1:8789/w/pi?x=1#y")
		#expect(
			PiWindowModel.address(of: "//notes/today", on: origin).absoluteString
				== "http://127.0.0.1:8789//notes/today", "a path, not a host")
		#expect(PiWindowModel.route(of: URL(string: "http://127.0.0.1:8789/w/pi?x=1#y")!) == "/w/pi?x=1#y")
		#expect(PiWindowModel.route(of: URL(string: "http://127.0.0.1:8789")!) == "/")
		#expect(PiWindowModel.route(of: URL(string: "http://127.0.0.1:8789/_p4/signed-in")!) == nil)
	}

	@Test(arguments: [WindowState.Event.bye, .foreignHello, .committed(document: true, settled: true), .crashed])
	func `a signed out counts for nothing once its document left`(left: WindowState.Event) {
		// ERNDL-1474, section 6: told by number, as `ready`, so a document before's late one counts for nothing.
		let machine = loading(asked: 5).then(left, .signedOut(sequence: 5))
		#expect(machine.state != .signedOut(origin: origin))
		#expect(machine.latestHello == nil)
	}

	@Test func `a signed out counts with the new document's hello after a commit`() {
		let asked = loading(asked: 5).then(.committed(document: true, settled: true), .said(hello: 6))
		#expect(asked.then(.signedOut(sequence: 5)).state == loading(asked: 6), "the document before's")
		#expect(asked.then(.signedOut(sequence: 6)).state == .signedOut(origin: origin))
	}

	@Test func `the fallback keeps the latest hello's number and waits for the person`() throws {
		let (lost, _) = loading(asked: 5).taking(.lost(route: nil), recovered: true)
		try #require(lost.state.trouble == .unreachable)
		#expect(lost.latestHello == 5)
		#expect(lost.then(.signedOut(sequence: 5)).state == lost.state)
		#expect(lost.then(.showAnyway, .signedOut(sequence: 5)).state == .signedOut(origin: origin))
		let committedUnder = lost.then(.committed(document: true, settled: true))
		#expect(committedUnder.latestHello == nil)
		#expect(
			committedUnder.then(.said(hello: 6), .showAnyway, .signedOut(sequence: 6)).state
				== .signedOut(origin: origin))
	}

	@Test func `a retry's hello said under the fallback is the latest`() throws {
		// An older one, late after Show anyway, counts for nothing; the retry's own counts.
		var retrying = WindowMachine(loading(asked: 4, navigating: true), recovered: true).then(
			.scriptFailed, .lost(route: nil))
		try #require(retrying.state.trouble == .unreachable)
		try #require(retrying.take(.navigationEnded(settled: true)) == [.hello])
		let retried = retrying.then(.said(hello: 7))
		#expect(retried.latestHello == 7)
		#expect(retried.then(.signedOut(sequence: 7)).state == retried.state, "the fallback waits for the person")
		#expect(retried.then(.showAnyway, .signedOut(sequence: 4)).state.isShown, "older than the retry's")
		#expect(retried.then(.showAnyway, .signedOut(sequence: 7)).state == .signedOut(origin: origin))
	}

	@Test func `a signed out kept during a navigation lasts through Show anyway, a cover and the fallback`() {
		let signedOut = WindowState.signedOut(origin: origin)
		// A bye covering it keeps it.
		#expect(shownHeard.then(.bye, .navigationEnded(settled: true)).state == signedOut)
		var slowHeard = WindowState.Loading(origin: origin, document: true, asked: 4, navigation: heard)
		slowHeard.slow = true
		#expect(WindowState.loading(slowHeard).then(.showAnyway, .navigationEnded(settled: true)).state == signedOut)
		// The fallback keeps it, a settled end there applies it, also after Show anyway.
		let (lost, _) = loadingHeard.taking(.lost(route: nil), recovered: true)
		var kept = WindowState.Fallback(
			origin: origin, reason: .unreachable, document: true, navigating: true)
		kept.signedOutMeanwhile = true
		#expect(lost.state == .fallback(kept))
		#expect(lost.then(.navigationEnded(settled: true)).state == signedOut)
		#expect(lost.then(.showAnyway, .navigationEnded(settled: true)).state == signedOut)
	}

	@Test func `a signed out kept during a navigation goes with a commit or a crash`() {
		// Under the fallback, a commit drops it; a crash drops it with its document, the unreachable fallback stays.
		let lost = loadingHeard.taking(.lost(route: nil), recovered: true).0
		let committed = lost.then(
			.committed(document: true, settled: true), .showAnyway, .navigationStarted, .navigationEnded(settled: true))
		#expect(committed.state.isShown)
		#expect(lost.then(.crashed, .navigationEnded(settled: true)).state.trouble == .unreachable)
		// A page's crash: its reload's failure does not apply it.
		let crashed = loadingHeard.taking(.crashed).0
		#expect(crashed.then(.navigationEnded(settled: true)).state == loading(document: false, asked: nil))
	}

	@Test func `the 8 seconds start anew when the window enters loading again`() {
		let slow = loading(asked: 4, slow: true)
		#expect(slow.then(.ready(sequence: 4), .bye).state == loading(asked: nil))
		// Waiting for the person after Show anyway, the app says nothing.
		#expect(slow.then(.showAnyway, .signedOut(sequence: 4)).state == .signedOut(origin: origin))
	}

	@Test func `a fresh hello's failure on a shown page asks again only after a later hello ran`() {
		let failedTwice = shown(4, retry: .asking).then(.scriptFailed, .scriptFailed)
		#expect(failedTwice.state == shown(4, retry: .asking))
		var ran = WindowMachine(shown(4, retry: .asking), recovered: false)
		_ = ran.take(.delivered)
		#expect(ran.take(.scriptFailed) == [.hello])
		#expect(ran.state == shown(4, retry: .asking))
	}

	@Test func `shown anyway, the window takes no answers whatever their number`() {
		#expect(!shown(nil).takesAnswers(.max))
	}

	@Test func `the window lost the Pi when a document cut off mid-load is covered with no navigation under way`() {
		let cut = loading(cutOff: true, asked: 5)
		// The document's, not its handshakes': its bridge's bye or hello keeps it.
		#expect(cut.then(.bye).state.lostThePi)
		#expect(cut.then(.hello, .said(hello: 6)).state.lostThePi)
		// A commit, a show and a sign-in drop it.
		#expect(!cut.then(.committed(document: true, settled: true)).state.lostThePi)
		#expect(!cut.then(.ready(sequence: 5), .bye).state.lostThePi)
		#expect(!cut.then(.signInStarted(route: nil)).state.lostThePi)
	}

	@Test(arguments: Table.allCases)
	func `every row has a name of its own in its table`(_ table: Table) {
		let names = table.names
		#expect(Set(names).count == names.count)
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
	func `each state trusts the origin it names once signed in and allows its navigations`(_ row: Facts) {
		#expect(row.state.trustedOrigin == (row.trusted ? origin : nil))
		#expect(row.state.navigations == row.navigations)
	}
}

extension WindowStateTests {
	/// Every field of `value` (a window, a state, an event, effects), for failures: the debug line leaves some out.
	static func describe(_ value: Any) -> String {
		if let url = value as? URL { return url.absoluteString }
		let mirror = Mirror(reflecting: value)
		switch mirror.displayStyle {
		case .optional:
			return mirror.children.first.map { describe($0.value) } ?? "nil"
		case .enum:
			guard let payload = mirror.children.first else { return "\(value)" }
			return "\(payload.label ?? "")(\(describe(payload.value)))"
		case .struct, .tuple:
			let fields = mirror.children.map { field in
				"\(field.label.map { "\($0): " } ?? "")\(describeNested(field.value))"
			}
			return fields.joined(separator: ", ")
		case .collection:
			return "[\(mirror.children.map { describe($0.value) }.joined(separator: ", "))]"
		default:
			return "\(value)"
		}
	}

	/// `value` described, in parentheses if it has fields of its own (also inside an optional).
	private static func describeNested(_ value: Any) -> String {
		let mirror = Mirror(reflecting: value)
		let inner: Any? = mirror.displayStyle == .optional ? mirror.children.first?.value : value
		guard let inner, !(inner is URL) else { return describe(value) }
		let style = Mirror(reflecting: inner).displayStyle
		return style == .struct || style == .tuple ? "(\(describe(value)))" : describe(value)
	}

	// MARK: - The rows

	/// Each table of rows, for the check that each row's name is its own.
	enum Table: CaseIterable, Sendable {
		case signingIn, signingOut, waitingForThePerson, underTheFallback, recovering, failedScripts, slow, commits
		case readies, pageHellos, navigations, cutOffs, facts

		/// The names of the table's rows.
		var names: [String] {
			switch self {
			case .signingIn: WindowStateTests.signingIn.map(\.note)
			case .signingOut: WindowStateTests.signingOut.map(\.note)
			case .waitingForThePerson: WindowStateTests.waitingForThePerson.map(\.note)
			case .underTheFallback: WindowStateTests.underTheFallback.map(\.note)
			case .recovering: WindowStateTests.recovering.map(\.note)
			case .failedScripts: WindowStateTests.failedScripts.map(\.note)
			case .slow: WindowStateTests.slow.map(\.note)
			case .commits: WindowStateTests.commits.map(\.note)
			case .readies: WindowStateTests.readies.map(\.note)
			case .pageHellos: WindowStateTests.pageHellos.map(\.note)
			case .navigations: WindowStateTests.navigations.map(\.note)
			case .cutOffs: WindowStateTests.cutOffs.map(\.note)
			case .facts: WindowStateTests.facts.map(\.testDescription)
			}
		}
	}

	/// A row of the table: a window in `from` takes `event`, and moves to `to` asking for `effects`.
	struct Transition: Sendable, CustomTestStringConvertible, CustomTestArgumentEncodable {
		/// What the row shows: its name, unique in its table, by which a test runs it again.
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
		/// The number of the latest `hello` after the event.
		let latestHelloAfter: LatestHello
		/// Where the row is written, where its failures point.
		let sourceLocation: SourceLocation

		/// The number of the latest `hello` a row expects after its event.
		enum LatestHello: Sendable {
			/// The one the state after it awaits, none if it awaits none.
			case awaited
			/// The window's before the event: the one the state before it awaited.
			case kept
			/// This one.
			case number(Int?)
		}

		/// A row, named by what it shows; recovered as before and with the route before unless it says otherwise.
		init(
			_ note: String, _ from: WindowState, recovered: Bool = false, route: String? = nil,
			_ event: WindowState.Event, _ to: WindowState, _ effects: [WindowState.Effect] = [],
			recoveredAfter: Bool? = nil, learns: String? = nil, latestHelloAfter: LatestHello = .awaited,
			sourceLocation: SourceLocation = #_sourceLocation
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
			self.latestHelloAfter = latestHelloAfter
			self.sourceLocation = sourceLocation
		}

		var testDescription: String { note }

		func encodeTestArgument(to encoder: some Encoder) throws {
			var container = encoder.singleValueContainer()
			try container.encode(note)
		}

		/// Takes the row's event and checks every field of the window it leads to.
		func check() {
			let (machine, effects) = from.taking(event, recovered: recovered, route: route)
			let window = Comment(rawValue: WindowStateTests.describe(machine))
			#expect(machine.state == to, window, sourceLocation: sourceLocation)
			#expect(effects == self.effects, sourceLocation: sourceLocation)
			#expect(machine.recovered == recoveredAfter, window, sourceLocation: sourceLocation)
			#expect(machine.route == routeAfter, window, sourceLocation: sourceLocation)
			let latestHello =
				switch latestHelloAfter {
				case .awaited: to.awaitedNumber
				case .kept: from.awaitedNumber
				case .number(let number): number
				}
			#expect(machine.latestHello == latestHello, window, sourceLocation: sourceLocation)
		}
	}

	/// A state and what it shows, offers and trusts.
	struct Facts: Sendable, CustomTestStringConvertible, CustomTestArgumentEncodable {
		var state: WindowState
		/// The debug line the cover shows.
		var line: String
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

		var testDescription: String { WindowStateTests.describe(state) }

		func encodeTestArgument(to encoder: some Encoder) throws {
			var container = encoder.singleValueContainer()
			try container.encode(WindowStateTests.describe(state))
		}
	}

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
				"a navigation starting while opening", .opening(origin: origin, document: true), .navigationStarted,
				.opening(origin: origin, document: true)),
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

	static let signingOut: [Transition] = [
		Transition("a covered page", loading(asked: 5), .signedOut(sequence: 5), .signedOut(origin: origin)),
		Transition(
			"a page cut off", loading(cutOff: true, asked: 5), .signedOut(sequence: 5), .signedOut(origin: origin)),
		Transition("a page shown, after its ready", shown(5), .signedOut(sequence: 5), .signedOut(origin: origin)),
		Transition("a newer number", loading(asked: 5), .signedOut(sequence: 6), .signedOut(origin: origin)),
		Transition("an older number counts for nothing", loading(asked: 5), .signedOut(sequence: 4), loading(asked: 5)),
		Transition("nothing asked", loading(asked: nil), .signedOut(sequence: 5), loading(asked: nil)),
		Transition(
			"no document of the Pi there: a dead or replaced one's",
			loading(document: false, asked: 5, navigating: true), .signedOut(sequence: 5),
			loading(document: false, asked: 5, navigating: true)),
		Transition(
			"during a navigation away it waits for its end", loading(asked: 4, navigating: true, readyMeanwhile: true),
			.signedOut(sequence: 4), loadingHeard),
		Transition(
			"a newer one during a navigation away waits too", loading(asked: 4, navigating: true, readyMeanwhile: true),
			.signedOut(sequence: 5), loadingHeard),
		Transition(
			"a newer one on a page shown during a navigation away waits too", shown(4, navigating: true),
			.signedOut(sequence: 5), shownHeard),
		Transition(
			"a page hello keeps it: the same document", loadingHeard, .hello,
			.loading(
				.init(origin: origin, document: true, navigation: WindowState.Navigation(signedOutMeanwhile: true))),
			[.hello], latestHelloAfter: .kept),
		Transition(
			"a commit that may be followed by another drops it", loadingHeard,
			.committed(document: true, settled: false), loading(asked: nil, navigating: true), [.hello]),
		Transition(
			"a settled end applies it, also over a ready kept meanwhile", loadingHeard,
			.navigationEnded(settled: true), .signedOut(origin: origin)),
		Transition(
			"an unsettled end: another navigation is under way", loadingHeard, .navigationEnded(settled: false),
			loadingHeard),
		Transition(
			"a commit drops it: the next document speaks for itself", loadingHeard,
			.committed(document: true, settled: true), loading(asked: nil), [.hello]),
		Transition(
			"a page shown during a navigation away waits for its end", shown(4, navigating: true),
			.signedOut(sequence: 4), shownHeard),
		Transition(
			"a settled end applies it on a page shown", shownHeard, .navigationEnded(settled: true),
			.signedOut(origin: origin)),
		Transition(
			"a commit drops it on a page shown", shownHeard, .committed(document: true, settled: true),
			loading(asked: nil), [.hello]),
		Transition(
			"a bye covering it keeps it", shownHeard, .bye,
			.loading(
				.init(origin: origin, document: true, navigation: WindowState.Navigation(signedOutMeanwhile: true))),
			[.giveAgain]),
	]

	static let waitingForThePerson: [Transition] =
		[
			Transition(
				"signed out shows nothing anyway", .signedOut(origin: origin), .showAnyway, .signedOut(origin: origin)),
			Transition("no document left by the crash", fallback(.crashed), .showAnyway, fallback(.crashed)),
			Transition("no document of the Pi reached", fallback(.unreachable), .showAnyway, fallback(.unreachable)),
			Transition(
				"Show anyway over the document gives the recovery back", fallback(.unreachable, document: true),
				recovered: true, .showAnyway, shown(nil), recoveredAfter: false),
			Transition(
				"Show anyway over a page not ready", fallback(.notReady, document: true), recovered: true, .showAnyway,
				shown(nil), recoveredAfter: false),
			Transition(
				"signed out stays so at a commit", .signedOut(origin: origin),
				.committed(document: true, settled: true), .signedOut(origin: origin)),
			Transition(
				"signed out stays so at a crash", .signedOut(origin: origin), recovered: true, .crashed,
				.signedOut(origin: origin), recoveredAfter: true),
			Transition(
				"signed out stays so at a failed script", .signedOut(origin: origin), .scriptFailed,
				.signedOut(origin: origin)),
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
		+ [fallback(.crashed), fallback(.notReady, document: true)].flatMap { state in
			[
				WindowState.Event.navigationEnded(settled: true), .bye, .foreignHello, .said(hello: 9), .delivered,
			].map { event in
				Transition(
					"the fallback waits for the person: \(state), \(event)", state, recovered: true, event, state,
					latestHelloAfter: event == .said(hello: 9) ? .number(9) : .awaited)
			}
		}

	static let underTheFallback: [Transition] = [
		Transition(
			"the fallback keeps a navigation under way and a retry owed",
			loading(asked: 4, navigating: true, retry: .owed), recovered: true, .lost(route: nil), lostWithARetryOwed,
			[.giveAgain], latestHelloAfter: .kept),
		Transition(
			"Show anyway brings them back", lostWithARetryOwed, recovered: true, .showAnyway,
			shown(nil, navigating: true, retry: .owed), recoveredAfter: false),
		Transition(
			"shown anyway, a settled end asks the retry owed", shown(nil, navigating: true, retry: .owed),
			.navigationEnded(settled: true), shown(nil, retry: .asking), [.hello]),
		Transition(
			"a commit under the fallback settles them", lostWithARetryOwed, .committed(document: true, settled: true),
			fallback(.unreachable, document: true)),
		Transition(
			"a commit under the fallback with another navigation that may still commit", lostWithARetryOwed,
			.committed(document: true, settled: false), fallback(.unreachable, document: true, navigating: true)),
		Transition(
			"from a sign-in step there are none", .checking(origin: origin), recovered: true, .checked(.failed),
			fallback(.unreachable), recoveredAfter: true),
		Transition(
			"a settled end asks the retry owed under the fallback", lostWithARetryOwed, .navigationEnded(settled: true),
			fallback(.unreachable, document: true, retry: .asking), [.hello]),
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

	static let recovering: [Transition] =
		pages.flatMap { page in
			[
				Transition(
					"a crash reloads in place once: \(page)", page, route: "/w/pi", .crashed,
					loading(document: false, asked: nil, navigating: true),
					[.giveAgain, .reload(origin: origin, route: "/w/pi")], recoveredAfter: true),
				Transition(
					"a second crash is the fallback: \(page)", page, recovered: true, .crashed,
					fallback(.crashed, navigating: isNavigating(page)), [.giveAgain], recoveredAfter: true),
				Transition(
					"the Pi lost waits once and signs in again: \(page)", page, .lost(route: "/w/pi/s/1"),
					.waitingForPi, [.giveAgain, .wait], recoveredAfter: true, learns: "/w/pi/s/1"),
				Transition(
					"the Pi lost again is the fallback over the document there: \(page)", page, recovered: true,
					.lost(route: nil),
					fallback(.unreachable, document: page.page?.document ?? false, navigating: isNavigating(page)),
					[.giveAgain], latestHelloAfter: .kept),
			]
		}
		+ [
			Transition(
				"the sign-in's document never came again", .opening(origin: origin, document: false), recovered: true,
				.navigationEnded(settled: true), fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a check failed again", .checking(origin: origin), recovered: true, .checked(.failed),
				fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a redeem failed again", .redeeming(origin: origin, refusedOnce: false), recovered: true,
				.redeemed(.failed), fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a second redeem failed again", .redeeming(origin: origin, refusedOnce: true), recovered: true,
				.redeemed(.failed), fallback(.unreachable), recoveredAfter: true),
			Transition(
				"a ready shown gives the recovery back", loading(asked: 4), recovered: true, .ready(sequence: 4),
				shown(4), recoveredAfter: false),
			Transition(
				"a ready kept shown at a navigation's end gives it back",
				loading(asked: 4, navigating: true, readyMeanwhile: true), recovered: true,
				.navigationEnded(settled: true), shown(4), recoveredAfter: false),
			Transition(
				"Show anyway gives it back", loading(asked: 4, slow: true), recovered: true, .showAnyway, shown(nil),
				recoveredAfter: false, latestHelloAfter: .kept),
			Transition(
				"an older ready keeps it", loading(asked: 4), recovered: true, .ready(sequence: 3), loading(asked: 4),
				recoveredAfter: true),
			Transition(
				"covered by a commit, it keeps it", shown(4), recovered: true,
				.committed(document: true, settled: true), loading(asked: nil), [.hello], recoveredAfter: true),
		]

	static let failedScripts: [Transition] = [
		Transition(
			"owed under a navigation", loading(asked: 4, navigating: true), .scriptFailed,
			loading(asked: 4, navigating: true, retry: .owed)),
		Transition(
			"owed under a navigation on a page shown", shown(4, navigating: true), .scriptFailed,
			shown(4, navigating: true, retry: .owed)),
		Transition(
			"owed under a navigation, its retry asked", loading(asked: 4, navigating: true, retry: .asking),
			.scriptFailed, loading(asked: 4, navigating: true, retry: .owed)),
		Transition(
			"owed under a navigation on a page shown, its retry asked", shown(4, navigating: true, retry: .asking),
			.scriptFailed, shown(4, navigating: true, retry: .owed)),
		Transition(
			"asked at the navigation's settled end", loading(asked: 4, navigating: true, retry: .owed),
			.navigationEnded(settled: true), loading(asked: 4, retry: .asking), [.hello]),
		Transition(
			"asked at the navigation's settled end on a page shown", shown(4, navigating: true, retry: .owed),
			.navigationEnded(settled: true), shown(4, retry: .asking), [.hello]),
		Transition(
			"asked at the end that shows a ready kept",
			loading(asked: 4, navigating: true, readyMeanwhile: true, retry: .owed), .navigationEnded(settled: true),
			shown(4, retry: .asking), [.hello]),
		Transition(
			"still owed at an unsettled end", shown(4, navigating: true, retry: .owed),
			.navigationEnded(settled: false), shown(4, navigating: true, retry: .owed)),
		Transition(
			"a commit's hello carries it", shown(4, navigating: true, retry: .owed),
			.committed(document: true, settled: true), loading(asked: nil), [.hello]),
		Transition(
			"none under way: one fresh hello", loading(asked: 4), .scriptFailed, loading(asked: 4, retry: .asking),
			[.hello]),
		Transition(
			"none under way, one owed: one fresh hello", loading(asked: 4, retry: .owed), .scriptFailed,
			loading(asked: 4, retry: .asking), [.hello]),
		Transition(
			"none under way on a page shown: one fresh hello", shown(4), .scriptFailed, shown(4, retry: .asking),
			[.hello]),
		Transition(
			"shown anyway: one fresh hello", shown(nil), .scriptFailed, shown(nil, retry: .asking), [.hello]),
		Transition(
			"its number is the send, not its end", loading(asked: 4, retry: .asking), .said(hello: 5),
			loading(asked: 5, retry: .asking), [.giveAgain]),
		Transition("its run ends it", loading(asked: 4, retry: .asking), .delivered, loading(asked: 4)),
		Transition("its run ends it on a page shown", shown(4, retry: .asking), .delivered, shown(4)),
		Transition("a run ends no retry owed", shown(4, retry: .owed), .delivered, shown(4, retry: .owed)),
		Transition(
			"its failure leaves a page shown shown, asking no more", shown(4, retry: .asking), .scriptFailed,
			shown(4, retry: .asking)),
		Transition(
			"its failure gives a covered page the fallback", loading(asked: 4, retry: .asking), .scriptFailed,
			fallback(.notReady, document: true), latestHelloAfter: .kept),
		Transition(
			"its failure with no document of the Pi", loading(document: false, asked: nil, retry: .asking),
			.scriptFailed, fallback(.notReady)),
		Transition(
			"a bye covers, the retry kept", shown(4, retry: .asking), .bye, loading(asked: nil, retry: .asking),
			[.giveAgain]),
	]

	static let slow: [Transition] =
		[
			Transition("the 8 seconds pass", loading(asked: 4), .slow, loading(asked: 4, slow: true)),
			Transition(
				"a commit keeps them", loading(asked: 4, slow: true), .committed(document: true, settled: true),
				loading(asked: nil, slow: true), [.hello]),
			Transition(
				"a page hello keeps them", loading(asked: 4, slow: true), .hello, loading(asked: nil, slow: true),
				[.hello], latestHelloAfter: .kept),
			Transition(
				"a crash's reload keeps them", loading(asked: 4, slow: true), .crashed,
				loading(document: false, asked: nil, navigating: true, slow: true),
				[.giveAgain, .reload(origin: origin, route: "/")], recoveredAfter: true),
			Transition(
				"entering loading again starts anew", shown(4), .committed(document: true, settled: true),
				loading(asked: nil), [.hello]),
			Transition(
				"no Show anyway with no document", loading(document: false, asked: nil, slow: true), .showAnyway,
				loading(document: false, asked: nil, slow: true)),
			Transition("no Show anyway before the 8 seconds", loading(asked: 4), .showAnyway, loading(asked: 4)),
			Transition(
				"Show anyway shows the document", loading(asked: 4, slow: true), .showAnyway, shown(nil),
				latestHelloAfter: .kept),
			Transition(
				"Show anyway keeps a navigation under way and a retry",
				loading(asked: 4, navigating: true, retry: .owed, slow: true), .showAnyway,
				shown(nil, navigating: true, retry: .owed), latestHelloAfter: .kept),
			Transition(
				"shown anyway, the page's hello covers it and is answered", shown(nil), .hello, loading(asked: nil),
				[.hello]),
		]
		+ [WindowState.Event.bye, .foreignHello].flatMap { event in
			[
				Transition(
					"shown anyway, covered by \(event), stays silent", shown(nil), event,
					loading(asked: nil, silent: true), [.giveAgain]),
				Transition(
					"silent, \(event) keeps it so", loading(asked: nil, silent: true), event,
					loading(asked: nil, silent: true), [.giveAgain]),
			]
		}
		+ [
			Transition(
				"silent, the page's hello ends it", loading(asked: nil, silent: true), .hello, loading(asked: nil),
				[.hello]),
			Transition(
				"silent, a commit ends it", loading(asked: nil, silent: true),
				.committed(document: true, settled: true), loading(asked: nil), [.hello]),
		]

	static let commits: [Transition] =
		[
			loading(document: false, asked: nil, navigating: true),
			loading(asked: 3, navigating: true, readyMeanwhile: true), shown(3), shown(3, navigating: true),
		].flatMap { state in
			[
				Transition(
					"a commit of the Pi's document: \(state)", state, .committed(document: true, settled: true),
					loading(asked: nil), [.hello]),
				Transition(
					"a commit of an about: page counts for nothing: \(state)", state,
					.committed(document: false, settled: true), loading(document: false, asked: nil), [.hello]),
			]
		}
		+ [loading(document: false, asked: nil, navigating: true), shown(3, navigating: true)].map { state in
			Transition(
				"another navigation may still commit: it stays under way: \(state)", state,
				.committed(document: true, settled: false), loading(asked: nil, navigating: true), [.hello])
		}
		+ [loading(asked: 3), shown(3)].map { state in
			Transition(
				"none was under way: \(state)", state, .committed(document: true, settled: false), loading(asked: nil),
				[.hello])
		}
		+ [
			Transition(
				"the pointer is given again after the app's hello", loading(asked: nil), .said(hello: 4),
				loading(asked: 4), [.giveAgain]),
			Transition(
				"a fresh hello on a page shown moves the number its answers need", shown(3), .said(hello: 4), shown(4),
				[.giveAgain]),
		]

	static let readies: [Transition] = [
		Transition("its number", loading(asked: 4), .ready(sequence: 4), shown(4)),
		Transition("later values", loading(asked: 4), .ready(sequence: 9), shown(4)),
		Transition("a hello before's", loading(asked: 4), .ready(sequence: 3), loading(asked: 4)),
		Transition("nothing awaited", loading(asked: nil), .ready(sequence: 9), loading(asked: nil)),
		Transition(
			"the document before the sign-in, its hello answered", loading(document: false, asked: 7),
			.ready(sequence: 9), loading(document: false, asked: 7)),
		Transition(
			"the document before the sign-in, navigating", loading(document: false, asked: 7, navigating: true),
			.ready(sequence: 9), loading(document: false, asked: 7, navigating: true)),
		Transition(
			"kept during a navigation away", loading(asked: 4, navigating: true), .ready(sequence: 4),
			loading(asked: 4, navigating: true, readyMeanwhile: true)),
		Transition(
			"a newer one kept during a navigation away", loading(asked: 4, navigating: true), .ready(sequence: 5),
			loading(asked: 4, navigating: true, readyMeanwhile: true)),
		Transition(
			"a page shown takes no ready", shown(4, navigating: true), .ready(sequence: 5), shown(4, navigating: true)),
	]

	static let pageHellos: [Transition] =
		[
			Transition(
				"a page hello covers a page shown", shown(4), .hello, loading(asked: nil), [.hello],
				latestHelloAfter: .kept),
			Transition(
				"a page hello keeps a navigation under way", shown(4, navigating: true), .hello,
				loading(asked: nil, navigating: true), [.hello], latestHelloAfter: .kept),
			Transition(
				"a page hello drops a ready kept", loading(asked: 4, navigating: true, readyMeanwhile: true), .hello,
				loading(asked: nil, navigating: true), [.hello], latestHelloAfter: .kept),
			Transition(
				"a page hello with no document of the Pi", loading(document: false, asked: nil, navigating: true),
				.hello, loading(document: false, asked: nil, navigating: true), [.hello]),
			Transition(
				"the answer's number is awaited", loading(asked: nil, navigating: true), .said(hello: 5),
				loading(asked: 5, navigating: true), [.giveAgain]),
		]
		+ [WindowState.Event.foreignHello, .bye].flatMap { event in
			[
				Transition("\(event) covers a page shown", shown(4), event, loading(asked: nil), [.giveAgain]),
				Transition(
					"\(event) keeps a navigation under way", shown(4, navigating: true), event,
					loading(asked: nil, navigating: true), [.giveAgain]),
				Transition(
					"\(event) drops what is awaited", loading(asked: 4), event, loading(asked: nil), [.giveAgain]),
				Transition(
					"\(event) drops a ready kept", loading(asked: 4, navigating: true, readyMeanwhile: true), event,
					loading(asked: nil, navigating: true), [.giveAgain]),
			]
		}

	static let navigations: [Transition] = [
		Transition("a navigation starts", loading(asked: 4), .navigationStarted, loading(asked: 4, navigating: true)),
		Transition("a navigation starts on a page shown", shown(4), .navigationStarted, shown(4, navigating: true)),
		Transition(
			"a ready kept shows at a settled end", loading(asked: 4, navigating: true, readyMeanwhile: true),
			.navigationEnded(settled: true), shown(4)),
		Transition(
			"an unsettled end: another navigation is under way",
			loading(asked: 4, navigating: true, readyMeanwhile: true), .navigationEnded(settled: false),
			loading(asked: 4, navigating: true, readyMeanwhile: true)),
		Transition(
			"an unsettled end of one whose start went unseen", loading(asked: 4), .navigationEnded(settled: false),
			loading(asked: 4, navigating: true)),
		Transition(
			"an unsettled end of one whose start went unseen on a page shown", shown(4),
			.navigationEnded(settled: false), shown(4, navigating: true)),
		Transition(
			"a navigation replacing one under way keeps the ready",
			loading(asked: 4, navigating: true, readyMeanwhile: true), .navigationStarted,
			loading(asked: 4, navigating: true, readyMeanwhile: true)),
		Transition(
			"a settled end with no ready kept", loading(asked: 4, navigating: true), .navigationEnded(settled: true),
			loading(asked: 4)),
		Transition(
			"the root's load failed", loading(document: false, asked: nil, navigating: true),
			.navigationEnded(settled: true), loading(document: false, asked: nil)),
		Transition(
			"a settled end on a page shown", shown(4, navigating: true), .navigationEnded(settled: true), shown(4)),
	]

	static let cutOffs: [Transition] = [
		Transition("a document cut off", loading(asked: 5), .cutOff, loading(cutOff: true, asked: 5)),
		Transition(
			"no document of the Pi", loading(document: false, asked: nil), .cutOff,
			loading(document: false, asked: nil)),
		Transition("it said ready meanwhile", shown(5), .cutOff, shown(5)),
	]

	static let facts: [Facts] = [
		Facts(state: .connecting, line: "connecting", spinner: true, trusted: false, navigations: .none),
		Facts(state: .waitingForPi, line: "waiting for Pi", trusted: false, navigations: .none),
		Facts(
			state: .opening(origin: origin, document: false), line: "opening the sign-in", spinner: true,
			trusted: false, navigations: .signInDocument(origin: origin)),
		Facts(
			state: .opening(origin: origin, document: true), line: "opening the sign-in", spinner: true,
			trusted: false, navigations: .signInDocument(origin: origin)),
		Facts(
			state: .checking(origin: origin), line: "checking the sign-in", spinner: true, trusted: false,
			navigations: .none),
		Facts(
			state: .redeeming(origin: origin, refusedOnce: false), line: "redeeming an owner link", spinner: true,
			trusted: false, navigations: .none),
		Facts(
			state: .redeeming(origin: origin, refusedOnce: true), line: "redeeming an owner link", spinner: true,
			trusted: false, navigations: .none),
		Facts(state: .signedOut(origin: origin), line: "signed out", speaks: false),
		Facts(state: .measuring(origin: origin), line: "measuring the window", spinner: true),
		Facts(state: .measuring(origin: origin, helloOwed: true), line: "measuring the window", spinner: true),
		Facts(state: loading(document: false, asked: nil), line: "loading: no document", spinner: true),
		Facts(
			state: loading(document: false, asked: nil, navigating: true), line: "loading: no document, navigating",
			spinner: true),
		Facts(state: loading(document: false, asked: 5), line: "loading: no document, asked 5", spinner: true),
		Facts(state: loading(asked: nil), line: "loading: document", spinner: true),
		Facts(state: loading(asked: 5), line: "loading: document, asked 5", spinner: true, answers: true),
		Facts(state: loading(asked: 6), line: "loading: document, asked 6", spinner: true),
		Facts(
			state: loading(asked: 5, navigating: true), line: "loading: document, asked 5, navigating", spinner: true,
			answers: true),
		Facts(
			state: loading(cutOff: true, asked: 5), line: "loading: document, cut off, asked 5", spinner: true,
			answers: true, lostThePi: true),
		Facts(
			state: loading(cutOff: true, asked: 5, navigating: true),
			line: "loading: document, cut off, asked 5, navigating", spinner: true, answers: true),
		Facts(
			state: loading(asked: 5, navigating: true, readyMeanwhile: true),
			line: "loading: document, asked 5, navigating, ready meanwhile", spinner: true, answers: true),
		Facts(
			state: loadingHeard, line: "loading: document, asked 4, navigating, ready meanwhile, signed out meanwhile",
			spinner: true, answers: true),
		Facts(state: loading(asked: nil, silent: true), line: "loading: document", spinner: true, speaks: false),
		Facts(
			state: loading(asked: 4, slow: true), line: "loading: document, asked 4, slow", spinner: true,
			answers: true, trouble: .notReady, offersShowAnyway: true),
		Facts(
			state: loading(asked: 5, retry: .owed, slow: true), line: "loading: document, asked 5, slow", spinner: true,
			answers: true, trouble: .notReady, offersShowAnyway: true),
		Facts(
			state: loading(document: false, asked: nil, retry: .asking, slow: true), line: "loading: no document, slow",
			spinner: true, trouble: .notReady),
		Facts(state: shown(5), line: "shown", answers: true),
		Facts(state: shown(4, navigating: true), line: "shown, navigating", answers: true),
		Facts(state: shown(6), line: "shown"),
		Facts(state: shown(nil), line: "shown", speaks: false),
		Facts(state: shown(5, retry: .asking), line: "shown", answers: true),
		Facts(state: shownHeard, line: "shown, navigating", answers: true),
		Facts(state: fallback(.crashed), line: "fallback: crashed", trouble: .crashed),
		Facts(
			state: fallback(.unreachable, document: true), line: "fallback: unreachable", trouble: .unreachable,
			offersShowAnyway: true),
		Facts(state: lostWithARetryOwed, line: "fallback: unreachable", trouble: .unreachable, offersShowAnyway: true),
		Facts(state: fallback(.signInRefused), line: "fallback: signInRefused", trouble: .signInRefused),
		Facts(
			state: fallback(.notReady, document: true), line: "fallback: notReady", trouble: .notReady,
			offersShowAnyway: true),
	]
}

// MARK: - The states

private let origin = URL(string: "http://127.0.0.1:8789")!

/// A covered state.
private func loading(
	document: Bool = true, cutOff: Bool = false, asked: Int?, navigating: Bool = false, readyMeanwhile: Bool = false,
	retry: WindowState.Retry = .clear, slow: Bool = false, silent: Bool = false
) -> WindowState {
	let navigation = navigating ? WindowState.Navigation(readyMeanwhile: readyMeanwhile) : nil
	return .loading(
		WindowState.Loading(
			origin: origin, document: document, cutOff: cutOff, asked: asked, navigation: navigation, retry: retry,
			slow: slow, silent: silent))
}

/// A shown state; shown anyway, without the bridge, if `asked` is none.
private func shown(_ asked: Int?, navigating: Bool = false, retry: WindowState.Retry = .clear) -> WindowState {
	.shown(WindowState.Shown(origin: origin, asked: asked, navigating: navigating, retry: retry))
}

/// The fallback, with the page's navigation and retry it keeps.
private func fallback(
	_ reason: WindowState.Reason, document: Bool = false, navigating: Bool = false, retry: WindowState.Retry = .clear
) -> WindowState {
	.fallback(
		WindowState.Fallback(origin: origin, reason: reason, document: document, navigating: navigating, retry: retry))
}

/// Whether `state`, a page's, has a navigation under way.
private func isNavigating(_ state: WindowState) -> Bool {
	switch state {
	case .loading(let loading): loading.navigation != nil
	case .shown(let shown): shown.navigating
	default: false
	}
}

/// The states with a page of the signed-in Pi.
private let pages = [
	loading(document: false, asked: nil, navigating: true), loading(asked: 5), loading(cutOff: true, asked: 5),
	loading(asked: 5, navigating: true, readyMeanwhile: true), shown(5), shown(4, navigating: true),
]

/// The root's load, signed in to `origin`.
private let rootLoads = (
	state: loading(document: false, asked: nil, navigating: true),
	effects: [WindowState.Effect.load(origin: origin, route: "/")]
)

/// A navigation away during which the document said `ready` and then `signedOut`.
private let heard = WindowState.Navigation(readyMeanwhile: true, signedOutMeanwhile: true)

/// A covered page that said `signedOut` during a navigation away.
private let loadingHeard = WindowState.loading(.init(origin: origin, document: true, asked: 4, navigation: heard))

/// A page shown that said `signedOut` during a navigation away.
private let shownHeard = WindowState.shown(
	.init(origin: origin, asked: 4, navigating: true, signedOutMeanwhile: true))

/// The Pi lost again under a navigation with a retry owed: the fallback keeps both for Show anyway.
private let lostWithARetryOwed = fallback(.unreachable, document: true, navigating: true, retry: .owed)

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
