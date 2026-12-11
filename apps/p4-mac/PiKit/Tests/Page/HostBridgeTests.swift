// The host bridge's WebKit side (HostBridge.swift): messages are taken only from the main frame on the Pi's own origin,
// a port WebKit gives as 0 and an origin naming none both being the scheme's default (80 for http, 443 for https:
// ERNDL-1088), compared as the browser serializes origins (Origin.swift); a page on the Pi's origin in any spelling is
// heard and answered; the page runs the app's message as the bridge's script, on the Pi's origin only, and a script
// the page broke throws (the outbox's rules over a stand-in page: BridgeOutboxTests.swift; the wire format:
// HostBridgeWireTests.swift).

import Foundation
import Testing
import WebKit

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct HostBridgeTests {
	let pi = Origin(URL(string: "http://127.0.0.1:8789")!)

	/// Whether a main frame of `scheme`, `host` and `port` (as WebKit gives them) is on the origin of `url`.
	private func accepts(_ scheme: String, _ host: String, _ port: Int, _ url: String) -> Bool {
		HostBridge.accepts(
			isMainFrame: true, origin: Origin(scheme: scheme, host: host, port: port), from: Origin(URL(string: url)!))
	}

	@Test func acceptsOnlyTheMainFrameOnThePisOrigin() {
		#expect(
			HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: false, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8790), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "localhost", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "https", host: "127.0.0.1", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8789), from: nil))
		#expect(
			!HostBridge.accepts(isMainFrame: true, origin: nil, from: nil), "an opaque frame, before the app connected")
	}

	@Test func aMissingPortIsTheSchemesDefaultOnBothSides() {
		// WebKit gives the scheme's default port as 0 (ERNDL-1088: a remote Pi on https has 443, not 80).
		#expect(accepts("http", "pi.example", 0, "http://pi.example"))
		#expect(accepts("http", "pi.example", 80, "http://pi.example"))
		#expect(accepts("http", "pi.example", 0, "http://pi.example:80"))
		#expect(accepts("https", "pi.example", 0, "https://pi.example"))
		#expect(accepts("https", "pi.example", 443, "https://pi.example"))
		#expect(accepts("https", "pi.example", 0, "https://pi.example:443"))
		#expect(!accepts("https", "pi.example", 80, "https://pi.example"))
		#expect(!accepts("https", "pi.example", 0, "https://pi.example:80"))
		#expect(!accepts("http", "pi.example", 0, "http://pi.example:8789"))
	}

	@Test func theFramesOriginAndThePisCompareAsTheBrowserSerializesThem() {
		// Compared serialized, else the frame's own origin is refused for a Pi named in capitals or on IPv6.
		#expect(accepts("https", "pi.example", 0, "https://Pi.Example:443"))
		#expect(accepts("http", "::1", 8080, "http://[::1]:8080"))
		#expect(accepts("http", "[::1]", 8080, "http://[::1]:8080"))
	}

	@Test @MainActor func aPageOnThePisOriginInAnySpellingIsHeardAndAnswered() async throws {
		// Against WebKit's own frame origins and `location.origin`, both ways.
		_ = NSApplication.shared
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
			bridge.origin = origin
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
		_ = NSApplication.shared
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
