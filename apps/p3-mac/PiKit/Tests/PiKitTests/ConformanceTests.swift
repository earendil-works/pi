// The bridge's shared conformance cases (`conformance.json`, ERNDL-1474, section 8) against the app: the app reads each
// of the page's messages as the case expects (taken, ignored quietly, reported, or a `hello` in another version), and
// the window's state with the bridge's numbers follows every trace for any host and for the apps: whether the page is
// covered after each event, and which `hello` and `values` the app sends, by number. The traces start as a host does:
// the page covered, the values measured, the numbers at 0 (`Host`).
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
					Host.Sent(kind: try #require(send["kind"] as? String), sequence: try #require(send["sequence"] as? Int))
				}
				#expect(sent == expected, "\(name), step \(index + 1): sent")
				#expect(host.state.isShown == !(try #require(step["covered"] as? Bool)), "\(name), step \(index + 1): \(host.state)")
			}
			run += 1
		}
		#expect(run == traces.count && run > 0)
	}

	/**
	 A host as the window model runs one, without a window or a page: the window's state, the bridge's numbers, and the
	 app's `hello` sent for each `Effect.hello`. It starts as the traces have a host start: the page covered with nothing
	 awaited (its document committed: before that nothing of the page counts), the values measured (the first values
	 carry no number), the numbers at 0.
	 */
	@MainActor private final class Host {
		/// A message the app sent, by kind and number.
		struct Sent: Equatable {
			var kind: String
			var sequence: Int
		}

		private(set) var state = WindowState.loading(WindowState.Loading(committed: true))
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
				case .appearance, .pointer, .route: break
				}
			case "commit":
				apply(.committed)
			case "values-changed":
				values.insets.top += 1
				bridge.update(values)
				sent.append(Sent(kind: "values", sequence: bridge.sequence))
			case let kind:
				Issue.record("an event the app does not know: \(kind)")
			}
			return sent
		}

		/// What the window model does with `event`, as far as the bridge goes.
		private func apply(_ event: WindowState.Event) {
			let effects: [WindowState.Effect]
			(state, effects) = state.after(event)
			for effect in effects {
				guard case .hello = effect, let hello = bridge.hello() else { continue }
				sent.append(Sent(kind: "hello", sequence: hello))
				apply(.said(hello: hello))
			}
		}
	}
}
