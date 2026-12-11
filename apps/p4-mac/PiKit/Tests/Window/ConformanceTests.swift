// The bridge's shared conformance cases (`conformance.json`, ERNDL-1474, section 8) against the app: the app reads each
// of the page's messages as the case expects (taken, ignored quietly, reported, or a `hello` in another version), and
// the window's state with the bridge's numbers follows every trace for any host and for the apps: whether the page is
// covered and taken as signed out after each event, and which `hello` and `values` the app sends, by number. The traces
// start as a host does: the page covered, the values measured, the numbers at 0 (`Host`). And the window follows every
// window trace of both apps and of the Mac's own (`windowTraces`, the table of `reference-window.ts`: ERNDL-1474's
// window states with ERNDL-1185's recovery): its state, `recovered`, the fallback's reason and `slow` after each event,
// and the effects it asks for, in order; the Windows app's own traces (WebView2's browser process) are not the Mac's.

import Foundation
import JavaScriptCore
import Testing
import WebKit

@testable import PiKit

@Suite @MainActor struct ConformanceTests {
	/// The fixture's cases, as JSON objects.
	private let cases: [String: Any]

	/// The cases read by JavaScriptCore and handed over as WebKit hands a page's message (`NSNumber`, `NSString`,
	/// dictionaries and arrays): Foundation's JSON reader refuses the lone surrogates a JavaScript string may hold and
	/// a page may post (the cases' titles of 256 lone surrogates).
	init() throws {
		let json = try String(contentsOf: hostBridgeFixture.appending(path: "conformance.json"), encoding: .utf8)
		let context = try #require(JSContext())
		let parse = try #require(context.objectForKeyedSubscript("JSON")?.objectForKeyedSubscript("parse"))
		cases = try #require(parse.call(withArguments: [json])?.toObject() as? [String: Any])
	}

	@Test func theAppReadsEachPageMessageAsTheCaseExpects() throws {
		let messages = try #require(cases["pageMessages"] as? [[String: Any]])
		try #require(!messages.isEmpty)
		for message in messages {
			let name = try #require(message["name"] as? String)
			let body = try #require(message["message"])
			let reading = PageMessage.read(body)
			switch try #require(message["expect"] as? String) {
			case "take":
				guard case .message(let taken) = reading, !Self.isForeign(taken) else {
					Issue.record("\(name): \(reading)")
					continue
				}
			case "foreign":
				guard case .message(let taken) = reading, Self.isForeign(taken) else {
					Issue.record("\(name): \(reading)")
					continue
				}
			case "ignore":
				#expect(reading == .ignore, "\(name)")
			case "report":
				guard case .report = reading else {
					Issue.record("\(name): \(reading)")
					continue
				}
			case let expect:
				Issue.record("\(name): an expectation the app does not know, \(expect)")
			}
		}
	}

	private static func isForeign(_ message: PageMessage) -> Bool {
		if case .foreignHello = message { return true }
		return false
	}

	@Test func theWindowFollowsEveryTraceForAnyHostAndForTheApps() throws {
		let traces = try #require(cases["traces"] as? [[String: Any]])
		var run = 0
		for trace in traces {
			let name = try #require(trace["name"] as? String)
			let hosts = try #require(trace["hosts"] as? String)
			try #require(hosts == "any" || hosts == "app", "\(name): hosts \(hosts)")
			let host = Host()
			for (index, step) in try #require(trace["steps"] as? [[String: Any]]).enumerated() {
				let event = try #require(step["event"] as? [String: Any])
				let sent = try host.take(event)
				let expected = try #require(step["sends"] as? [[String: Any]]).map { send in
					Host.Sent(
						kind: try #require(send["kind"] as? String), sequence: try #require(send["sequence"] as? Int))
				}
				#expect(sent == expected, "\(name), step \(index + 1): sent")
				#expect(
					host.state.isShown == !(try #require(step["covered"] as? Bool)),
					"\(name), step \(index + 1): \(host.state)")
				let signedOut = if case .signedOut = host.state { true } else { false }
				#expect(
					signedOut == (try #require(step["signedOut"] as? Bool)), "\(name), step \(index + 1): \(host.state)"
				)
			}
			run += 1
		}
		#expect(run == traces.count && run > 0)
	}

	@Test func theWindowFollowsEveryWindowTraceOfBothApps() throws {
		let traces = try #require(cases["windowTraces"] as? [[String: Any]])
		var run = 0
		for trace in traces {
			let name = try #require(trace["name"] as? String)
			let apps = try #require(trace["apps"] as? String)
			try #require(["both", "mac", "windows"].contains(apps), "\(name): apps \(apps)")
			guard apps != "windows" else { continue }
			var machine = WindowMachine(route: trace["route"] as? String)
			// The bridge's numbers stay out of the traces: each `hello`'s number is said at once, as the model does,
			// and a `ready` is one with the latest.
			var hellos = 0
			for (index, step) in try #require(trace["steps"] as? [[String: Any]]).enumerated() {
				let event = try Self.windowEvent(try #require(step["event"] as? [String: Any]), latest: hellos)
				let effects = machine.take(event)
				// Silent (shown anyway), the bridge says nothing (Astra, review round 40).
				for effect in effects where effect == .hello && machine.state.speaksBridge {
					hellos += 1
					_ = machine.take(.said(hello: hellos))
				}
				let expected = try #require(step["effects"] as? [[String: Any]]).map { effect in
					Effect(kind: try #require(effect["kind"] as? String), route: effect["route"] as? String)
				}
				#expect(effects.map(Effect.init) == expected, "\(name), step \(index + 1): effects")
				let view = try #require(step["view"] as? [String: Any])
				#expect(View(machine) == View(view), "\(name), step \(index + 1): \(machine.state)")
			}
			run += 1
		}
		#expect(run == traces.count(where: { $0["apps"] as? String != "windows" }) && run > 0)
	}

	/// The window's origin in the traces, which name none.
	private static let traceOrigin = URL(string: "http://127.0.0.1:8789")!

	/// A trace's window event as the window model tells it; a `ready` answers the latest `hello` (`latest`).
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
			default: return .checked(.failed)
			}
		case "redeemed":
			let measured = try #require(event["measured"] as? Bool)
			switch try #require(event["result"] as? String) {
			case "kept": return .redeemed(.kept(measured: measured))
			case "refused": return .redeemed(.refused)
			default: return .redeemed(.failed)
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
		default:
			Issue.record("a window event the Mac does not know: \(kind)")
			return .slow
		}
	}

	/// An effect as the traces name it: its kind, and the route of `load`.
	private struct Effect: Equatable {
		var kind: String
		var route: String?

		init(kind: String, route: String?) {
			self.kind = kind
			self.route = route
		}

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
		var state: String
		var recovered: Bool
		var reason: String?
		var slow: Bool

		init(_ view: [String: Any]) {
			state = view["state"] as? String ?? ""
			recovered = view["recovered"] as? Bool ?? false
			reason = view["reason"] as? String
			slow = view["slow"] as? Bool ?? false
		}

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

	/// A host as the window model runs one, without a window or a page: the window's state, the bridge's numbers, and
	/// the app's `hello` sent for each `Effect.hello`.
	///
	/// It starts as the traces have a host start: the page covered with nothing awaited (its document committed: before
	/// that nothing of the page counts), the values measured (the first values carry no number), the numbers at 0.
	@MainActor private final class Host {
		/// A message the app sent, by kind and number.
		struct Sent: Equatable {
			var kind: String
			var sequence: Int
		}

		private var machine = WindowMachine(
			WindowState.loading(WindowState.Loading(origin: URL(string: "http://127.0.0.1:8789")!, document: true)),
			recovered: false)
		var state: WindowState { machine.state }
		private let bridge: HostBridge
		/// The values measured last: each change makes the next.
		private var values = SafeAreas()
		private var sent: [Sent] = []

		init() {
			var configuration = WebPage.Configuration()
			bridge = HostBridge(configuration: &configuration)
			bridge.update(values)
		}

		/// Takes a trace's `event`; what the app sent for it.
		func take(_ event: [String: Any]) throws -> [Sent] {
			sent = []
			switch try #require(event["kind"] as? String) {
			case "page":
				guard case .message(let message) = PageMessage.read(try #require(event["message"])) else { break }
				switch message {
				case .hello: apply(.hello)
				case .foreignHello: apply(.foreignHello)
				case .bye: apply(.bye)
				case .ready(let sequence): apply(.ready(sequence: sequence))
				case .signedOut(let sequence): apply(.signedOut(sequence: sequence))
				case .appearance, .pointer, .route: break
				}
			case "commit":
				apply(.committed(document: true, settled: true))
			case "values-changed":
				values.insets.top += 1
				bridge.update(values)
				// Signed out, the app says nothing to the page (`speaksBridge`), as the reference host.
				if state.speaksBridge { sent.append(Sent(kind: "values", sequence: bridge.sequence)) }
			case let kind:
				Issue.record("an event the app does not know: \(kind)")
			}
			return sent
		}

		/// What the window model does with `event`, as far as the bridge goes.
		private func apply(_ event: WindowState.Event) {
			for effect in machine.take(event) {
				guard case .hello = effect, let hello = bridge.hello() else { continue }
				sent.append(Sent(kind: "hello", sequence: hello))
				apply(.said(hello: hello))
			}
		}
	}
}
