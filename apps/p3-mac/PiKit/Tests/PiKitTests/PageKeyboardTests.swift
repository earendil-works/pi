// The keyboard while the page is covered (PageKeyboard.swift): as the cover comes up it takes the keyboard from the web
// view (the page's, not another one such as a docked Web Inspector's), also one that had it as the window was attached,
// and takes its keys with no beep; its responder is no key view; the web view becoming the first responder again while
// covered (the page focusing a field) gives it back to the cover; shown again, the web view gets it back only if the
// cover took it and still holds it (focus moved elsewhere meanwhile stays there). And in the real window, through the
// app's dispatch: no key down, modifier or key release made while the page is covered reaches it, also after it focused
// a field; the keys before and after do.
import AppKit
import Foundation
import SwiftUI
import Testing
import WebKit
@testable import PiKit

@Suite(.serialized) @MainActor struct PageKeyboardTests {
	/// A window that counts the keys no responder took (each one a beep).
	private final class CountingWindow: NSWindow {
		var unanswered = 0
		override func noResponder(for eventSelector: Selector) {
			unanswered += 1
			super.noResponder(for: eventSelector)
		}
	}

	/// A window holding a web view and a button, and the keyboard held from the page while covered; shown first unless
	/// `covered`, with the page's web view first responder before then if `focused`.
	private func keyboard(
		covered: Bool = false, focused: Bool = false,
		_ body: (PageKeyboard, CountingWindow, WKWebView, NSButton) throws -> Void
	) rethrows {
		_ = NSApplication.shared
		let window = CountingWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
		let page = WKWebView(frame: CGRect(x: 0, y: 40, width: 600, height: 360))
		let button = NSButton(frame: CGRect(x: 0, y: 0, width: 80, height: 30))
		// Another web view before the page's, as a docked Web Inspector's (Opus, review round 19).
		let inspector = WKWebView(frame: CGRect(x: 100, y: 0, width: 80, height: 30))
		window.contentView?.addSubview(inspector)
		window.contentView?.addSubview(page)
		window.contentView?.addSubview(button)
		if focused { window.makeFirstResponder(page) }
		let keyboard = PageKeyboard(window: window) { $0 === page }
		defer { keyboard.stop() }
		keyboard.follow(shown: !covered)
		try body(keyboard, window, page, button)
	}

	/// Whether `window`'s keyboard is in `page`.
	private func inPage(_ window: NSWindow, _ page: WKWebView) -> Bool {
		guard let responder = window.firstResponder as? NSView else { return false }
		return responder === page || responder.isDescendant(of: page)
	}

	@Test func theCoverTakesTheKeyboardAndItsKeysSilentlyAndGivesItBackOnceShown() throws {
		// Astra, review rounds 16 and 17: a covered page kept the keyboard, or got it back; Opus, review round 17: with
		// no responder each key beeped.
		try keyboard { keyboard, window, page, _ in
			window.makeFirstResponder(page)
			keyboard.follow(shown: false)
			#expect(!inPage(window, page))
			#expect(window.firstResponder !== window, "a responder of the cover's has it")
			window.sendEvent(try #require(NSEvent.keyEvent(
				with: .keyDown, location: .zero, modifierFlags: [], timestamp: 1, windowNumber: window.windowNumber,
				context: nil, characters: "b", charactersIgnoringModifiers: "b", isARepeat: false, keyCode: 11)))
			#expect(window.unanswered == 0, "no beep")
			// The page focuses a field while covered.
			window.makeFirstResponder(page)
			#expect(!inPage(window, page))
			keyboard.follow(shown: true)
			#expect(inPage(window, page))
		}
	}

	@Test func aPageWhoseWebViewNeverHadTheKeyboardDoesNotGetIt() {
		keyboard { keyboard, window, page, _ in
			keyboard.follow(shown: false)
			keyboard.follow(shown: true)
			#expect(!inPage(window, page))
		}
	}

	@Test func aPageFocusedAsTheWindowIsAttachedCoveredLosesTheKeyboardAtOnce() {
		// Astra, review round 18: the first state applied nothing, and the observer sees only later changes.
		keyboard(covered: true, focused: true) { keyboard, window, page, _ in
			#expect(!inPage(window, page))
			keyboard.follow(shown: true)
			#expect(inPage(window, page))
		}
	}

	@Test func theCoversResponderIsNoKeyView() {
		// Opus and Astra, review round 18: in the recalculated loop it took a shown page's keys after Tab.
		keyboard { _, window, page, button in
			window.autorecalculatesKeyViewLoop = true
			window.recalculateKeyViewLoop()
			var seen: [NSView] = []
			var view: NSView? = page
			while let next = view?.nextValidKeyView, !seen.contains(where: { $0 === next }) {
				seen.append(next)
				view = next
			}
			// The window's own views only: the web views and the button.
			let own = { (view: NSView) in view === button || view.webView { _ in true } != nil || view is WKWebView }
			#expect(seen.allSatisfy(own), "\(seen)")
			window.makeFirstResponder(page)
			window.selectKeyView(following: page)
			#expect((window.firstResponder as? NSView).map(own) ?? true, "\(String(describing: window.firstResponder))")
		}
	}

	@Test func focusMovedElsewhereWhileCoveredStaysThereOnceShown() throws {
		// Astra, review round 17: showing the page took the keyboard back from a native control.
		try keyboard { keyboard, window, page, button in
			window.makeFirstResponder(page)
			keyboard.follow(shown: false)
			try #require(window.makeFirstResponder(button))
			keyboard.follow(shown: true)
			#expect(window.firstResponder === button)
		}
	}

	@Test func nothingTypedWhileThePageIsCoveredReachesIt() async throws {
		// Astra, review rounds 16 and 17, in the real window: the page had recorded `abc`, and, focusing a field while
		// covered, a modifier and a key's release too.
		_ = NSApplication.shared
		let pi = try TestPi()
		defer { pi.close() }
		var failure: (any Error)?
		do { try await typeAcrossTheCover(pi) } catch { failure = error }
		try await pi.removeStore()
		if let failure { throw failure }
	}

	/// Types `a`; covers the page (a `hello` in another version), types `b`, has the page focus its field again, types
	/// `b`, presses and releases Shift and releases `a`; shows it again and types `c`: in a `PiWindow` showing `pi`,
	/// through the app's dispatch.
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
		func type(_ key: String, code: UInt16, kind: NSEvent.EventType = .keyDown, flags: NSEvent.ModifierFlags = []) throws {
			NSApp.sendEvent(try #require(NSEvent.keyEvent(
				with: kind, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime,
				windowNumber: window.windowNumber, context: nil, characters: key, charactersIgnoringModifiers: key,
				isARepeat: false, keyCode: code)))
		}
		func pageHit() -> Bool {
			guard let hit = host.hitTest(CGPoint(x: 100, y: 100)), let page = host.anyWebView else { return false }
			return hit === page || hit.isDescendant(of: page)
		}
		try await until("the page's document committed") {
			guard let page = host.anyWebView, page.url?.port == pi.port else { return false }
			let script = "document.getElementById('root') !== null && window.piHost.sequence > 0"
			return (try? await page.evaluateJavaScript(script) as? Bool) == true
		}
		let page = try #require(host.anyWebView)
		window.makeKey()
		let ready = "window.webkit.messageHandlers.piHost.postMessage({ kind: 'ready', version: 1, sequence: window.piHost.sequence }); true;"
		_ = try await page.evaluateJavaScript("""
			document.body.innerHTML = '<input id="field">';
			document.getElementById('field').focus();
			window.typed = '';
			document.addEventListener('keydown', (event) => { window.typed += event.key; });
			document.addEventListener('keyup', (event) => { window.typed += '[' + event.key + ']'; });
			\(ready)
			""")
		try await until("the page shown") { pageHit() }
		try #require(window.makeFirstResponder(page))
		try type("a", code: 0)
		try await until("a typed") { try await page.evaluateJavaScript("window.typed === 'a'") as? Bool == true }
		_ = try await page.evaluateJavaScript("window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 2 }); true;")
		try await until("the page covered") { !pageHit() }
		try type("b", code: 11)
		_ = try await page.evaluateJavaScript("field.blur(); field.focus(); true;")
		try type("b", code: 11)
		try type("", code: 56, kind: .flagsChanged, flags: [.shift])
		try type("", code: 56, kind: .flagsChanged)
		try type("a", code: 0, kind: .keyUp)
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
