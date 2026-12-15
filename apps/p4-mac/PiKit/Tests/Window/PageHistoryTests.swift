// The person's ways through the page's history (PageHistory.swift). Where Back and Forward may go: a page of the Pi on
// its origin now; not the sign-in's document, another origin's page (a Pi started again on another port), nor an
// `about:` page. The keys and the mouse's side buttons: over the window ⇧⌘H, ⌘[ and ⌘] are taken before the page,
// other keys pass on; over the window, or its full-screen bar, the fourth button goes Back and the fifth Forward on the
// press, both press and release taken from the page; the middle button and a side button over another window pass on;
// once stopped, nothing is taken. Where the window's model goes, and when, is PiWindowModelTests'; the
// bar and the History menu as a person uses them, HistoryUITests'.

import AppKit
import Foundation
import Testing

@testable import PiKit

@Suite struct PageHistoryTests {
	private let origin = URL(string: "http://127.0.0.1:8789")!

	@Test func `a page of the Pi on its origin is a page to go to`() {
		#expect(PageHistory.isPage(URL(string: "http://127.0.0.1:8789/w/a?tab=2")!, of: origin))
		#expect(PageHistory.isPage(URL(string: "http://127.0.0.1:8789/")!, of: origin))
	}

	@Test func `the sign-in's document is none to go to`() {
		#expect(!PageHistory.isPage(URL(string: "http://127.0.0.1:8789/_p4/signed-in")!, of: origin))
	}

	@Test func `another origin's page and an about page are no step`() {
		#expect(!PageHistory.isPage(URL(string: "http://127.0.0.1:9001/w/a")!, of: origin))
		#expect(!PageHistory.isPage(URL(string: "about:blank")!, of: origin))
	}
}

extension OnScreen {
	@Suite @MainActor struct HistoryShortcutsTests {
		/// A press (`down`) or release of the mouse's button numbered `button` over `window`.
		///
		/// AppKit makes mouse events of a window with no button number, Core Graphics of a button with no window: the
		/// window's event, its button set through Core Graphics.
		private func event(_ button: Int, down: Bool, over window: NSWindow) throws -> NSEvent {
			let plain = try #require(
				NSEvent.mouseEvent(
					with: down ? .otherMouseDown : .otherMouseUp, location: .zero, modifierFlags: [], timestamp: 0,
					windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
			let cg = try #require(plain.cgEvent)
			cg.setIntegerValueField(.mouseEventButtonNumber, value: Int64(button))
			let event = try #require(NSEvent(cgEvent: cg))
			try #require(event.buttonNumber == button && event.windowNumber == window.windowNumber)
			return event
		}

		/// A window on screen, out of the way.
		private func window() -> NSWindow {
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 200, height: 100), styleMask: [.titled], backing: .buffered,
				defer: false)
			window.isReleasedWhenClosed = false
			window.orderBack(nil)
			return window
		}

		@Test func `the side buttons over the window go Back and Forward on the press, taken from the page`() throws {
			_ = NSApplication.shared
			let window = window()
			defer { window.orderOut(nil) }
			var went: [HistoryShortcuts.Move] = []
			let buttons = HistoryShortcuts(window: window) { went.append($0) }
			defer { buttons.stop() }
			var passed: [Int] = []
			for button in [3, 4, 2] {
				for down in [true, false] {
					let event = try event(button, down: down, over: window)
					if buttons.handle(event) != nil { passed.append(button) }
				}
			}
			#expect(went == [.back, .forward])
			#expect(passed == [2, 2], "only the middle button's press and release reach the page")
			// The app's dispatch shows them to it.
			NSApp.sendEvent(try event(3, down: true, over: window))
			#expect(went == [.back, .forward, .back])
		}

		/// A window whose window buttons are in the window of `bar`, as in full screen.
		private final class FullScreenWindow: NSWindow {
			var barButton: NSButton?
			override func standardWindowButton(_ type: NSWindow.ButtonType) -> NSButton? {
				barButton ?? super.standardWindowButton(type)
			}
		}

		/// A key down of `characters` with `modifiers` over `window`.
		private func key(_ characters: String, _ modifiers: NSEvent.ModifierFlags, over window: NSWindow) throws
			-> NSEvent
		{
			try #require(
				NSEvent.keyEvent(
					with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0,
					windowNumber: window.windowNumber, context: nil, characters: characters,
					charactersIgnoringModifiers: characters, isARepeat: false, keyCode: 0))
		}

		@Test func `the History menu's keys over the window are taken before the page, other keys pass on`() throws {
			_ = NSApplication.shared
			let window = window()
			defer { window.orderOut(nil) }
			var went: [HistoryShortcuts.Move] = []
			let shortcuts = HistoryShortcuts(window: window) { went.append($0) }
			defer { shortcuts.stop() }
			for (characters, modifiers) in [("H", [.command, .shift]), ("[", .command), ("]", .command)]
				as [(String, NSEvent.ModifierFlags)]
			{
				#expect(shortcuts.handle(try key(characters, modifiers, over: window)) == nil, "\(characters)")
			}
			#expect(went == [.home, .back, .forward])
			for (characters, modifiers) in [("[", []), ("[", [.command, .option]), ("h", .command), ("c", .command)]
				as [(String, NSEvent.ModifierFlags)]
			{
				let event = try key(characters, modifiers, over: window)
				#expect(shortcuts.handle(event) === event, "\(characters) \(modifiers.rawValue)")
			}
			#expect(went == [.home, .back, .forward])
		}

		@Test func `a side button over the window's full-screen bar goes too`() throws {
			_ = NSApplication.shared
			let window = FullScreenWindow(
				contentRect: CGRect(x: 0, y: 0, width: 200, height: 100), styleMask: [.titled], backing: .buffered,
				defer: false)
			window.isReleasedWhenClosed = false
			let bar = self.window()
			defer {
				window.orderOut(nil)
				bar.orderOut(nil)
			}
			let button = NSButton(frame: CGRect(x: 8, y: 8, width: 14, height: 14))
			try #require(bar.contentView).addSubview(button)
			window.barButton = button
			var went: [HistoryShortcuts.Move] = []
			let buttons = HistoryShortcuts(window: window) { went.append($0) }
			defer { buttons.stop() }
			#expect(buttons.handle(try event(4, down: true, over: bar)) == nil)
			#expect(went == [.forward])
		}

		@Test func `a side button over another window, or once stopped, passes on`() throws {
			_ = NSApplication.shared
			let window = window()
			let other = self.window()
			defer {
				window.orderOut(nil)
				other.orderOut(nil)
			}
			var went: [HistoryShortcuts.Move] = []
			let buttons = HistoryShortcuts(window: window) { went.append($0) }
			let elsewhere = try event(3, down: true, over: other)
			#expect(buttons.handle(elsewhere) === elsewhere)
			buttons.stop()
			NSApp.sendEvent(try event(3, down: true, over: window))
			#expect(went.isEmpty)
		}
	}
}
