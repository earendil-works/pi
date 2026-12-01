// The window's content (PiWindow.swift) in a real window showing a stand-in Pi: the page is an accessibility target
// while it is shown, and not while the cover is up (a `hello` in another version), as it is no target for the pointer
// then; once it is shown again, it is one again.
import AppKit
import Foundation
import SwiftUI
import Testing
import WebKit
@testable import PiKit

@Suite(.serialized) @MainActor struct PiWindowTests {
	@Test func aCoveredPageLeavesTheAccessibilityTreeUntilShownAgain() async throws {
		// Astra, review round 19: a screen reader was offered a document the window did not show.
		_ = NSApplication.shared
		let pi = try TestPi()
		defer { pi.close() }
		var failure: (any Error)?
		do { try await coverAndShow(pi) } catch { failure = error }
		try await pi.removeStore()
		if let failure { throw failure }
	}

	/// Shows `pi`'s page with a button in a `PiWindow`, covers it, shows it again, asking the window's accessibility
	/// children each time, as an accessibility client does (no screen reader, no other process).
	private func coverAndShow(_ pi: TestPi) async throws {
		let enhanced = NSAccessibility.Attribute(rawValue: "AXEnhancedUserInterface")
		let before = NSApp.accessibilityAttributeValue(enhanced)
		NSApp.accessibilitySetValue(NSNumber(value: true), forAttribute: enhanced)
		defer { NSApp.accessibilitySetValue(before ?? NSNumber(value: false), forAttribute: enhanced) }
		let defaults = UserDefaults.standard
		let previous = defaults.volatileDomain(forName: UserDefaults.argumentDomain)
		defaults.setVolatileDomain(
			previous.merging(["PiDataDirectory": pi.dataDirectory.path]) { $1 }, forName: UserDefaults.argumentDomain)
		defer { defaults.setVolatileDomain(previous, forName: UserDefaults.argumentDomain) }
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
			backing: .buffered, defer: false)
		window.isReleasedWhenClosed = false
		let host = NSHostingView(rootView: PiWindow())
		window.contentView = host
		window.orderBack(nil)
		defer {
			window.contentView = nil
			window.close()
		}
		try await until("the page's document committed") {
			guard let page = host.anyWebView, page.url?.port == pi.port else { return false }
			let script = "document.getElementById('root') !== null && window.piHost.sequence > 0"
			return (try? await page.evaluateJavaScript(script) as? Bool) == true
		}
		let page = try #require(host.anyWebView)
		func accessible() -> Bool { host.accessibilityChildren()?.contains { ($0 as AnyObject) === page } == true }
		func hit() -> Bool {
			guard let hit = host.hitTest(CGPoint(x: 100, y: 100)) else { return false }
			return hit === page || hit.isDescendant(of: page)
		}
		let ready = "window.webkit.messageHandlers.piHost.postMessage({ kind: 'ready', version: 1, sequence: window.piHost.sequence }); true;"
		_ = try await page.evaluateJavaScript("document.body.innerHTML = '<button>Send</button>';" + ready)
		try await until("shown and accessible") { hit() && accessible() }
		_ = try await page.evaluateJavaScript("window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 2 }); true;")
		try await until("covered") { !hit() }
		#expect(!accessible())
		_ = try await page.evaluateJavaScript(
			"window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 1 });" + ready)
		try await until("shown and accessible again") { hit() && accessible() }
	}

	/// Waits up to 10 s until `done` holds.
	private func until(_ what: Comment, _ done: () async throws -> Bool) async throws {
		let deadline = ContinuousClock.now + .seconds(10)
		while try await !done() {
			try #require(ContinuousClock.now < deadline, what)
			try await Task.sleep(for: .milliseconds(10))
		}
	}
}
