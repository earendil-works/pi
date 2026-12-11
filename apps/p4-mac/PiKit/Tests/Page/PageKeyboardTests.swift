// The keyboard while the page is covered (PageKeyboard.swift): as the cover comes up it takes the keyboard from the web
// view (the page's, not another one such as a docked Web Inspector's), also one that had it as the window was attached,
// and takes its keys with no beep; its responder is no key view; the web view becoming the first responder again while
// covered (the page focusing a field) gives it back to the cover; shown again, the web view gets it back only if the
// cover took it and still holds it (focus moved elsewhere meanwhile stays there). In the real window: PiWindowTests.

import AppKit
import Foundation
import Testing
import WebKit

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct PageKeyboardTests {
		/// A window that counts the keys no responder took (each one a beep).
		private final class CountingWindow: NSWindow {
			var unanswered = 0
			override func noResponder(for eventSelector: Selector) {
				unanswered += 1
				super.noResponder(for: eventSelector)
			}
		}

		/// A window holding a web view and a button, and the keyboard held from the page while covered; shown first
		/// unless `covered`, with the page's web view first responder before then if `focused`.
		private func keyboard(
			covered: Bool = false, focused: Bool = false,
			_ body: (PageKeyboard, CountingWindow, WKWebView, NSButton) throws -> Void
		) rethrows {
			_ = NSApplication.shared
			let window = CountingWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
				defer: false)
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

		/// Whether the keyboard of `window` is in `page`.
		private func inPage(_ window: NSWindow, _ page: WKWebView) -> Bool {
			guard let responder = window.firstResponder as? NSView else { return false }
			return responder === page || responder.isDescendant(of: page)
		}

		@Test func theCoverTakesTheKeyboardAndItsKeysSilentlyAndGivesItBackOnceShown() throws {
			// Astra, review rounds 16 and 17: a covered page kept the keyboard, or got it back; Opus, review round 17:
			// with no responder each key beeped.
			try keyboard { keyboard, window, page, _ in
				window.makeFirstResponder(page)
				keyboard.follow(shown: false)
				#expect(!inPage(window, page))
				#expect(window.firstResponder !== window, "a responder of the cover's has it")
				window.sendEvent(
					try #require(
						NSEvent.keyEvent(
							with: .keyDown, location: .zero, modifierFlags: [], timestamp: 1,
							windowNumber: window.windowNumber,
							context: nil, characters: "b", charactersIgnoringModifiers: "b", isARepeat: false,
							keyCode: 11)))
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

		@Test func theCoversResponderIsNoKeyView() throws {
			// Opus and Astra, review round 18: in the recalculated loop it took a shown page's keys after Tab.
			try keyboard { _, window, page, button in
				window.autorecalculatesKeyViewLoop = true
				window.recalculateKeyViewLoop()
				var seen: [NSView] = []
				var view: NSView? = page
				while let next = view?.nextValidKeyView, !seen.contains(where: { $0 === next }) {
					seen.append(next)
					view = next
				}
				// The window's own views only: the web views and the button (Opus, review round 20: not any view
				// holding a web view, as the content view).
				let inspector = try #require(window.contentView?.webView { $0 !== page })
				let own = { (view: NSView) in
					view === button || [page, inspector].contains { view === $0 || view.isDescendant(of: $0) }
				}
				#expect(seen.allSatisfy(own), "\(seen)")
				window.makeFirstResponder(page)
				window.selectKeyView(following: page)
				#expect(
					(window.firstResponder as? NSView).map(own) ?? true, "\(String(describing: window.firstResponder))")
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
	}
}
