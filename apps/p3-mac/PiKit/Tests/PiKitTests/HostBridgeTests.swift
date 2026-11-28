// The app's side of the host bridge (HostBridge.swift): messages are taken only from the main frame on the Pi's own
// origin (its default port as WebKit gives it, 0, included); the page's messages are read as the bridge has them, and
// anything else (an unknown kind, a length that is no number, negative or unbounded, a Bool, too many controls, a field
// the bridge does not name) is dropped.
import Foundation
import Testing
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
		#expect(PageMessage(body: ["kind": "rendered"]) == .rendered)
		let controls: [String: Any] = ["kind": "controls", "controls": [["x": 1000, "y": 4, "width": 120.5, "height": 24]]]
		#expect(PageMessage(body: controls) == .controls([CGRect(x: 1000, y: 4, width: 120.5, height: 24)]))
		#expect(PageMessage(body: ["kind": "controls", "controls": [Any]()]) == .controls([]))
	}

	@Test func dropsAnythingElse() {
		let rect: [String: Any] = ["x": 1, "y": 2, "width": 3, "height": 4]
		let dropped: [Any] = [
			"rendered",
			["kind": "navigate"],
			["kind": "controls"],
			["kind": "controls", "controls": [rect.merging(["x": "1"]) { $1 }]],
			["kind": "controls", "controls": [rect.merging(["x": -1]) { $1 }]],
			["kind": "controls", "controls": [rect.merging(["width": 1e9]) { $1 }]],
			["kind": "controls", "controls": [rect.merging(["height": true]) { $1 }]],
			["kind": "controls", "controls": [rect.filter { $0.key != "y" }]],
			["kind": "controls", "controls": Array(repeating: rect, count: PageMessage.maxControls + 1)],
			["kind": "hello"],
			["kind": "hello", "version": true],
			["kind": "hello", "version": "1"],
			["kind": "hello", "version": 1.5],
			// Closed objects, as the bridge's: no field it does not name.
			["kind": "rendered", "extra": true],
			["kind": "hello", "version": 1, "extra": true],
			["kind": "controls", "controls": [Any](), "extra": true],
			["kind": "controls", "controls": [rect.merging(["z": 1]) { $1 }]],
		]
		for body in dropped { #expect(PageMessage(body: body) == nil, "\(body)") }
	}
}
