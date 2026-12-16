// The app's keys and the mouse's side buttons over a window, taken before its page (PageShortcuts.swift): over the
// window ⇧⌘H, ⌘[, ⌘] and ⌘R are taken before the page, by the characters Command types, other keys pass on (⇧⌘R and ⌥⌘R
// among them), and a held ⌘R's repeats are taken and do nothing; over the window, or its full-screen bar, the fourth
// button goes Back and the fifth Forward on the press, both press and release taken from the page; the middle button
// and a side button over another window pass on; once stopped, nothing is taken. Where the window's model goes, and
// when, is PiWindowModelTests'; the bar, the History menu and View › Reload as a person uses them, HistoryUITests'.

import AppKit
import Foundation
import Testing

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct PageShortcutsTests {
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
			var went: [PageShortcuts.Action] = []
			let buttons = PageShortcuts(window: window) { went.append($0) }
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

		/// A key down with `modifiers` over `window`: `characters` as Command types them, `ignoring` as the layout has
		/// them without modifiers (the same unless given), a held key's repeat if `repeated`.
		private func key(
			_ characters: String, ignoring: String? = nil, _ modifiers: NSEvent.ModifierFlags, repeated: Bool = false,
			over window: NSWindow
		) throws -> NSEvent {
			try #require(
				NSEvent.keyEvent(
					with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0,
					windowNumber: window.windowNumber, context: nil, characters: characters,
					charactersIgnoringModifiers: ignoring ?? characters, isARepeat: repeated, keyCode: 0))
		}

		@Test func `the History and View menus' keys over the window are taken before the page, other keys pass on`()
			throws
		{
			_ = NSApplication.shared
			let window = window()
			defer { window.orderOut(nil) }
			var went: [PageShortcuts.Action] = []
			let shortcuts = PageShortcuts(window: window) { went.append($0) }
			defer { shortcuts.stop() }
			let taken = [
				try key("H", [.command, .shift], over: window), try key("[", .command, over: window),
				try key("]", .command, over: window), try key("r", .command, over: window),
				// A held History key repeats its move.
				try key("[", .command, repeated: true, over: window),
				// A layout that changes its letters with Command (Dvorak – QWERTY ⌘): Command's letter, as the menus'.
				try key("r", ignoring: "p", .command, over: window),
				// A held ⌘R reloads once: its repeats are taken and do nothing.
				try key("r", .command, repeated: true, over: window),
			]
			for event in taken {
				#expect(shortcuts.handle(event) == nil, "\(event)")
			}
			#expect(went == [.home, .back, .forward, .reload, .back, .reload])
			let passed = [
				try key("[", [], over: window), try key("[", [.command, .option], over: window),
				try key("h", .command, over: window), try key("c", .command, over: window),
				try key("R", [.command, .shift], over: window), try key("r", [.command, .option], over: window),
				try key("o", ignoring: "r", .command, over: window),
			]
			for event in passed {
				#expect(shortcuts.handle(event) === event, "\(event)")
			}
			#expect(went == [.home, .back, .forward, .reload, .back, .reload])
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
			var went: [PageShortcuts.Action] = []
			let buttons = PageShortcuts(window: window) { went.append($0) }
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
			var went: [PageShortcuts.Action] = []
			let buttons = PageShortcuts(window: window) { went.append($0) }
			let elsewhere = try event(3, down: true, over: other)
			#expect(buttons.handle(elsewhere) === elsewhere)
			buttons.stop()
			NSApp.sendEvent(try event(3, down: true, over: window))
			#expect(went.isEmpty)
		}
	}
}
