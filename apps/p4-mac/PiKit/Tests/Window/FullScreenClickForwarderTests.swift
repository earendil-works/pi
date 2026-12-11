// The full-screen bar's clicks and scrolls passed on to the page (FullScreenClickForwarder.swift), in the transparent
// mode, with windows that stand in for full screen (AppKit puts the window buttons in a window of their own there) and
// events as the app's monitor sees them, no real pointer: a press or a scroll on a window button stays the button's
// while it fades, at any opacity above none, also where the page's titlebar area reaches under it, and is the page's
// while the button is hidden or not drawn; a scroll in the titlebar area reaches the page's window with its deltas,
// fractions and phases, a press of another button with its button number, its drag (with its movement) and its release
// after it; each button's release follows its own press, also while another button is pressed; none past the window's
// full screen, also one left by keyboard; nothing in the opaque mode.

import AppKit
import Testing

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct FullScreenClickForwarderTests {
		/// The page's window, in full screen (while `fullScreen`) with its window buttons in the window of `bar`;
		/// records the events it gets.
		private final class PageWindow: NSWindow {
			var barButton: NSButton?
			var fullScreen = true
			var received: [NSEvent] = []

			override var styleMask: NSWindow.StyleMask {
				// Only once it has its bar: AppKit sets up the window by its style mask first.
				get { barButton == nil || !fullScreen ? super.styleMask : super.styleMask.union(.fullScreen) }
				set { super.styleMask = newValue }
			}

			override func standardWindowButton(_ type: NSWindow.ButtonType) -> NSButton? {
				barButton ?? super.standardWindowButton(type)
			}
			override func sendEvent(_ event: NSEvent) { received.append(event) }
		}

		/// The bar's window: records the events it gets.
		private final class BarWindow: NSWindow {
			var received: [NSEvent] = []
			override func sendEvent(_ event: NSEvent) { received.append(event) }
		}

		private let viewport = CGSize(width: 480, height: 360)
		/// Where the window buttons are in the page's viewport.
		private let buttons = CGRect(x: 20, y: 19, width: 52, height: 14)
		/// A point on the bar's close button, which the titlebar area reaches while the buttons fade.
		private let onButton = CGPoint(x: 65, y: 26)
		/// A point of the page's top bar.
		private let onPage = CGPoint(x: 300.5, y: 20)

		/// Both windows over the same screen rectangle, the bar's on screen, its button half faded in, in
		/// the transparent mode.
		private func forwarding(_ body: (PageWindow, BarWindow, FullScreenClickForwarder) throws -> Void) throws {
			_ = NSApplication.shared
			let frame = CGRect(origin: .zero, size: viewport)
			let page = PageWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
			let bar = BarWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
			let button = NSButton(frame: CGRect(x: 58, y: viewport.height - 33, width: 14, height: 14))
			button.alphaValue = 0.5
			try #require(bar.contentView).addSubview(button)
			page.barButton = button
			bar.orderFront(nil)
			defer { bar.orderOut(nil) }
			let defaults = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
			UserDefaults.standard.setVolatileDomain(
				defaults.merging([FullScreenBar.key: FullScreenBar.transparent.rawValue]) { $1 },
				forName: UserDefaults.argumentDomain)
			defer { UserDefaults.standard.setVolatileDomain(defaults, forName: UserDefaults.argumentDomain) }
			let forwarder = FullScreenClickForwarder(window: page)
			defer { forwarder.stop() }
			forwarder.area =
				SafeAreas.measured(
					viewport: viewport, bar: CGRect(x: 0, y: 0, width: viewport.width, height: 52), buttons: buttons,
					shown: 0.5
				).titlebarArea
			try body(page, bar, forwarder)
		}

		/// `point` of the page's viewport in the windows' coordinates.
		private func local(_ point: CGPoint) -> CGPoint { CGPoint(x: point.x, y: viewport.height - point.y) }

		/// A mouse event of `type` at `point` of the page's viewport in `window`, as the forwarder's monitor sees it,
		/// with the number of `button` and the movement `delta`; what the monitor lets through goes to `window`.
		private func send(
			_ type: NSEvent.EventType, at point: CGPoint, to window: NSWindow,
			through forwarder: FullScreenClickForwarder,
			button: Int64 = 0, delta: CGVector = .zero
		) throws {
			// The monitor's own events: the tests give them to `handle` (Astra, review round 19).
			try #require(FullScreenClickForwarder.events.contains(NSEvent.EventTypeMask(type: type)))
			let made = try #require(
				NSEvent.mouseEvent(
					with: type, location: local(point), modifierFlags: [], timestamp: 1,
					windowNumber: window.windowNumber,
					context: nil, eventNumber: 1, clickCount: 1, pressure: 1))
			let event = try #require(made.cgEvent)
			event.setIntegerValueField(.mouseEventButtonNumber, value: button)
			event.setDoubleValueField(.mouseEventDeltaX, value: delta.dx)
			event.setDoubleValueField(.mouseEventDeltaY, value: delta.dy)
			forwarder.handle(try #require(NSEvent(cgEvent: event))).map(window.sendEvent)
		}

		/// A trackpad's scroll at `point` of the page's viewport in `window`, as the forwarder's monitor sees it: shift
		/// held, 7 points down and 1.25 lines across, changing, in its momentum.
		private func scroll(at point: CGPoint, to window: NSWindow, through forwarder: FullScreenClickForwarder) throws
		{
			try #require(FullScreenClickForwarder.events.contains(.scrollWheel))
			let base = try #require(
				NSEvent.mouseEvent(
					with: .mouseMoved, location: local(point), modifierFlags: [.shift], timestamp: 1,
					windowNumber: window.windowNumber,
					context: nil, eventNumber: 0, clickCount: 0, pressure: 0))
			let scroll = try #require(base.cgEvent)
			scroll.type = .scrollWheel
			scroll.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
			scroll.setIntegerValueField(.scrollWheelEventPointDeltaAxis1, value: -7)
			scroll.setDoubleValueField(.scrollWheelEventFixedPtDeltaAxis2, value: 1.25)
			scroll.setIntegerValueField(.scrollWheelEventScrollPhase, value: Int64(CGScrollPhase.changed.rawValue))
			scroll.setIntegerValueField(
				.scrollWheelEventMomentumPhase, value: Int64(CGMomentumScrollPhase.continuous.rawValue))
			forwarder.handle(try #require(NSEvent(cgEvent: scroll))).map(window.sendEvent)
		}

		@Test func aPressOrAScrollOnAFadingWindowButtonStaysTheButtonsAtAnyOpacity() throws {
			// Astra, review rounds 6 and 7: halfway through the fade the titlebar area starts under the buttons; at
			// 0.75% AppKit still gives the button the press.
			try forwarding { page, bar, forwarder in
				try #require(forwarder.area.contains(onButton))
				for opacity in [0.5, 0.0075] {
					page.barButton?.alphaValue = opacity
					try send(.leftMouseDown, at: onButton, to: bar, through: forwarder)
					try send(.leftMouseUp, at: onButton, to: bar, through: forwarder)
					try scroll(at: onButton, to: bar, through: forwarder)
				}
				#expect(
					bar.received.map(\.type) == [
						.leftMouseDown, .leftMouseUp, .scrollWheel, .leftMouseDown, .leftMouseUp, .scrollWheel,
					])
				#expect(page.received.isEmpty)
			}
		}

		@Test func aScrollAndAPressOfAnotherButtonInTheAreaReachThePageAsTheyWere() throws {
			// Opus, review round 6: the bar's window stays over the page's top bar in full screen; Astra, review round
			// 7: a drag's movement, a scroll's fractions and momentum.
			try forwarding { page, bar, forwarder in
				try scroll(at: onPage, to: bar, through: forwarder)
				try send(.otherMouseDown, at: onPage, to: bar, through: forwarder, button: 2)
				try send(
					.otherMouseDragged, at: onPage, to: bar, through: forwarder, button: 2,
					delta: CGVector(dx: 5, dy: 3))
				try send(.otherMouseUp, at: onPage, to: bar, through: forwarder, button: 2)
				#expect(bar.received.isEmpty)
				let got = page.received
				#expect(got.map(\.type) == [.scrollWheel, .otherMouseDown, .otherMouseDragged, .otherMouseUp])
				#expect(got.allSatisfy { $0.window === page && $0.locationInWindow == local(onPage) })
				let scrolled = try #require(got.first)
				#expect(scrolled.scrollingDeltaY == -7)
				#expect(scrolled.cgEvent?.getDoubleValueField(.scrollWheelEventFixedPtDeltaAxis2) == 1.25)
				#expect(scrolled.hasPreciseScrollingDeltas)
				#expect(scrolled.phase == .changed)
				#expect(scrolled.momentumPhase == .changed)
				#expect(scrolled.modifierFlags.contains(.shift))
				#expect(got.dropFirst().allSatisfy { $0.buttonNumber == 2 })
				#expect(got[2].deltaX == 5 && got[2].deltaY == 3)
			}
		}

		@Test func eachButtonsReleaseFollowsItsOwnPress() throws {
			// Astra and Opus, review round 7: one stored button paired a press with another button's release.
			try forwarding { page, bar, forwarder in
				try send(.otherMouseDown, at: onPage, to: bar, through: forwarder, button: 2)
				try send(.otherMouseDown, at: onButton, to: bar, through: forwarder, button: 3)
				try send(.otherMouseDragged, at: onButton, to: bar, through: forwarder, button: 3)
				try send(.otherMouseUp, at: onButton, to: bar, through: forwarder, button: 3)
				try send(.otherMouseUp, at: onPage, to: bar, through: forwarder, button: 2)
				#expect(page.received.map(\.buttonNumber) == [2, 2])
				#expect(bar.received.map(\.buttonNumber) == [3, 3, 3])
				try send(.leftMouseDown, at: onPage, to: bar, through: forwarder)
				try send(.rightMouseDown, at: onPage, to: bar, through: forwarder, button: 1)
				// Astra, review round 20: the right button's drag was not pinned.
				try send(.rightMouseDragged, at: onPage, to: bar, through: forwarder, button: 1)
				try send(.rightMouseUp, at: onPage, to: bar, through: forwarder, button: 1)
				try send(.leftMouseUp, at: onPage, to: bar, through: forwarder)
				#expect(
					page.received.dropFirst(2).map(\.type) == [
						.leftMouseDown, .rightMouseDown, .rightMouseDragged, .rightMouseUp, .leftMouseUp,
					])
			}
		}

		@Test func aPressNotPassedOnEndsTheFollowingOfItsButton() throws {
			// Opus, review round 7: a release the bar's window never saw (it went to the page's window itself) left the
			// button followed, and the drag of a later press on a window button went to the page.
			try forwarding { page, bar, forwarder in
				try send(.leftMouseDown, at: onPage, to: bar, through: forwarder)
				try send(.leftMouseUp, at: onPage, to: page, through: forwarder)
				try send(.leftMouseDown, at: onButton, to: bar, through: forwarder)
				try send(.leftMouseDragged, at: onButton, to: bar, through: forwarder)
				#expect(page.received.map(\.type) == [.leftMouseDown, .leftMouseUp])
				#expect(bar.received.map(\.type) == [.leftMouseDown, .leftMouseDragged])
			}
		}

		@Test func aPressHeldWhileTheWindowLeftFullScreenIsFollowedNoMore() throws {
			// Opus, review round 7: its release went elsewhere; a later drag of that button is not the page's.
			try forwarding { page, bar, forwarder in
				try send(.leftMouseDown, at: onPage, to: bar, through: forwarder)
				page.fullScreen = false
				try send(.leftMouseUp, at: onPage, to: bar, through: forwarder)
				page.fullScreen = true
				try send(.leftMouseDragged, at: onPage, to: bar, through: forwarder)
				#expect(page.received.map(\.type) == [.leftMouseDown])
				#expect(bar.received.map(\.type) == [.leftMouseUp, .leftMouseDragged])
			}
		}

		@Test func aPressHeldWhileTheWindowLeftFullScreenByKeyboardIsFollowedNoMore() throws {
			// Astra, review round 16: left and entered again with no mouse event in between, its release still went
			// to the page.
			try forwarding { page, bar, forwarder in
				try send(.otherMouseDown, at: onPage, to: bar, through: forwarder, button: 2)
				NotificationCenter.default.post(name: NSWindow.didExitFullScreenNotification, object: page)
				NotificationCenter.default.post(name: NSWindow.didEnterFullScreenNotification, object: page)
				try send(.otherMouseUp, at: onPage, to: bar, through: forwarder, button: 2)
				#expect(page.received.map(\.type) == [.otherMouseDown])
				#expect(bar.received.map(\.type) == [.otherMouseUp])
			}
		}

		@Test func aWindowButtonsPointIsThePagesWhileTheButtonIsHiddenOrNotDrawn() throws {
			// Astra, review round 8: AppKit gives such a button no press.
			try forwarding { page, bar, forwarder in
				let button = try #require(page.barButton)
				button.alphaValue = 0
				try send(.leftMouseDown, at: onButton, to: bar, through: forwarder)
				try send(.leftMouseUp, at: onButton, to: bar, through: forwarder)
				button.alphaValue = 1
				button.isHidden = true
				try scroll(at: onButton, to: bar, through: forwarder)
				#expect(bar.received.isEmpty)
				#expect(page.received.map(\.type) == [.leftMouseDown, .leftMouseUp, .scrollWheel])
			}
		}

		@Test func inTheOpaqueModeEveryPressStaysTheBars() throws {
			// Astra, review round 9: the mode's guard was not pinned.
			try forwarding { page, bar, forwarder in
				let defaults = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
				UserDefaults.standard.setVolatileDomain(
					defaults.merging([FullScreenBar.key: FullScreenBar.opaque.rawValue]) { $1 },
					forName: UserDefaults.argumentDomain)
				defer { UserDefaults.standard.setVolatileDomain(defaults, forName: UserDefaults.argumentDomain) }
				try send(.leftMouseDown, at: onPage, to: bar, through: forwarder)
				try send(.leftMouseUp, at: onPage, to: bar, through: forwarder)
				try scroll(at: onPage, to: bar, through: forwarder)
				#expect(page.received.isEmpty)
				#expect(bar.received.map(\.type) == [.leftMouseDown, .leftMouseUp, .scrollWheel])
			}
		}

		@Test func aPressAtTheButtonsEdgeGoesWhereAppKitsHitTestSends() throws {
			// Astra, review round 9: the button's frame held points AppKit gives the bar, and the other way round.
			try forwarding { page, bar, forwarder in
				let button = try #require(page.barButton)
				let container = try #require(button.superview)
				for y in [button.bounds.minY, button.bounds.maxY] {
					let edge = CGPoint(x: button.bounds.midX, y: y)
					let point = try #require(page.pagePoint(button.convert(edge, to: nil)))
					let hit = container.hitTest(button.convert(edge, to: container.superview))
					let onButton = hit === button || hit?.isDescendant(of: button) == true
					let before = page.received.count
					try send(.leftMouseDown, at: point, to: bar, through: forwarder)
					try send(.leftMouseUp, at: point, to: bar, through: forwarder)
					#expect((page.received.count > before) == !onButton, "\(point)")
				}
			}
		}
	}
}
