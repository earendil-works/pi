// The app's side of the host bridge (HostBridge.swift): messages are taken only from the main frame on the Pi's own
// origin (its default port as WebKit gives it, 0, included); the page's messages are read as the bridge has them,
// version first: in another version only `hello` is taken, whatever else it holds; in the app's, `hello`, `bye`,
// `ready` and an answer about the pointer (the number of the pointer it answers, a control's box or none) with their
// values' number, and anything else (an unknown kind, a length or a number that is no number, negative, fractional or
// unbounded, a Bool, a missing number, version or control, a field the bridge does not name) is dropped. Its user
// script is replaced with each change, in its place among the web view's other user scripts, and left as it is by a
// `show`.
import Foundation
import Testing
import WebKit
@testable import PiKit

@Suite struct HostBridgeTests {
	let pi = URL(string: "http://127.0.0.1:8789")!

	@Test func acceptsOnlyTheMainFrameOnThePisOrigin() {
		#expect(HostBridge.accepts(isMainFrame: true, scheme: "http", host: "127.0.0.1", port: 8789, from: pi))
		#expect(!HostBridge.accepts(isMainFrame: false, scheme: "http", host: "127.0.0.1", port: 8789, from: pi))
		#expect(!HostBridge.accepts(isMainFrame: true, scheme: "http", host: "127.0.0.1", port: 8790, from: pi))
		#expect(!HostBridge.accepts(isMainFrame: true, scheme: "http", host: "localhost", port: 8789, from: pi))
		#expect(!HostBridge.accepts(isMainFrame: true, scheme: "https", host: "127.0.0.1", port: 8789, from: pi))
		#expect(!HostBridge.accepts(isMainFrame: true, scheme: "http", host: "127.0.0.1", port: 8789, from: nil))
		// WebKit gives the scheme's default port as 0.
		let onDefault = URL(string: "http://127.0.0.1")!
		#expect(HostBridge.accepts(isMainFrame: true, scheme: "http", host: "127.0.0.1", port: 0, from: onDefault))
		#expect(HostBridge.accepts(isMainFrame: true, scheme: "http", host: "127.0.0.1", port: 0, from: URL(string: "http://127.0.0.1:80")!))
		#expect(!HostBridge.accepts(isMainFrame: true, scheme: "http", host: "127.0.0.1", port: 0, from: pi))
	}

	@Test func readsThePagesMessages() {
		#expect(PageMessage(body: ["kind": "hello", "version": 1]) == .hello(version: 1))
		#expect(PageMessage(body: ["kind": "bye", "version": 1]) == .bye)
		#expect(PageMessage(body: ["kind": "ready", "version": 1, "sequence": 7]) == .ready(sequence: 7))
		#expect(PageMessage(body: ["kind": "ready", "version": 1, "sequence": (1 << 53) - 1]) == .ready(sequence: (1 << 53) - 1))
		let answer: [String: Any] = [
			"kind": "pointer", "version": 1, "sequence": 7, "ask": 12, "control": ["x": 1000, "y": 4, "width": 120.5, "height": 24],
		]
		#expect(PageMessage(body: answer) == .pointer(sequence: 7, ask: 12, control: CGRect(x: 1000, y: 4, width: 120.5, height: 24)))
		#expect(PageMessage(body: answer.merging(["control": NSNull()]) { $1 }) == .pointer(sequence: 7, ask: 12, control: nil))
		// Another version: only hello, whatever else it holds (its shape is that version's).
		#expect(PageMessage(body: ["kind": "hello", "version": 2, "more": true]) == .hello(version: 2))
	}

	@Test func dropsAnythingElse() {
		let rect: [String: Any] = ["x": 1, "y": 2, "width": 3, "height": 4]
		let ready: [String: Any] = ["kind": "ready", "version": 1, "sequence": 1]
		let answer: [String: Any] = ["kind": "pointer", "version": 1, "sequence": 1, "ask": 1, "control": rect]
		let dropped: [Any] = [
			"ready",
			["kind": "navigate"],
			["kind": "ready"],
			ready.filter { $0.key != "version" },
			ready.filter { $0.key != "sequence" },
			ready.merging(["sequence": -1]) { $1 },
			ready.merging(["sequence": 1.5]) { $1 },
			ready.merging(["sequence": "1"]) { $1 },
			ready.merging(["sequence": true]) { $1 },
			ready.merging(["sequence": 1 << 53]) { $1 },
			ready.merging(["version": true]) { $1 },
			answer.filter { $0.key != "ask" },
			answer.filter { $0.key != "control" },
			answer.merging(["ask": NSNull()]) { $1 },
			answer.merging(["ask": -1]) { $1 },
			answer.merging(["ask": 1.5]) { $1 },
			answer.merging(["ask": true]) { $1 },
			answer.merging(["at": ["x": 1, "y": 2]]) { $1 },
			answer.merging(["control": rect.merging(["x": "1"]) { $1 }]) { $1 },
			answer.merging(["control": rect.merging(["x": -1]) { $1 }]) { $1 },
			answer.merging(["control": rect.merging(["width": 1e9]) { $1 }]) { $1 },
			answer.merging(["control": rect.merging(["height": true]) { $1 }]) { $1 },
			answer.merging(["control": rect.filter { $0.key != "y" }]) { $1 },
			answer.merging(["control": [rect]]) { $1 },
			answer.merging(["sequence": -1]) { $1 },
			["kind": "hello"],
			["kind": "hello", "version": true],
			["kind": "hello", "version": "1"],
			["kind": "hello", "version": 1.5],
			["kind": "bye"],
			["kind": "bye", "version": 1, "sequence": 1],
			// Another version: anything but hello.
			ready.merging(["version": 2]) { $1 },
			["kind": "bye", "version": 2],
			answer.merging(["version": 2]) { $1 },
			["kind": "navigate", "version": 2],
			// Closed objects, as the bridge's: no field it does not name.
			ready.merging(["extra": true]) { $1 },
			["kind": "hello", "version": 1, "extra": true],
			answer.merging(["extra": true]) { $1 },
			answer.merging(["control": rect.merging(["z": 1]) { $1 }]) { $1 },
		]
		for body in dropped { #expect(PageMessage(body: body) == nil, "\(body)") }
	}

	@Test @MainActor func replacesItsUserScriptInItsPlaceAndKeepsTheOthers() {
		// Opus, review round 1; its place: Astra, review round 2 (a script after it reads `window.piHost`).
		var configuration = WebPage.Configuration()
		let before = WKUserScript(source: "window.before = true;", injectionTime: .atDocumentStart, forMainFrameOnly: true)
		configuration.userContentController.addUserScript(before)
		let bridge = HostBridge(configuration: &configuration)
		var areas = SafeAreas()
		bridge.update(areas)
		let after = WKUserScript(source: "window.after = window.piHost;", injectionTime: .atDocumentStart, forMainFrameOnly: true)
		configuration.userContentController.addUserScript(after)
		areas.insets.top = 32
		bridge.update(areas)
		let scripts = configuration.userContentController.userScripts
		#expect(scripts.count == 3)
		#expect(scripts.first === before)
		#expect(scripts.last === after)
		// The latest values' (JSONEncoder orders the keys differently each time).
		#expect(scripts[1].source.hasPrefix("window.piHost = ") && scripts[1].source.contains(#""top":32"#))
	}

	@Test @MainActor func aShowLeavesItsUserScriptAsItIs() throws {
		// Its values are unchanged (astra, review round 3).
		var configuration = WebPage.Configuration()
		let bridge = HostBridge(configuration: &configuration)
		bridge.update(SafeAreas())
		let script = try #require(configuration.userContentController.userScripts.first)
		#expect(bridge.show() != nil)
		#expect(configuration.userContentController.userScripts.map(ObjectIdentifier.init) == [ObjectIdentifier(script)])
	}
}
