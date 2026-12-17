// The window's page of a Pi (PiPage.swift) in a real window showing a stand-in Pi (the test answers for the page's
// bridge: `ready`, so nothing waits for WebKit to paint), through the app's dispatch: the page is an accessibility
// target while it is shown, and not while the cover is up (a `hello` in another version), as it is no target for the
// pointer then; once it is shown again, it is one again. No key down, modifier or key release made while the page is
// covered reaches it, also after it focused a field and with another web view (another data store's, as a docked Web
// Inspector's) first in the window; the keys before and after do. The cover (WindowCover.swift) is drawn in the page's
// light or dark preference. Each page is given its Pi through a directory of its own, listing the stand-in Pi, not
// through anything the process shares (two tests setting a user default at once would overwrite each other's); in
// `OnScreen`, as the real windows take the keyboard and the accessibility client's attention. A page passes the
// directory's refreshPis on to its model, which asks it when the page's Pi does not answer. Only the default Pi's page
// gets the app's start.

import AppKit
import Foundation
import SwiftUI
import Testing
import WebKit

@testable import PiKit

@Suite @MainActor struct PiPageStartTests {
	@Test func aNamedPisPageGetsNoStartTheDefaultPisGetsTheApps() throws {
		// The app starts only the default Pi.
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		let localPi = LocalPi(dataDirectory: folder, payload: nil, copies: RuntimeCopies(root: folder))
		#expect(PiPage.start(of: .defaultPi, localPi) === localPi)
		#expect(PiPage.start(of: .local(name: "dev"), localPi) == nil)
		#expect(PiPage.start(of: .defaultPi, nil) == nil)
	}
}

extension OnScreen {
	@Suite @MainActor struct PiPageTests {
		init() {
			_ = NSApplication.shared
		}

		/// A `PiPage` in a real window, showing a stand-in Pi until `body` returns, its page's document committed;
		/// `body` gets the window, its hosting view and the page's web view.
		///
		/// Then the Pi's data store is removed.
		private func showing(_ body: @MainActor (NSWindow, NSView, WKWebView) async throws -> Void) async throws {
			let pi = try TestPi()
			defer { pi.close() }
			var failure: (any Error)?
			do { try await inWindow(pi, body) } catch { failure = error }
			try await pi.removeStore()
			if let failure { throw failure }
		}

		private func inWindow(
			_ pi: TestPi, _ body: @MainActor (NSWindow, NSView, WKWebView) async throws -> Void
		) async throws {
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
				backing: .buffered, defer: false)
			window.isReleasedWhenClosed = false
			let directory = PiDirectory(sources: [
				StandInSource(
					.loaded([
						Pi(
							id: .local(name: "test"), name: "test", state: .running,
							routes: [.socket(dataDirectory: pi.dataDirectory)])
					]))
			])
			let host = NSHostingView(
				rootView: PiPage(
					pi: .local(name: "test"), route: .constant(nil), windowPage: WindowPage()
				).environment(
					directory))
			window.contentView = host
			window.orderBack(nil)
			defer {
				window.contentView = nil
				window.close()
			}
			try await until("the page's web view is in the window") { host.anyWebView != nil }
			let page = try #require(host.anyWebView)
			try await until("the page shown") {
				// Its document says `ready` to whatever the app said last, as a page's bridge does.
				if page.url?.port == pi.port { _ = try await page.evaluateJavaScript(ready) }
				return hit(host, page)
			}
			try await body(window, host, page)
		}

		/// Whether the view of `host` under a point of the page is the one of `page`: the page is shown, not covered.
		private func hit(_ host: NSView, _ page: WKWebView) -> Bool {
			guard let hit = host.hitTest(CGPoint(x: 100, y: 100)) else { return false }
			return hit === page || hit.isDescendant(of: page)
		}

		/// A `hello` in another version: the cover comes up.
		private let otherVersion =
			"window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 2 }); true;"

		/// The page says `ready` with the largest number there is: it counts for any `hello` the window waits for.
		private let ready =
			"window.webkit.messageHandlers.piHost.postMessage("
			+ "{ kind: 'ready', version: 1, sequence: \(Self.readyForAny) }); true;"

		/// A `hello` in the app's version: the app answers it, and the page says `ready` to that.
		private let appsVersion =
			"window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 1, appearance: 'system' });"
			+ "window.webkit.messageHandlers.piHost.postMessage({ kind: 'ready', version: 1, sequence: \(Self.readyForAny) });"
			+ "true;"

		/// The largest number there is: a `ready` with it counts for any `hello` the window waits for.
		private static let readyForAny = (1 << 53) - 1

		@Test func aCoveredPageLeavesTheAccessibilityTreeUntilShownAgain() async throws {
			// Astra, review round 19: a screen reader was offered a document the window did not show.
			// AppKit builds the tree a screen reader reads only with AXEnhancedUserInterface on (without it this test
			// fails, measured). The attribute is no public one: the NSAccessibility protocol has no setter for it, and
			// the AXUIElement API answers kAXErrorNotImplemented for one's own process (measured), so the deprecated
			// attribute calls stay, with their warnings.
			let enhanced = NSAccessibility.Attribute(rawValue: "AXEnhancedUserInterface")
			let before = NSApp.accessibilityAttributeValue(enhanced)
			NSApp.accessibilitySetValue(NSNumber(value: true), forAttribute: enhanced)
			defer { NSApp.accessibilitySetValue(before ?? NSNumber(value: false), forAttribute: enhanced) }
			// The window's accessibility children, asked as an accessibility client does (no screen reader, no other
			// process).
			try await showing { _, host, page in
				@MainActor func accessible() -> Bool {
					host.accessibilityChildren()?.contains { ($0 as AnyObject) === page } == true
				}
				_ = try await page.evaluateJavaScript("document.body.innerHTML = '<button>Send</button>'; true;")
				try await until("shown and accessible") { hit(host, page) && accessible() }
				_ = try await page.evaluateJavaScript(otherVersion)
				try await until("covered") { !hit(host, page) }
				#expect(!accessible())
				_ = try await page.evaluateJavaScript(appsVersion)
				try await until("shown and accessible again") { hit(host, page) && accessible() }
			}
		}

		@Test func nothingTypedWhileThePageIsCoveredReachesIt() async throws {
			// Astra, review rounds 16 and 17: the page had recorded `abc`, and, focusing a field while covered, a
			// modifier and a key's release too.
			// Types `a`; covers the page, types `b`, has the page focus its field again, types `b`, presses and
			// releases Shift and releases `a`; shows it again and types `c`.
			try await showing { window, host, page in
				// Another web view first in the window, of the default data store (Opus and Astra, review round 20: the
				// model's choice of the page's web view by its store was not pinned).
				let other = WKWebView(frame: CGRect(x: 0, y: 0, width: 10, height: 10))
				host.addSubview(other, positioned: .below, relativeTo: nil)
				try #require(host.anyWebView === other)
				@MainActor func type(
					_ key: String, code: UInt16, kind: NSEvent.EventType = .keyDown, flags: NSEvent.ModifierFlags = []
				) throws {
					NSApp.sendEvent(
						try #require(
							NSEvent.keyEvent(
								with: kind, location: .zero, modifierFlags: flags,
								timestamp: ProcessInfo.processInfo.systemUptime,
								windowNumber: window.windowNumber, context: nil, characters: key,
								charactersIgnoringModifiers: key,
								isARepeat: false, keyCode: code)))
				}
				window.makeKey()
				_ = try await page.evaluateJavaScript(
					"""
					document.body.innerHTML = '<input id="field">';
					document.getElementById('field').focus();
					window.typed = '';
					document.addEventListener('keydown', (event) => { window.typed += event.key; });
					document.addEventListener('keyup', (event) => { window.typed += '[' + event.key + ']'; });
					true;
					""")
				try await until("the page shown") { hit(host, page) }
				try #require(window.makeFirstResponder(page))
				try type("a", code: 0)
				try await until("a typed") {
					try await page.evaluateJavaScript("window.typed === 'a'") as? Bool == true
				}
				_ = try await page.evaluateJavaScript(otherVersion)
				try await until("the page covered") { !hit(host, page) }
				try type("b", code: 11)
				_ = try await page.evaluateJavaScript("field.blur(); field.focus(); true;")
				try type("b", code: 11)
				try type("", code: 56, kind: .flagsChanged, flags: [.shift])
				try type("", code: 56, kind: .flagsChanged)
				try type("a", code: 0, kind: .keyUp)
				_ = try await page.evaluateJavaScript(appsVersion)
				try await until("the page shown again") { hit(host, page) }
				try type("c", code: 8)
				try await until("c typed") {
					try await page.evaluateJavaScript("window.typed.includes('c')") as? Bool == true
				}
				#expect(try await page.evaluateJavaScript("window.typed") as? String == "ac")
			}
		}

		@Test func theCoverIsDrawnInThePagesPreference() async throws {
			// Opus and Astra, review round 29: the test before checked the window's appearance, not the cover drawn.
			try await showing { _, host, page in
				_ = try await page.evaluateJavaScript(otherVersion)
				try await until("the cover is up") { !hit(host, page) }
				/// The red of the cover's colour, drawn into a bitmap (no screen capture).
				@MainActor func red() throws -> CGFloat {
					let rect = NSRect(x: 100, y: 150, width: 8, height: 8)
					host.layoutSubtreeIfNeeded()
					let image = try #require(host.bitmapImageRepForCachingDisplay(in: rect))
					host.cacheDisplay(in: rect, to: image)
					return try #require(image.colorAt(x: 2, y: 2)?.usingColorSpace(.sRGB)).redComponent
				}
				// `piPageBackground`'s light and dark.
				for (preference, expected) in [("light", 0.9717), ("dark", 0.087)] {
					_ = try await page.evaluateJavaScript(
						"window.webkit.messageHandlers.piHost.postMessage("
							+ "{ kind: 'appearance', version: 1, preference: '\(preference)' }); true;"
					)
					try await until("the cover drawn \(preference)") { abs(try red() - expected) < 0.04 }
				}
			}
		}

		@Test func aPageAsksTheDirectoryThroughItsModelWhenItsPiDoesNotAnswer() async throws {
			// That it asks once per wait is PageModelTests'.
			let folder = try temporaryDirectory()
			defer { try? FileManager.default.removeItem(at: folder) }
			let source = StandInSource(
				.loaded([
					Pi(
						id: .local(name: "silent"), name: "silent", state: .running,
						routes: [.socket(dataDirectory: folder)])
				]))
			let directory = PiDirectory(sources: [source])
			directory.launched()
			try await until("the directory ready") { directory.machine.phase == .ready && source.ended == 1 }
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
				backing: .buffered, defer: false)
			window.isReleasedWhenClosed = false
			window.contentView = NSHostingView(
				rootView: PiPage(
					pi: .local(name: "silent"), route: .constant(nil), windowPage: WindowPage()
				)
				.environment(directory)
				.environment(\.refreshPis, RefreshPisAction(directory: directory)))
			window.orderBack(nil)
			defer {
				window.contentView = nil
				window.close()
			}
			try await until("the directory asked") { source.ended == 2 }
		}
	}
}
