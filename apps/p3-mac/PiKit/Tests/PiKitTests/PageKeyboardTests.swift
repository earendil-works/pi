// The keyboard while the page is covered (PageKeyboard.swift): as the cover comes up the web view gives the keyboard to
// the window; a key while covered takes it from the web view again (Tab moved it there) before it is dispatched; shown
// again, the web view gets it back only if the cover took it. And in the real window: a key typed while the page is
// covered never reaches it, the keys before and after do.
import AppKit
import Foundation
import SwiftUI
import Testing
import WebKit
@testable import PiKit

@Suite(.serialized) @MainActor struct PageKeyboardTests {
	/// A window holding a web view, and the keyboard held from it while covered.
	private func keyboard(_ body: (PageKeyboard, NSWindow, WKWebView) throws -> Void) rethrows {
		_ = NSApplication.shared
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
		let page = WKWebView(frame: window.contentView?.bounds ?? .zero)
		window.contentView?.addSubview(page)
		let keyboard = PageKeyboard(window: window)
		defer { keyboard.stop() }
		keyboard.follow(shown: true)
		try body(keyboard, window, page)
	}

	@Test func theCoverTakesTheKeyboardFromThePageAndGivesItBackOnceShown() throws {
		// Astra, review round 16: a covered page kept the keyboard.
		try keyboard { keyboard, window, page in
			window.makeFirstResponder(page)
			keyboard.follow(shown: false)
			#expect(window.firstResponder === window)
			// Tab moved the keyboard back to the page while covered: the next key takes it away first.
			window.makeFirstResponder(page)
			let key = try #require(NSEvent.keyEvent(
				with: .keyDown, location: .zero, modifierFlags: [], timestamp: 1, windowNumber: window.windowNumber,
				context: nil, characters: "b", charactersIgnoringModifiers: "b", isARepeat: false, keyCode: 11))
			#expect(keyboard.handle(key) != nil)
			#expect(window.firstResponder === window)
			keyboard.follow(shown: true)
			#expect(window.firstResponder === page)
		}
	}

	@Test func aPageTheCoverDidNotTakeTheKeyboardFromDoesNotGetIt() {
		keyboard { keyboard, window, page in
			keyboard.follow(shown: false)
			keyboard.follow(shown: true)
			#expect(window.firstResponder !== page, "a page shown for the first time is not focused")
		}
	}

	@Test func aKeyTypedWhileThePageIsCoveredNeverReachesIt() async throws {
		// Astra, review round 16, in the real window: the page had recorded `abc`.
		_ = NSApplication.shared
		let pi = try TestPi()
		defer { pi.close() }
		let id = piDataStoreID(for: piDataDirectory(pi.dataDirectory))
		try await typeAcrossTheCover(pi)
		// WebKit releases a page's store asynchronously.
		try await until("the test's store removed") {
			do {
				try await WKWebsiteDataStore.remove(forIdentifier: id)
				return true
			} catch let error as NSError where error.domain == "WKWebSiteDataStore" && error.code == 1 {
				return false
			}
		}
	}

	/// Types `a`, `b` while the page is covered (a `hello` in another version), and `c`, in a `PiWindow` showing `pi`.
	private func typeAcrossTheCover(_ pi: TestPi) async throws {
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
		func type(_ key: String, code: UInt16) throws {
			window.sendEvent(try #require(NSEvent.keyEvent(
				with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
				windowNumber: window.windowNumber, context: nil, characters: key, charactersIgnoringModifiers: key,
				isARepeat: false, keyCode: code)))
		}
		func pageHit() -> Bool {
			guard let hit = host.hitTest(CGPoint(x: 100, y: 100)), let page = host.pageView else { return false }
			return hit === page || hit.isDescendant(of: page)
		}
		try await until("the page's document committed") {
			guard let page = host.pageView, page.url?.port == pi.port else { return false }
			let script = "document.getElementById('root') !== null && window.piHost.sequence > 0"
			return (try? await page.evaluateJavaScript(script) as? Bool) == true
		}
		let page = try #require(host.pageView)
		let ready = "window.webkit.messageHandlers.piHost.postMessage({ kind: 'ready', version: 1, sequence: window.piHost.sequence }); true;"
		_ = try await page.evaluateJavaScript("""
			document.body.innerHTML = '<input id="field">';
			document.getElementById('field').focus();
			window.typed = '';
			document.addEventListener('keydown', (event) => { window.typed += event.key; });
			\(ready)
			""")
		try await until("the page shown") { pageHit() }
		try #require(window.makeFirstResponder(page))
		try type("a", code: 0)
		try await until("a typed") { try await page.evaluateJavaScript("window.typed === 'a'") as? Bool == true }
		_ = try await page.evaluateJavaScript("window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 2 }); true;")
		try await until("the page covered") { !pageHit() }
		try type("b", code: 11)
		_ = try await page.evaluateJavaScript(
			"window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 1 });" + ready)
		try await until("the page shown again") { pageHit() }
		try type("c", code: 8)
		try await until("c typed") { try await page.evaluateJavaScript("window.typed.includes('c')") as? Bool == true }
		#expect(try await page.evaluateJavaScript("window.typed") as? String == "ac")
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
