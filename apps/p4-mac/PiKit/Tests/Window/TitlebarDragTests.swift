// Where the window drags (TitlebarDrag.swift), on a window of its own: it is movable at the pointer's point in the
// titlebar area only once the page answered that pointer with no control there; the pointer is given to the page while
// the area is there and taken back once it went; given again with a new number, where it is now, when asked to. With
// the window's events as the drag's monitor sees them (no real pointer), on a window that is not key: the event's point
// exactly as AppKit has it, taken back on an exit through the window's top edge, the window movable again on a drag or
// a release of any button outside the area; a press on a window button, also one fading under the area, is the
// button's, and the page is not asked about its point (AppKit's hit test says where a button is, edges included); a
// point where another window is on top is not the page's, also for a drag or a release that comes to the window of its
// press, which ends the visit there also when the pointer is back by then; the pointer is given as it enters and where
// a menu left it, with no move after; an exit, a menu, or another window's event away from the point ends the visit
// also when the pointer is back by then, and no point is the page's while any menu tracks; an answer taken while
// another window covers the point ends the visit; moves below the bar, also another window's, ask the window server
// nothing and read the pointer once; a resize or a move of the window ends the visit of a pointer at rest; a menu
// tracking makes the window movable until it ends, so does a sheet on the window, also one there as the drag starts and
// one left under a critical one that ended (no point the page's meanwhile), a key while it is dispatched (the Window
// menu's shortcuts); a double click at a free point does what a double click on a title bar does as set, and drags
// nothing; a drag stopped takes the pointer back, so the next window's drag on the same pointer finds nothing free,
// leaves the window movable and follows nothing more, no event the app dispatches either.

import AppKit
import CoreGraphics
import Testing

@testable import PiKit

// In `OnScreen`: the drags follow every menu's notifications, which one test's posts would give another's waiting drag.
extension OnScreen {
	@Suite @MainActor struct TitlebarDragTests {
		let point = CGPoint(x: 300.5, y: 10.25)
		let area = CGRect(x: 80, y: 0, width: 520, height: 32)

		/// A drag on a new window, its pointer at `point`, recording what it gives the page (numbered from 1).
		private func drag(_ body: (TitlebarDrag, NSWindow, () -> [CGPoint?]) -> Void) {
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
				backing: .buffered, defer: false)
			var sent: [CGPoint?] = []
			let drag = TitlebarDrag(window: window, pointer: PagePointer { point, _ in sent.append(point) })
			defer { drag.stop() }
			drag.pointerNow = { [point] in point }
			// The window on top everywhere: it is on no screen.
			drag.topmost = { [window] _ in window.windowNumber }
			body(drag, window, { sent })
		}

		@Test func theWindowIsMovableAtThePointerOnlyOnceThePageAnsweredItWithNoControl() {
			drag { drag, window, _ in
				drag.area = area
				#expect(!window.isMovable, "not answered yet")
				drag.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
				#expect(!window.isMovable, "a control")
				drag.take(PointerAnswer(ask: 1, control: nil))
				#expect(window.isMovable)
				drag.area = .zero
				#expect(window.isMovable, "outside the area (the page covered): the window drags as any")
			}
		}

		@Test func theAreaComingAndGoingGivesThePointerAndTakesItBack() {
			// Astra, review round 4: an area gone (the page covered) leaves the page nothing to look at.
			drag { drag, _, sent in
				drag.area = area
				drag.area = .zero
				#expect(sent() == [point, nil])
			}
		}

		@Test func givenAgainThePointerGoesWhereItIsNowWithANewNumber() {
			drag { drag, window, sent in
				drag.area = area
				drag.take(PointerAnswer(ask: 1, control: nil))
				drag.giveAgain()
				#expect(!window.isMovable, "the page has not answered this pointer")
				#expect(sent() == [point, point])
			}
		}

		@Test func aDragOnTheNextWindowFindsNothingFreeWhereTheOneBeforeStopped() {
			// The pointer is the window model's, shared by the drags of its windows: a free answer for the window before
			// counts not for the next, also with the pointer at the same point.
			_ = NSApplication.shared
			let windows = (0..<2).map { _ in
				NSWindow(
					contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
					styleMask: [.titled, .fullSizeContentView],
					backing: .buffered, defer: false)
			}
			var sent: [CGPoint?] = []
			let pointer = PagePointer { point, _ in sent.append(point) }
			let before = TitlebarDrag(window: windows[0], pointer: pointer)
			before.pointerNow = { [point] in point }
			before.topmost = { [window = windows[0]] _ in window.windowNumber }
			before.area = area
			before.take(PointerAnswer(ask: 1, control: nil))
			#expect(pointer.isFree(at: point))
			before.stop()
			let next = TitlebarDrag(window: windows[1], pointer: pointer)
			defer { next.stop() }
			next.pointerNow = { [point] in point }
			next.topmost = { [window = windows[1]] _ in window.windowNumber }
			next.area = area
			#expect(!pointer.isFree(at: point))
			#expect(!windows[1].isMovable, "not answered yet")
			#expect(sent == [point, nil, point])
		}

		/// A window that records the drags, zooms and minimizes it is asked to perform.
		private final class DragWindow: NSWindow {
			var drags = 0
			var zooms = 0
			var minimizes = 0
			override func performDrag(with event: NSEvent) { drags += 1 }
			override func performZoom(_ sender: Any?) { zooms += 1 }
			override func performMiniaturize(_ sender: Any?) { minimizes += 1 }
		}

		/// A drag on a window 600 by 400 points (not key: the pointer is followed over a window in the background too),
		/// its pointer where `now` says, recording what it gives the page; with the window buttons when `buttons`.
		private func eventDrag(
			buttons: Bool = false, _ body: (TitlebarDrag, DragWindow, () -> [CGPoint?]) throws -> Void,
			now: @escaping () -> CGPoint?
		) rethrows {
			_ = NSApplication.shared
			let window = DragWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
				styleMask: buttons
					? [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView] : .borderless,
				backing: .buffered, defer: false)
			var sent: [CGPoint?] = []
			let drag = TitlebarDrag(window: window, pointer: PagePointer { point, _ in sent.append(point) })
			defer { drag.stop() }
			drag.pointerNow = now
			// The window on top everywhere: it is on no screen.
			drag.topmost = { [window] _ in window.windowNumber }
			try body(drag, window, { sent })
		}

		/// A mouse event of `type` at `location` in the coordinates of `window` (its bottom-left corner), as the
		/// monitor of `drag` sees it.
		private func send(
			_ type: NSEvent.EventType, at location: CGPoint, to window: NSWindow, through drag: TitlebarDrag
		) throws {
			// The monitor gets only these (Astra, review round 21: the drags and releases were not pinned).
			try #require(TitlebarDrag.events.contains(NSEvent.EventTypeMask(type: type)))
			let event = try #require(
				type == .mouseExited || type == .mouseEntered
					? NSEvent.enterExitEvent(
						with: type, location: location, modifierFlags: [], timestamp: 1,
						windowNumber: window.windowNumber,
						context: nil, eventNumber: 1, trackingNumber: 1, userData: nil)
					: NSEvent.mouseEvent(
						with: type, location: location, modifierFlags: [], timestamp: 1,
						windowNumber: window.windowNumber,
						context: nil, eventNumber: 1, clickCount: 1, pressure: 0))
			_ = drag.handle(event)
		}

		@Test func anExitThroughTheTopEdgeTakesThePointerBackAndTheEventsPointIsTakenExactly() throws {
			// Astra, review round 6: onto the desktop no move of the window follows; a point rounded
			// once went unnoticed.
			var now: CGPoint?
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					now = point
					try send(.mouseMoved, at: CGPoint(x: point.x, y: 400 - point.y), to: window, through: drag)
					#expect(sent() == [point])
					// The exit's point still on the window's edge, in the area; the pointer is gone.
					now = nil
					try send(.mouseExited, at: CGPoint(x: point.x, y: 399.75), to: window, through: drag)
					#expect(sent() == [point, nil])
					let tracking = window.contentView?.trackingAreas.first { $0.owner !== window.contentView }
					// Its rect is none: the view's visible rect (Astra, review round 21).
					#expect(
						tracking?.options.isSuperset(of: [
							.mouseEnteredAndExited, .mouseMoved, .activeAlways, .inVisibleRect,
						]) == true)
				}, now: { now })
		}

		@Test(arguments: [
			NSEvent.EventType.leftMouseDragged, .leftMouseUp, .rightMouseDragged, .rightMouseUp, .otherMouseDragged,
			.otherMouseUp,
		])
		func aDragOrReleaseOfAnyButtonOutsideTheAreaLeavesTheWindowMovable(_ type: NSEvent.EventType) throws {
			// Astra, review round 6: no answer comes for `nil`, which would make it movable again; review round 21:
			// each one alone (a drag before the release accounted for the whole result).
			var now: CGPoint? = point
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					drag.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 20)))
					#expect(!window.isMovable)
					now = CGPoint(x: 300, y: 150)
					try send(type, at: CGPoint(x: 300, y: 250), to: window, through: drag)
					#expect(sent() == [point, nil])
					#expect(window.isMovable)
				}, now: { now })
		}

		@Test func aPressOnAFadingWindowButtonIsTheButtonsNeverTheWindowsDrag() throws {
			// Astra, review round 7: windowed again after full screen, the area reaches under the buttons fading in;
			// the page there answers free.
			var now: CGPoint?
			try eventDrag(
				buttons: true,
				{ drag, window, sent in
					let zoom = try #require(window.standardWindowButton(.zoomButton))
					try #require(zoom.superview).alphaValue = 0.5
					let inWindow = zoom.convert(CGPoint(x: zoom.bounds.midX, y: zoom.bounds.midY), to: nil)
					let onZoom = try #require(window.pagePoint(inWindow))
					drag.area = CGRect(x: 38.5, y: 0, width: 561.5, height: 32)
					try #require(drag.area.contains(onZoom))
					now = onZoom
					drag.giveAgain()
					drag.take(PointerAnswer(ask: sent().count, control: nil))
					let down = try #require(
						NSEvent.mouseEvent(
							with: .leftMouseDown, location: inWindow, modifierFlags: [], timestamp: 1,
							windowNumber: window.windowNumber,
							context: nil, eventNumber: 1, clickCount: 1, pressure: 1))
					#expect(drag.handle(down) != nil, "the button gets the press")
					#expect(window.drags == 0)
					#expect(sent().last == .some(nil), "the page is not asked about a point of the buttons")
				}, now: { now })
		}

		@Test func aWindowInTheBackgroundDragsFromAFreePointToo() throws {
			// Opus, review round 7, owner 2026-12-01: else a background window dragged from its whole top bar, the
			// page's controls included.
			var now: CGPoint?
			try eventDrag(
				{ drag, window, sent in
					try #require(!window.isKeyWindow)
					drag.area = area
					now = point
					let at = CGPoint(x: point.x, y: 400 - point.y)
					try send(.mouseMoved, at: at, to: window, through: drag)
					drag.take(PointerAnswer(ask: sent().count, control: nil))
					let down = try #require(
						NSEvent.mouseEvent(
							with: .leftMouseDown, location: at, modifierFlags: [], timestamp: 1,
							windowNumber: window.windowNumber,
							context: nil, eventNumber: 1, clickCount: 1, pressure: 1))
					#expect(drag.handle(down) == nil)
					#expect(window.drags == 1)
				}, now: { now })
		}

		/// What a double click on a title bar does, as System Settings writes it (`AppleActionOnDoubleClick`).
		enum DoubleClickSetting: String, CaseIterable {
			/// Zoom.
			case zoom = "Maximize"
			/// Fill, which has no public action: zooms.
			case fill = "Fill"
			/// Minimize.
			case minimize = "Minimize"
			/// Do nothing.
			case nothing = "None"
			/// A value System Settings does not write: zooms, as AppKit's default does.
			case unknown = "Unknown"

			/// The zooms and the minimizes a double click asks of the window.
			var asks: (zooms: Int, minimizes: Int) {
				switch self {
				case .zoom, .fill, .unknown: (1, 0)
				case .minimize: (0, 1)
				case .nothing: (0, 0)
				}
			}
		}

		@Test(arguments: DoubleClickSetting.allCases)
		func `a double click on a free point does what a double click on a title bar does`(
			setting: DoubleClickSetting
		) throws {
			let defaults = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
			UserDefaults.standard.setVolatileDomain(
				defaults.merging(["AppleActionOnDoubleClick": setting.rawValue]) { $1 },
				forName: UserDefaults.argumentDomain)
			defer { UserDefaults.standard.setVolatileDomain(defaults, forName: UserDefaults.argumentDomain) }
			var now: CGPoint?
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					now = point
					let at = CGPoint(x: point.x, y: 400 - point.y)
					try send(.mouseMoved, at: at, to: window, through: drag)
					drag.take(PointerAnswer(ask: sent().count, control: nil))
					let down = try #require(
						NSEvent.mouseEvent(
							with: .leftMouseDown, location: at, modifierFlags: [], timestamp: 1,
							windowNumber: window.windowNumber,
							context: nil, eventNumber: 1, clickCount: 2, pressure: 1))
					#expect(drag.handle(down) == nil, "the page never gets it")
					#expect(window.drags == 0)
					#expect(window.zooms == setting.asks.zooms)
					#expect(window.minimizes == setting.asks.minimizes)
				}, now: { now })
		}

		@Test func `a stopped drag takes the pointer back, leaves the window movable, follows nothing more`() throws {
			var now: CGPoint?
			try eventDrag(
				{ drag, window, sent in
					now = point
					drag.area = area
					let down = try #require(
						NSEvent.mouseEvent(
							with: .leftMouseDown, location: CGPoint(x: point.x, y: 400 - point.y), modifierFlags: [],
							timestamp: 1, windowNumber: window.windowNumber, context: nil, eventNumber: 1,
							clickCount: 1, pressure: 1))
					// The monitor sees what the app dispatches: a press at a free point drags.
					drag.take(PointerAnswer(ask: 1, control: nil))
					NSApp.sendEvent(down)
					try #require(window.drags == 1)
					drag.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
					try #require(!window.isMovable)
					drag.stop()
					#expect(sent() == [point, nil])
					#expect(window.isMovable)
					#expect(window.contentView?.trackingAreas.contains { $0.owner !== window.contentView } == false)
					// A press, the window moving under the pointer, and a menu tracking would each give the pointer
					// again.
					NSApp.sendEvent(down)
					NotificationCenter.default.post(name: NSWindow.didMoveNotification, object: window)
					let menu = NSMenu()
					NotificationCenter.default.post(name: NSMenu.didBeginTrackingNotification, object: menu)
					NotificationCenter.default.post(name: NSMenu.didEndTrackingNotification, object: menu)
					#expect(sent() == [point, nil])
					#expect(window.drags == 1)
				}, now: { now })
		}

		@Test func thePointerOverAnotherWindowOnTopIsNotThePages() throws {
			// Opus and Astra, review round 8: also a drag or a release, which comes to the window of its press
			// wherever it is.
			var now: CGPoint? = point
			try eventDrag(
				{ drag, window, sent in
					drag.topmost = { [window] _ in window.windowNumber + 1 }
					drag.area = area
					#expect(sent().isEmpty, "the pointer over another window")
					drag.topmost = { [window] _ in window.windowNumber }
					drag.giveAgain()
					drag.take(PointerAnswer(ask: sent().count, control: CGRect(x: 290, y: 4, width: 40, height: 20)))
					#expect(!window.isMovable)
					drag.topmost = { [window] _ in window.windowNumber + 1 }
					now = nil
					try send(
						.leftMouseDragged, at: CGPoint(x: point.x + 10, y: 400 - point.y), to: window, through: drag)
					try send(.leftMouseUp, at: CGPoint(x: point.x + 10, y: 400 - point.y), to: window, through: drag)
					#expect(sent() == [point, nil])
					#expect(window.isMovable)
				}, now: { now })
		}

		@Test func anExitOrAMenuEndsTheVisitAlsoWhenThePointerIsBackThereByThen() throws {
			// Astra, review round 10: the exit, or the menu's end, gave the point again unchanged, and the ended
			// visit's free answer made the next press drag the window.
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					let at = CGPoint(x: point.x, y: 400 - point.y)
					try send(.mouseMoved, at: at, to: window, through: drag)
					let left = try #require(drag.pointer.lastAsk)
					try send(.mouseExited, at: CGPoint(x: at.x, y: 401), to: window, through: drag)
					try send(.mouseEntered, at: at, to: window, through: drag)
					drag.take(PointerAnswer(ask: left, control: nil))
					#expect(!window.isMovable, "the page's until it answers this visit")
					let menu = NSMenu()
					let before = try #require(drag.pointer.lastAsk)
					NotificationCenter.default.post(name: NSMenu.didBeginTrackingNotification, object: menu)
					#expect(
						sent().last == .some(nil),
						"the menu takes the pointer's moves: the page looks nowhere meanwhile")
					NotificationCenter.default.post(name: NSMenu.didEndTrackingNotification, object: menu)
					drag.take(PointerAnswer(ask: before, control: nil))
					#expect(!window.isMovable, "the page's until it answers the visit after the menu")
					#expect(sent() == [point, nil, point, nil, point])
				}, now: { point })
		}

		@Test func aMenuTrackingMakesTheWindowMovableUntilItEnds() {
			// Opus, review round 8: a window that is not movable ignores Window › Center and the tiling commands.
			drag { drag, window, sent in
				drag.area = area
				drag.take(PointerAnswer(ask: sent().count, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
				#expect(!window.isMovable)
				let menu = NSMenu()
				NotificationCenter.default.post(name: NSMenu.didBeginTrackingNotification, object: menu)
				#expect(window.isMovable, "Window › Center while a menu tracks")
				NotificationCenter.default.post(name: NSMenu.didEndTrackingNotification, object: menu)
				#expect(!window.isMovable)
			}
		}

		@Test func noPointIsThePagesWhileASheetIsOnTheWindowWhichIsMovableThen() throws {
			// Opus, review round 23: a page dialog's sheet holds the page's script; the pointer it was given meanwhile
			// went unanswered, and the window did not drag from its bar until the dialog ended.
			var now: CGPoint? = point
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					drag.take(PointerAnswer(ask: sent().count, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
					#expect(!window.isMovable)
					let sheet = postNotification(NSWindow.willBeginSheetNotification, object: window)
					defer { sheet.end() }
					#expect(sent().last == .some(nil))
					#expect(window.isMovable, "as under a browser's dialog")
					let at = CGPoint(x: point.x + 10, y: 400 - point.y)
					now = CGPoint(x: point.x + 10, y: point.y)
					try send(.mouseMoved, at: at, to: window, through: drag)
					#expect(sent().last == .some(nil), "no point the page's meanwhile")
					#expect(window.isMovable)
					sheet.end()
					#expect(sent().last == now, "given again once it ended")
					#expect(!window.isMovable, "not answered yet")
				}, now: { now })
		}

		@Test func aSheetAlreadyOnTheWindowAsTheDragStartsCountsToo() async throws {
			// Astra, review round 24: the drag saw no begin of it, gave the page the point and made the
			// window not movable.
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
				backing: .buffered, defer: false)
			let sheet = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 100, height: 90), styleMask: [.titled], backing: .buffered,
				defer: false)
			window.orderBack(nil)
			defer { window.orderOut(nil) }
			window.beginSheet(sheet) { _ in }
			defer { if window.attachedSheet === sheet { window.endSheet(sheet) } }
			try await until("the sheet on the window") { window.attachedSheet === sheet }
			var sent: [CGPoint?] = []
			let drag = TitlebarDrag(window: window, pointer: PagePointer { point, _ in sent.append(point) })
			defer { drag.stop() }
			drag.pointerNow = { [point] in point }
			drag.topmost = { [window] _ in window.windowNumber }
			drag.area = area
			#expect(sent.allSatisfy { $0 == nil })
			#expect(window.isMovable)
			window.endSheet(sheet)
			try await until("the point given once the sheet ended") { sent.last == point }
		}

		@Test func aSheetLeftUnderACriticalOneThatEndedStillCounts() async throws {
			// Astra, review round 25: AppKit shows a critical sheet over another, not after it; the count took the two
			// for one, and the end of the critical one gave the page the point.
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
				backing: .buffered, defer: false)
			let first = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 100, height: 90), styleMask: .titled, backing: .buffered,
				defer: false)
			let critical = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 95, height: 85), styleMask: .titled, backing: .buffered,
				defer: false)
			window.orderBack(nil)
			defer { window.orderOut(nil) }
			window.beginSheet(first) { _ in }
			defer { if window.sheets.contains(first) { window.endSheet(first) } }
			try await until("the first sheet on") { window.attachedSheet === first }
			window.beginCriticalSheet(critical) { _ in }
			defer { if window.sheets.contains(critical) { window.endSheet(critical) } }
			try await until("the critical one over it") { window.attachedSheet === critical }
			var sent: [CGPoint?] = []
			let drag = TitlebarDrag(window: window, pointer: PagePointer { point, _ in sent.append(point) })
			defer { drag.stop() }
			drag.pointerNow = { [point] in point }
			drag.topmost = { [window] _ in window.windowNumber }
			drag.area = area
			window.endSheet(critical)
			try await until("the first sheet left") { window.attachedSheet === first }
			#expect(sent.allSatisfy { $0 == nil })
			#expect(window.isMovable)
			window.endSheet(first)
			try await until("the point given once the last ended") { sent.last == point }
		}

		@Test func aDragUnderAnotherWindowEndsTheVisitAlsoWhenThePointerIsBackThere() throws {
			// Astra, review round 9: the live pointer back at the point gave it again, unchanged, and the ended visit's
			// free answer made the next press drag the window.
			var now: CGPoint?
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					let at = CGPoint(x: point.x, y: 400 - point.y)
					let other = window.convertPoint(toScreen: CGPoint(x: at.x + 30, y: at.y))
					drag.topmost = { [window] screen in screen == other ? window.windowNumber + 1 : window.windowNumber
					}
					now = point
					try send(.mouseMoved, at: at, to: window, through: drag)
					let ended = try #require(drag.pointer.lastAsk)
					try send(.rightMouseDragged, at: CGPoint(x: at.x + 30, y: at.y), to: window, through: drag)
					try send(.rightMouseUp, at: at, to: window, through: drag)
					drag.take(PointerAnswer(ask: ended, control: nil))
					let press = try #require(
						NSEvent.mouseEvent(
							with: .leftMouseDown, location: at, modifierFlags: [], timestamp: 1,
							windowNumber: window.windowNumber,
							context: nil, eventNumber: 1, clickCount: 1, pressure: 1))
					#expect(drag.handle(press) != nil, "the page's until it answers this visit")
					#expect(window.drags == 0)
					#expect(sent() == [point, nil, point])
				}, now: { now })
		}

		@Test func thePointerIsGivenAsItEntersAndWhereAMenuLeftItWithNoMoveAfter() throws {
			// Astra, review round 9: else a marked empty spot could not drag on the first press, however long
			// the pointer rested.
			var now: CGPoint?
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					now = point
					#expect(TitlebarDrag.events.isSuperset(of: [.mouseEntered, .mouseExited]))
					try send(.mouseEntered, at: CGPoint(x: point.x, y: 400 - point.y), to: window, through: drag)
					#expect(sent() == [point])
					#expect(!window.isMovable, "not answered yet")
					let menu = NSMenu()
					now = nil
					let tracking = postNotification(NSMenu.didBeginTrackingNotification, object: menu)
					defer { tracking.end() }
					try send(.mouseExited, at: CGPoint(x: point.x, y: 401), to: window, through: drag)
					// The menu closed (Escape) with the pointer over the bar; the menu took its moves.
					now = point
					tracking.end()
					#expect(sent() == [point, nil, point])
					#expect(!window.isMovable, "not answered yet")
				}, now: { now })
		}

		@Test func movesBelowTheBarAskTheWindowServerNothing() throws {
			// Astra, review round 9: each move asked which window is on top, 0.1 ms each.
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					var asked = 0
					drag.topmost = { [window] _ in
						asked += 1
						return window.windowNumber
					}
					for x in 1...100 {
						try send(.mouseMoved, at: CGPoint(x: CGFloat(x), y: 80), to: window, through: drag)
					}
					#expect(sent().isEmpty)
					#expect(asked == 0)
				}, now: { nil })
		}

		@Test func movesInAnotherWindowBelowTheBarAskTheWindowServerNothing() throws {
			var reads = 0
			// Astra, review round 10: a sheet's moves asked twice each, as the pointer was read for the page and for
			// the window's movability.
			try eventDrag(
				{ drag, window, sent in
					let panel = NSPanel(
						contentRect: window.frame, styleMask: .borderless, backing: .buffered, defer: false)
					drag.area = area
					reads = 0
					var asked = 0
					drag.topmost = { [panel] _ in
						asked += 1
						return panel.windowNumber
					}
					for _ in 1...100 { try send(.mouseMoved, at: CGPoint(x: 300, y: 80), to: panel, through: drag) }
					#expect(sent().isEmpty)
					#expect(asked == 0)
					#expect(reads == 100, "the live pointer read once a move")
				},
				now: {
					reads += 1
					return CGPoint(x: 300, y: 320)
				})
		}

		@Test func aWindowButtonIsWhereAppKitsHitTestFindsItEdgesIncluded() throws {
			// Astra, review round 9: the frame said the button where AppKit hit the title bar.
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 480, height: 360),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
			let button = try #require(window.standardWindowButton(.zoomButton))
			let container = try #require(button.superview)
			for edge in [
				CGPoint(x: button.bounds.minX, y: button.bounds.midY),
				CGPoint(x: button.bounds.maxX, y: button.bounds.midY),
				CGPoint(x: button.bounds.midX, y: button.bounds.minY),
				CGPoint(x: button.bounds.midX, y: button.bounds.maxY),
			] {
				let page = try #require(window.pagePoint(button.convert(edge, to: nil)))
				let hit = container.hitTest(button.convert(edge, to: container.superview))
				#expect(
					window.windowButton(at: page) == (hit === button || hit?.isDescendant(of: button) == true),
					"\(edge)")
			}
		}

		@Test func whileAMenuTracksNoPointIsThePagesAndTheLastMenuClosingAsksAnew() throws {
			// Opus and Astra, review round 11: a commit, a hello, the area set or the window moved while a menu tracked
			// gave the point again, and an answer to that came to count after the menu closed.
			var reads = 0
			try eventDrag(
				{ drag, window, sent in
					let menu = NSMenu()
					// A submenu too, which closes first (Astra, review round 12).
					let submenu = NSMenu()
					let tracking = postNotification(NSMenu.didBeginTrackingNotification, object: menu)
					defer { tracking.end() }
					let subTracking = postNotification(NSMenu.didBeginTrackingNotification, object: submenu)
					defer { subTracking.end() }
					drag.area = area
					drag.giveAgain()
					NotificationCenter.default.post(name: NSWindow.didMoveNotification, object: window)
					try send(.mouseMoved, at: CGPoint(x: point.x, y: 400 - point.y), to: window, through: drag)
					let during = try #require(drag.pointer.lastAsk)
					#expect(sent() == [nil], "a new bridge still gets its nil")
					subTracking.end()
					#expect(sent() == [nil], "the menu still tracks")
					#expect(reads == 0, "the pointer not even read while a menu tracks (Astra, review round 13)")
					tracking.end()
					drag.take(PointerAnswer(ask: during, control: nil))
					#expect(sent() == [nil, point])
					#expect(!window.isMovable, "the visit after the menu has no answer yet")
					try send(.leftMouseDown, at: CGPoint(x: point.x, y: 400 - point.y), to: window, through: drag)
					#expect(window.drags == 0)
				},
				now: {
					reads += 1
					return point
				})
		}

		@Test func anAnswerTakenWhileAnotherWindowCoversThePointEndsTheVisit() throws {
			// Astra, review round 11: the app saw the point was no longer the page's, and the return to it found
			// the old answer.
			try eventDrag(
				{ drag, window, sent in
					drag.area = area
					let first = try #require(drag.pointer.lastAsk)
					drag.topmost = { [window] _ in window.windowNumber + 1 }
					drag.take(PointerAnswer(ask: first, control: nil))
					#expect(sent() == [point, nil])
					drag.topmost = { [window] _ in window.windowNumber }
					let at = CGPoint(x: point.x, y: 400 - point.y)
					try send(.mouseEntered, at: at, to: window, through: drag)
					try send(.leftMouseDown, at: at, to: window, through: drag)
					#expect(window.drags == 0, "the page has not answered the visit after")
					#expect(sent() == [point, nil, point])
				}, now: { point })
		}

		@Test func anotherWindowsEventAwayFromThePointEndsTheVisitAlsoWhenThePointerIsBackThere() throws {
			// Astra, review round 12: a drag a panel captured crossed the page at P, went back to the panel at Q and
			// was at P again before the drag at Q was dispatched; the visit at P went on, and its late
			// free answer dragged.
			var now: CGPoint?
			try eventDrag(
				{ drag, window, sent in
					// A panel 200 points to the left: its coordinates are not the page window's (Astra,
					// review round 13).
					let panel = NSPanel(
						contentRect: CGRect(x: -200, y: 0, width: 400, height: 400), styleMask: .borderless,
						backing: .buffered,
						defer: false)
					let at = CGPoint(x: point.x, y: 400 - point.y)
					let atInPanel = panel.convertPoint(fromScreen: window.convertPoint(toScreen: at))
					// The same numbers in the panel: 200 points left of the point.
					let away = at
					drag.area = area
					drag.topmost = { [window, panel] screen in screen.x < 200 ? panel.windowNumber : window.windowNumber
					}
					try send(.leftMouseDown, at: away, to: panel, through: drag)
					now = point
					try send(.leftMouseDragged, at: atInPanel, to: panel, through: drag)
					let first = try #require(drag.pointer.lastAsk)
					try send(.leftMouseDragged, at: away, to: panel, through: drag)
					#expect(sent() == [point, nil, point], "the visit ends at the event away from the point")
					try send(.leftMouseUp, at: atInPanel, to: panel, through: drag)
					drag.take(PointerAnswer(ask: first, control: nil))
					try send(.leftMouseDown, at: at, to: window, through: drag)
					#expect(sent() == [point, nil, point])
					#expect(window.drags == 0, "no answer to the visit after the excursion")
				}, now: { now })
		}

		/// How a window's frame changes under a pointer at rest.
		enum FrameChange: CaseIterable {
			/// 100 points up, the same size.
			case move
			/// 100 points taller, its bottom-left corner kept.
			case resize
		}

		@Test(arguments: FrameChange.allCases)
		func aResizeOrAMoveEndsTheVisitOfAPointerAtRest(change: FrameChange) throws {
			// Astra, review rounds 14 and 15: the window 100 points taller with its bottom-left corner kept (no move),
			// or moved 100 points up (no resize), took the page from under the pointer and back.
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 100, y: 140, width: 500, height: 280),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
			let resting = window.convertPoint(
				toScreen: NSPoint(x: 300, y: try #require(window.contentView).bounds.height - 10))
			var sent: [CGPoint?] = []
			let drag = TitlebarDrag(window: window, pointer: PagePointer { point, _ in sent.append(point) })
			defer { drag.stop() }
			drag.pointerNow = { [window] in window.pagePoint(ofScreen: resting) }
			drag.topmost = { [window] _ in window.windowNumber }
			drag.area = CGRect(x: 80, y: 0, width: 420, height: 32)
			let at = try #require(window.pagePoint(ofScreen: resting))
			let first = try #require(drag.pointer.lastAsk)
			let original = window.frame
			let changed =
				switch change {
				case .move: original.offsetBy(dx: 0, dy: 100)
				case .resize:
					CGRect(x: original.minX, y: original.minY, width: original.width, height: original.height + 100)
				}
			window.setFrame(changed, display: false)
			#expect(sent == [at, nil], "the bar moved away from the pointer")
			window.setFrame(original, display: false)
			#expect(sent == [at, nil, at])
			drag.take(PointerAnswer(ask: first, control: nil))
			#expect(!drag.pointer.isFree(at: at), "an answer to the visit before counts not for the return")
		}

		@Test func aKeyMakesTheWindowMovableWhileItIsDispatchedForTheWindowMenusShortcuts() async throws {
			// Opus, review round 15: Fill, Center and Move & Resize by their shortcuts were disabled while the pointer
			// rested on a page control in the bar.
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
				backing: .buffered, defer: false)
			var sent = 0
			let drag = TitlebarDrag(window: window, pointer: PagePointer { _, _ in sent += 1 })
			defer { drag.stop() }
			var reads = 0
			drag.pointerNow = { [point] in
				reads += 1
				return point
			}
			drag.topmost = { [window] _ in window.windowNumber }
			drag.area = area
			drag.take(PointerAnswer(ask: sent, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
			#expect(!window.isMovable)
			let key = try #require(
				NSEvent.keyEvent(
					with: .keyDown, location: .zero, modifierFlags: [.function, .control], timestamp: 1,
					windowNumber: window.windowNumber, context: nil, characters: "f", charactersIgnoringModifiers: "f",
					isARepeat: false,
					keyCode: 3))
			#expect(drag.handle(key) != nil)
			#expect(window.isMovable, "while the key is dispatched")
			await Task.yield()
			#expect(!window.isMovable, "the control again, right after")
			#expect(TitlebarDrag.events.contains(.keyDown))
			// A key on a window movable already costs nothing (Opus, review round 16; Astra, review round 17).
			drag.take(PointerAnswer(ask: sent, control: nil))
			try #require(window.isMovable)
			reads = 0
			#expect(drag.handle(key) != nil)
			await Task.yield()
			#expect(reads == 0)
		}
	}
}
