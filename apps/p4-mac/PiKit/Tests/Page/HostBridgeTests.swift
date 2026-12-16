// The host bridge's WebKit side (HostBridge.swift): which frames it hears, and the app's message run in the page.
// Origins: OriginTests.swift; the outbox: BridgeOutboxTests.swift; the wire format: HostBridgeWireTests.swift.

import Foundation
import Testing
import WebKit

@testable import PiKit

@Suite(.timeLimit(.minutes(1)), .app) struct HostBridgeTests {
	let pi = Origin(URL(string: "http://127.0.0.1:8789")!)

	@Test func acceptsOnlyTheMainFrameOnThePisOrigin() {
		let frame = Origin(scheme: "http", host: "127.0.0.1", port: 8789)
		#expect(HostBridge.accepts(isMainFrame: true, origin: frame, from: pi))
		#expect(!HostBridge.accepts(isMainFrame: false, origin: frame, from: pi))
		#expect(!HostBridge.accepts(isMainFrame: true, origin: frame, from: nil))
		#expect(
			!HostBridge.accepts(isMainFrame: true, origin: nil, from: nil), "an opaque frame, before the app connected")
	}

	@Test(arguments: [("http", "127.0.0.1", 8790), ("http", "localhost", 8789), ("https", "127.0.0.1", 8789)])
	func `a main frame on another port, host or scheme is refused`(scheme: String, host: String, port: Int) {
		#expect(
			!HostBridge.accepts(isMainFrame: true, origin: Origin(scheme: scheme, host: host, port: port), from: pi))
	}

	@Test @MainActor func aPageOnThePisOriginInAnySpellingIsHeardAndAnswered() async throws {
		// Against WebKit's own frame origins and `location.origin`, both ways.
		let spellings = [
			"http://127.0.0.1:8080", "https://Pi.Example:443", "http://[::1]:8080",
			"https://[2001:0db8:0:0:0:0:0:1]:8443/",
			"http://127.1:8080", "http://127.0.0.1.:8080", "http://[::ffff:192.0.2.128]:8080", "https://pi+dev.example",
			"https://bücher.example",
		]
		for spelling in spellings {
			var configuration = WebPage.Configuration()
			configuration.websiteDataStore = .nonPersistent()
			let bridge = HostBridge(configuration: &configuration)
			let page = WebPage(configuration: configuration)
			let origin = try #require(URL(string: spelling))
			bridge.outbox.page = page
			bridge.outbox.origin = Origin(origin)
			var heard: PageMessage?
			bridge.onMessage = { heard = $0 }
			for try await _ in page.load(simulatedRequest: URLRequest(url: origin), responseHTML: "<title>Pi</title>") {
			}
			_ = try await page.callJavaScript(
				"""
				window.answered = false;
				addEventListener('pi-host', (event) => { if (event.detail.kind === 'hello') window.answered = true });
				window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 1, appearance: 'light' });
				""")
			try await until("the page's hello heard: \(spelling)") { heard == .hello(.light) }
			bridge.outbox.update(SafeAreas())
			_ = bridge.outbox.sendHello()
			try await until("the app's hello answered: \(spelling)") {
				try await page.callJavaScript("return window.answered") as? Bool == true
			}
		}
	}

	@Test @MainActor func `the page runs the app's message on the Pi's origin only, and a script it broke throws`()
		async throws
	{
		let url = try #require(URL(string: "http://127.0.0.1:8789"))
		let origin = try #require(Origin(url))
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = .nonPersistent()
		let page = WebPage(configuration: configuration)
		for try await _ in page.load(simulatedRequest: URLRequest(url: url), responseHTML: "<title>Pi</title>") {}
		_ = try await page.callJavaScript("window.seen = []; addEventListener('pi-host', (e) => seen.push(e.detail))")
		let seen = { try await page.callJavaScript("return seen") as? [NSDictionary] }
		let message = HostMessage.pointer(ask: 7, at: CGPoint(x: 10.5, y: 8))
		let sent = try #require(try JSONSerialization.jsonObject(with: Data(message.json.utf8)) as? NSDictionary)
		// The event is dispatched as the script runs: the page has it once the script returned.
		try await page.runScript(message, origin: origin)
		#expect(try await seen() == [sent])
		let elsewhere = try #require(Origin(scheme: "http", host: "127.0.0.1", port: 8790))
		try await page.runScript(.pointer(ask: 8, at: nil), origin: elsewhere)
		#expect(try await seen() == [sent], "not for a document on another origin")
		_ = try await page.callJavaScript("JSON.parse = () => { throw new Error('broken') }")
		await #expect(throws: (any Error).self) { try await page.runScript(.pointer(ask: 9, at: nil), origin: origin) }
	}
}
