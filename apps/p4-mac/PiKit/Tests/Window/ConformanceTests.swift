// The bridge's shared conformance cases (`conformance.json`, ERNDL-1474, section 8) against the app, one test case
// each, by its name in the fixture: the app reads each of the page's messages as the case expects (taken, ignored
// quietly, reported, or a `hello` in another version); the window's state with the bridge's numbers follows every trace
// for any host and for the apps (`Host`); and the window's table follows every window trace of both apps and of the
// Mac's own (the table of `reference-window.ts`: ERNDL-1474's window states with ERNDL-1185's recovery), the Windows
// app's own (WebView2's browser process) left out. Both kinds of trace run the table with the bridge as the window
// model does (`Window`): the outbox speaks as each state says, and each effect goes out through the outbox.

import Foundation
import JavaScriptCore
import Testing

@testable import PiKit

@Suite @MainActor struct ConformanceTests {
	@Test(arguments: try await ConformanceTests.cases("pageMessages"))
	func `the app reads each page message as the case expects`(_ testCase: Case) throws {
		let message = try Self.object(testCase, in: "pageMessages")
		let reading = PageMessage.read(try #require(message["message"]))
		let read =
			switch reading {
			case .message(.foreignHello): "foreign"
			case .message: "take"
			case .ignore: "ignore"
			case .report: "report"
			}
		#expect(read == (try #require(message["expect"] as? String)), "\(reading)")
	}

	@Test(arguments: try await ConformanceTests.cases("traces"))
	func `the window follows the trace for any host and for the apps`(_ trace: Case) throws {
		let object = try Self.object(trace, in: "traces")
		let hosts = try #require(object["hosts"] as? String)
		try #require(hosts == "any" || hosts == "app", "hosts \(hosts)")
		let host = Host()
		for (index, step) in try #require(object["steps"] as? [[String: Any]]).enumerated() {
			let sent = try host.take(try #require(step["event"] as? [String: Any]))
			let expected = try #require(step["sends"] as? [[String: Any]]).map { send in
				Sent(kind: try #require(send["kind"] as? String), sequence: try #require(send["sequence"] as? Int))
			}
			#expect(sent == expected, "step \(index + 1): sent")
			let state = host.window.machine.state
			#expect(state.isShown == !(try #require(step["covered"] as? Bool)), "step \(index + 1): \(state)")
			let signedOut = if case .signedOut = state { true } else { false }
			#expect(signedOut == (try #require(step["signedOut"] as? Bool)), "step \(index + 1): \(state)")
		}
	}

	@Test(arguments: try await ConformanceTests.macWindowTraces())
	func `the window follows the window trace`(_ trace: Case) throws {
		let object = try Self.object(trace, in: "windowTraces")
		// A window just opened: not measured yet.
		let window = Window(WindowMachine(route: object["route"] as? String))
		for (index, step) in try #require(object["steps"] as? [[String: Any]]).enumerated() {
			let event = try #require(step["event"] as? [String: Any])
			// Measured when the trace says: at `measured`, or before a sign-in step's result that says so. The app
			// gives the outbox its values as the window is measured (`PiWindowModel.measured(_:)`).
			if event["kind"] as? String == "measured" || event["measured"] as? Bool == true { window.measure() }
			let effects = window.take(try Self.windowEvent(event, latest: window.hellos.last ?? 0))
			let expected = try #require(step["effects"] as? [[String: Any]]).map { effect in
				Effect(kind: try #require(effect["kind"] as? String), route: effect["route"] as? String)
			}
			#expect(effects.map(Effect.init) == expected, "step \(index + 1): effects")
			let view = try View(try #require(step["view"] as? [String: Any]))
			#expect(View(window.machine) == view, "step \(index + 1): \(window.machine.state)")
		}
	}

	// MARK: - The fixture

	/// A case of the fixture by its name, unique in its list: what Swift Testing encodes to run the case again.
	struct Case: Encodable, Sendable, CustomTestStringConvertible {
		/// The case's name in the fixture.
		var name: String

		var testDescription: String { name }
	}

	/// What the fixture does not hold as the tests expect it.
	enum FixtureError: Error, CustomStringConvertible {
		/// JavaScriptCore read no object from the fixture.
		case unreadable
		/// The fixture has no list of that name.
		case noList(String)
		/// The case at that index of the list has no name.
		case noName(list: String, index: Int)
		/// Two cases of the list have that name.
		case duplicateName(list: String, name: String)
		/// The list has no case to run.
		case noCase(list: String)
		/// A window trace names apps the fixture does not.
		case unknownApps(trace: String, apps: String?)
		/// A trace has an event the app does not know.
		case unknownEvent(String)
		/// A sign-in step's event has a result the app does not know.
		case unknownResult(event: String, result: String)

		var description: String {
			switch self {
			case .unreadable: "conformance.json: no object"
			case .noList(let list): "conformance.json: no list \(list)"
			case .noName(let list, let index): "\(list), case \(index): no name"
			case .duplicateName(let list, let name): "\(list): two cases named \(name)"
			case .noCase(let list): "\(list): no case to run"
			case .unknownApps(let trace, let apps): "\(trace): apps \(apps ?? "none")"
			case .unknownEvent(let kind): "an event the app does not know: \(kind)"
			case .unknownResult(let event, let result): "\(event): a result the app does not know: \(result)"
			}
		}
	}

	/// The fixture, read once: the cases' names and their data both come from it.
	private static let fixture = Result { try ConformanceTests.readFixture() }

	/// The case of the fixture's `list` named as `testCase`.
	private static func object(_ testCase: Case, in list: String) throws -> [String: Any] {
		let cases = try #require(try fixture.get()[list] as? [[String: Any]])
		return try #require(cases.first { $0["name"] as? String == testCase.name })
	}

	/// The cases of the fixture's `list` that `keep` keeps.
	///
	/// - Throws: `FixtureError` for no list, a case with no name or one named twice, or no case kept; else what `keep`
	///   throws.
	static func cases(
		_ list: String, where keep: ([String: Any]) throws -> Bool = { _ in true }
	) throws -> [Case] {
		guard let cases = try fixture.get()[list] as? [[String: Any]] else { throw FixtureError.noList(list) }
		var names: Set<String> = []
		var kept: [Case] = []
		for (index, object) in cases.enumerated() {
			guard let name = object["name"] as? String else { throw FixtureError.noName(list: list, index: index) }
			guard names.insert(name).inserted else { throw FixtureError.duplicateName(list: list, name: name) }
			if try keep(object) { kept.append(Case(name: name)) }
		}
		guard !kept.isEmpty else { throw FixtureError.noCase(list: list) }
		return kept
	}

	/// The window traces of both apps and of the Mac's own.
	///
	/// - Throws: `FixtureError` for a trace of apps the fixture does not name.
	static func macWindowTraces() throws -> [Case] {
		try cases("windowTraces") { trace in
			switch trace["apps"] as? String {
			case "both", "mac": true
			case "windows": false
			case let apps: throw FixtureError.unknownApps(trace: trace["name"] as? String ?? "", apps: apps)
			}
		}
	}

	/// The fixture read by JavaScriptCore, as WebKit hands a page's message over (`NSNumber`, `NSString`, dictionaries
	/// and arrays): Foundation's JSON reader refuses the lone surrogates a JavaScript string may hold and a page may post
	/// (the cases' titles of 256 lone surrogates).
	///
	/// - Throws: What reading the file throws, or `FixtureError.unreadable`.
	private static func readFixture() throws -> [String: Any] {
		let text = try String(contentsOf: hostBridgeFixture.appending(path: "conformance.json"), encoding: .utf8)
		let json = JSContext()?.objectForKeyedSubscript("JSON")
		guard let fixture = json?.invokeMethod("parse", withArguments: [text])?.toObject() as? [String: Any] else {
			throw FixtureError.unreadable
		}
		return fixture
	}

	// MARK: - The window

	/// The window's table with the app's bridge, as the window model runs them, without a window or a page: each
	/// transition has the outbox speak as the state says, and each effect goes through the outbox, the event it returns
	/// taken at once.
	@MainActor private final class Window {
		/// The window's table.
		private(set) var machine: WindowMachine
		/// The app's messages to the page, which has none here: what went out is told by the numbers.
		let outbox = BridgeOutbox()
		/// The numbers of the app's `hello`s said, in order.
		private(set) var hellos: [Int] = []
		/// Whether the window has its values.
		private var isMeasured = false

		/// The window in `machine`, not measured yet.
		init(_ machine: WindowMachine) {
			self.machine = machine
			outbox.speak(as: machine.state)
		}

		/// Gives the outbox the window's values, if it had none: the first carry no number.
		func measure() {
			guard !isMeasured else { return }
			isMeasured = true
			outbox.update(SafeAreas())
		}

		/// Takes `event` as the window model does; the effects the table asked for it, not those of the events after it.
		@discardableResult func take(_ event: WindowState.Event) -> [WindowState.Effect] {
			let effects = machine.take(event)
			outbox.speak(as: machine.state)
			for effect in effects {
				guard let next = outbox.execute(effect) else { continue }
				if case .said(let hello) = next { hellos.append(hello) }
				take(next)
			}
			return effects
		}
	}

	/// The window's origin in the traces, which name none.
	private static let traceOrigin = URL(string: "http://127.0.0.1:8789")!

	/// A trace's window event as the window model tells it; a `ready` and a `signedOut` answer the latest `hello`.
	///
	/// - Throws: `FixtureError` for an event or a result the Mac does not know.
	private static func windowEvent(_ event: [String: Any], latest: Int) throws -> WindowState.Event {
		let kind = try #require(event["kind"] as? String)
		switch kind {
		case "connected": return .connected(origin: traceOrigin)
		case "noPi": return .noPi
		case "waited": return .waited
		case "measured": return .measured
		case "navigationStarted": return .navigationStarted
		case "committed":
			return .committed(
				document: try #require(event["document"] as? Bool), settled: try #require(event["settled"] as? Bool))
		case "navigationEnded": return .navigationEnded(settled: try #require(event["settled"] as? Bool))
		case "checked":
			let measured = try #require(event["measured"] as? Bool)
			switch try #require(event["result"] as? String) {
			case "valid": return .checked(.valid(measured: measured))
			case "none": return .checked(.none)
			case "refused": return .checked(.refused)
			case "failed": return .checked(.failed)
			case let result: throw FixtureError.unknownResult(event: kind, result: result)
			}
		case "redeemed":
			let measured = try #require(event["measured"] as? Bool)
			switch try #require(event["result"] as? String) {
			case "kept": return .redeemed(.kept(measured: measured))
			case "refused": return .redeemed(.refused)
			case "failed": return .redeemed(.failed)
			case let result: throw FixtureError.unknownResult(event: kind, result: result)
			}
		case "ready": return .ready(sequence: latest)
		case "delivered": return .delivered
		case "signedOut": return .signedOut(sequence: latest)
		case "runStarted": return .runStarted
		case "signInStarted": return .signInStarted(route: event["route"] as? String)
		case "crashed": return .crashed
		case "lost": return .lost(route: event["route"] as? String)
		case "scriptFailed": return .scriptFailed
		case "slow": return .slow
		case "showAnyway": return .showAnyway
		default: throw FixtureError.unknownEvent(kind)
		}
	}

	/// An effect as the traces name it: its kind, and the route of `load`.
	private struct Effect: Equatable {
		/// The effect's kind, as the traces name it.
		var kind: String
		/// The route of `load`; none for any other effect.
		var route: String?

		/// The effect a trace writes.
		init(kind: String, route: String?) {
			self.kind = kind
			self.route = route
		}

		/// `effect` as the traces name it.
		init(_ effect: WindowState.Effect) {
			switch effect {
			case .ask: self.init(kind: "ask", route: nil)
			case .wait: self.init(kind: "wait", route: nil)
			case .open: self.init(kind: "open", route: nil)
			case .check: self.init(kind: "check", route: nil)
			case .redeem: self.init(kind: "redeem", route: nil)
			case .load(_, let route): self.init(kind: "load", route: route)
			case .reload: self.init(kind: "reload", route: nil)
			case .hello: self.init(kind: "hello", route: nil)
			case .giveAgain: self.init(kind: "giveAgain", route: nil)
			}
		}
	}

	/// The window as a trace checks it: the state's name, `recovered`, the fallback's reason, and `slow` in `loading`.
	private struct View: Equatable {
		/// The state's name.
		var state: String
		/// Whether an automatic recovery happened since the last page shown.
		var recovered: Bool
		/// The fallback's reason; none in any other state.
		var reason: String?
		/// Whether the 8 s passed in `loading`; the traces write it only when it did.
		var slow: Bool

		/// The view a trace writes.
		init(_ view: [String: Any]) throws {
			state = try #require(view["state"] as? String)
			recovered = try #require(view["recovered"] as? Bool)
			reason = view["reason"] as? String
			slow = view["slow"] as? Bool ?? false
		}

		/// The view of the window in `machine`.
		init(_ machine: WindowMachine) {
			recovered = machine.recovered
			reason = nil
			slow = false
			switch machine.state {
			case .connecting: state = "connecting"
			case .waitingForPi: state = "waitingForPi"
			case .opening: state = "opening"
			case .checking: state = "checking"
			case .redeeming: state = "redeeming"
			case .signedOut: state = "signedOut"
			case .measuring: state = "measuring"
			case .loading(let loading):
				state = "loading"
				slow = loading.slow
			case .shown: state = "shown"
			case .fallback(let fallback):
				state = "fallback"
				reason = fallback.reason.rawValue
			}
		}
	}

	// MARK: - The host

	/// A message the app sent, by kind and number.
	private struct Sent: Equatable {
		/// The message's kind: `hello` or `values`.
		var kind: String
		/// The message's number.
		var sequence: Int
	}

	/// A host as the traces have one: the window, its page's messages, its commits and its changes of the values.
	///
	/// It starts as the traces have a host start: the page covered with nothing awaited (its document committed: before
	/// that nothing of the page counts), the values measured (the first values carry no number), the numbers at 0.
	@MainActor private final class Host {
		/// The window, its page's document committed.
		let window = Window(
			WindowMachine(
				WindowState.loading(WindowState.Loading(origin: ConformanceTests.traceOrigin, document: true)),
				recovered: false))
		/// The values measured last: each change makes the next.
		private var values = SafeAreas()

		/// The host at a trace's start, its window measured.
		init() {
			window.measure()
		}

		/// Takes a trace's `event`; what the app sent for it.
		///
		/// - Throws: `FixtureError` for an event the app does not know.
		func take(_ event: [String: Any]) throws -> [Sent] {
			let hellosBefore = window.hellos.count
			var sent: [Sent] = []
			switch try #require(event["kind"] as? String) {
			case "page":
				guard case .message(let message) = PageMessage.read(try #require(event["message"])) else { break }
				switch message {
				case .hello: window.take(.hello)
				case .foreignHello: window.take(.foreignHello)
				case .bye: window.take(.bye)
				case .ready(let sequence): window.take(.ready(sequence: sequence))
				case .signedOut(let sequence): window.take(.signedOut(sequence: sequence))
				case .appearance, .pointer, .route: break
				}
			case "commit":
				window.take(.committed(document: true, settled: true))
			case "values-changed":
				values.insets.top += 1
				window.outbox.update(values)
				// Whether they went out is the outbox's own rule on `isSpeaking` (BridgeOutboxTests); the traces check
				// what the window has it speak.
				if window.outbox.isSpeaking { sent.append(Sent(kind: "values", sequence: window.outbox.sequence)) }
			case let kind:
				throw FixtureError.unknownEvent(kind)
			}
			return window.hellos[hellosBefore...].map { Sent(kind: "hello", sequence: $0) } + sent
		}
	}
}
