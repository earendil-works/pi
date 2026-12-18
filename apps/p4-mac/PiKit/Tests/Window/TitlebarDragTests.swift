// Where the window drags (TitlebarDrag.swift): on a window of its own that is not key and on no screen, with the
// window's events as the drag's monitor sees them and the pointer where the test says.

import AppKit
import CoreGraphics
import Testing

@testable import PiKit

// In `OnScreen`: the drags follow every menu's notifications, which one test's posts would give another's waiting drag.
extension OnScreen {
	@Suite @MainActor struct TitlebarDragTests {
		let point = CGPoint(x: 300.5, y: 10.25)
		let area = CGRect(x: 80, y: 0, width: 520, height: 32)
		/// `point` in the coordinates of a window 400 points tall (from its bottom-left corner).
		let inWindow = CGPoint(x: 300.5, y: 389.75)

		/// A window that records the drags, zooms and minimizes it is asked to perform.
		private final class DragWindow: NSWindow {
			var drags = 0
			var zooms = 0
			var minimizes = 0
			override func performDrag(with event: NSEvent) { drags += 1 }
			override func performZoom(_ sender: Any?) { zooms += 1 }
			override func performMiniaturize(_ sender: Any?) { minimizes += 1 }
		}

		/// A window of `styleMask`, 600 by 400 points unless `frame` says otherwise.
		private static func makeWindow(
			_ styleMask: NSWindow.StyleMask = .borderless, frame: CGRect = CGRect(x: 0, y: 0, width: 600, height: 400)
		) -> DragWindow {
			DragWindow(contentRect: frame, styleMask: styleMask, backing: .buffered, defer: false)
		}

		/// A drag on `window`, its pointer where `now` says: the drag, the window, and the points it gives the page.
		///
		/// The window is on top everywhere (it is on no screen); the points are numbered from 1. The test stops the
		/// drag.
		private func makeDrag(
			on window: DragWindow = makeWindow(), now: @escaping () -> CGPoint?
		) -> (TitlebarDrag, DragWindow, () -> [CGPoint?]) {
			var sent: [CGPoint?] = []
			let drag = TitlebarDrag(window: window, pointer: PagePointer { point, _ in sent.append(point) })
			drag.pointerNow = now
			drag.topmost = { [window] _ in window.windowNumber }
			return (drag, window, { sent })
		}

		/// A mouse event of `type` at `location` in the coordinates of `window` (its bottom-left corner).
		private func event(
			_ type: NSEvent.EventType, at location: CGPoint, in window: NSWindow, clickCount: Int = 1
		) throws -> NSEvent {
			try #require(
				type == .mouseExited || type == .mouseEntered
					? NSEvent.enterExitEvent(
						with: type, location: location, modifierFlags: [], timestamp: 1,
						windowNumber: window.windowNumber,
						context: nil, eventNumber: 1, trackingNumber: 1, userData: nil)
					: NSEvent.mouseEvent(
						with: type, location: location, modifierFlags: [], timestamp: 1,
						windowNumber: window.windowNumber,
						context: nil, eventNumber: 1, clickCount: clickCount, pressure: 1))
		}

		/// A mouse event of `type` at `location` of `window`, as the monitor of `drag` sees it; what the monitor lets
		/// through.
		@discardableResult private func send(
			_ type: NSEvent.EventType, at location: CGPoint, to window: NSWindow, through drag: TitlebarDrag,
			clickCount: Int = 1
		) throws -> NSEvent? {
			// The monitor gets only these.
			try #require(TitlebarDrag.events.contains(NSEvent.EventTypeMask(type: type)))
			return drag.handle(try event(type, at: location, in: window, clickCount: clickCount))
		}

		@Test func theWindowIsMovableAtThePointerOnlyOnceThePageAnsweredItWithNoControl() {
			let (drag, window, _) = makeDrag { [point] in point }
			defer { drag.stop() }
			drag.area = area
			#expect(!window.isMovable, "not answered yet")
			drag.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
			#expect(!window.isMovable, "a control")
			drag.take(PointerAnswer(ask: 1, control: nil))
			#expect(window.isMovable)
			drag.area = .zero
			#expect(window.isMovable, "outside the area (the page covered): the window drags as any")
		}

		@Test func theAreaComingAndGoingGivesThePointerAndTakesItBack() {
			// An area gone (the page covered) leaves the page nothing to look at.
			let (drag, _, sent) = makeDrag { [point] in point }
			defer { drag.stop() }
			drag.area = area
			drag.area = .zero
			#expect(sent() == [point, nil])
		}

		@Test func givenAgainThePointerGoesWhereItIsNowWithANewNumber() {
			let (drag, window, sent) = makeDrag { [point] in point }
			defer { drag.stop() }
			drag.area = area
			drag.take(PointerAnswer(ask: 1, control: nil))
			drag.giveAgain()
			#expect(!window.isMovable, "the page has not answered this pointer")
			#expect(sent() == [point, point])
		}

		@Test func aDragOnTheNextWindowFindsNothingFreeWhereTheOneBeforeStopped() {
			// The pointer is the window model's, shared by the drags of its windows: a free answer for the window before
			// counts not for the next, also with the pointer at the same point.
			let windows = [Self.makeWindow(), Self.makeWindow()]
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

		@Test func anExitThroughTheTopEdgeTakesThePointerBackAndTheEventsPointIsTakenExactly() throws {
			// Onto the desktop no move of the window follows; a point rounded once went unnoticed.
			var now: CGPoint?
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			drag.area = area
			now = point
			try send(.mouseMoved, at: inWindow, to: window, through: drag)
			#expect(sent() == [point])
			// The exit's point still on the window's edge, in the area; the pointer is gone.
			now = nil
			try send(.mouseExited, at: CGPoint(x: point.x, y: 399.75), to: window, through: drag)
			#expect(sent() == [point, nil])
			let tracking = window.contentView?.trackingAreas.first { $0.owner !== window.contentView }
			// Its rect is none: the view's visible rect.
			#expect(
				tracking?.options.isSuperset(of: [.mouseEnteredAndExited, .mouseMoved, .activeAlways, .inVisibleRect])
					== true)
		}

		@Test(arguments: [
			NSEvent.EventType.leftMouseDragged, .leftMouseUp, .rightMouseDragged, .rightMouseUp, .otherMouseDragged,
			.otherMouseUp,
		])
		func aDragOrReleaseOfAnyButtonOutsideTheAreaLeavesTheWindowMovable(_ type: NSEvent.EventType) throws {
			// No answer comes for `nil`, which would make it movable again; each one alone, as a drag before the
			// release would account for the whole result.
			var now: CGPoint? = point
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			drag.area = area
			drag.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 20)))
			#expect(!window.isMovable)
			now = CGPoint(x: 300, y: 150)
			try send(type, at: CGPoint(x: 300, y: 250), to: window, through: drag)
			#expect(sent() == [point, nil])
			#expect(window.isMovable)
		}

		@Test func aPressOnAFadingWindowButtonIsTheButtonsNeverTheWindowsDrag() throws {
			// Windowed again after full screen, the area reaches under the buttons fading in; the page there answers
			// free.
			var now: CGPoint?
			let (drag, window, sent) = makeDrag(
				on: Self.makeWindow([.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView])
			) { now }
			defer { drag.stop() }
			let zoom = try #require(window.standardWindowButton(.zoomButton))
			try #require(zoom.superview).alphaValue = 0.5
			let onZoomInWindow = zoom.convert(CGPoint(x: zoom.bounds.midX, y: zoom.bounds.midY), to: nil)
			let onZoom = try #require(window.pagePoint(onZoomInWindow))
			drag.area = CGRect(x: 38.5, y: 0, width: 561.5, height: 32)
			try #require(drag.area.contains(onZoom))
			now = onZoom
			drag.giveAgain()
			drag.take(PointerAnswer(ask: sent().count, control: nil))
			#expect(try send(.leftMouseDown, at: onZoomInWindow, to: window, through: drag) != nil, "the button's")
			#expect(window.drags == 0)
			#expect(sent().last == .some(nil), "the page is not asked about a point of the buttons")
		}

		@Test func aPressInTheResizeRegionAtTheTopRightCornerResizesNeverTheWindowsDrag() throws {
			// The area reaches the window's right edge with no trailing control; the page there answers free, and a press
			// in the corner dragged the window instead of resizing it.
			var now: CGPoint?
			let (drag, window, sent) = makeDrag(
				on: Self.makeWindow([.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView])
			) { now }
			defer { drag.stop() }
			let width = try #require(window.contentView).bounds.width
			drag.area = CGRect(x: 80, y: 0, width: width - 80, height: 32)
			let corner = CGPoint(x: width - 2, y: 2)
			let cornerInWindow = try #require(window.windowPoint(ofPage: corner))
			try #require(window.resizeRegion(at: corner))
			now = corner
			drag.giveAgain()
			drag.take(PointerAnswer(ask: sent().count, control: nil))
			#expect(try send(.leftMouseDown, at: cornerInWindow, to: window, through: drag) != nil, "AppKit's resize")
			#expect(window.drags == 0)
			#expect(window.isMovable)
			#expect(sent().allSatisfy { $0 == nil }, "the page is not asked about a point of the resize region")
		}

		@Test func theResizeRegionIsWhereAppKitsFrameViewHitsItselfInAResizableWindowOnly() throws {
			// Its depth is AppKit's (3 points along an edge, about 16 at a corner on macOS 27.2): only points well inside
			// and well outside are held to it.
			let resizable = Self.makeWindow([.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView])
			let width = try #require(resizable.contentView).bounds.width
			#expect(resizable.resizeRegion(at: CGPoint(x: width - 1, y: 1)), "the top-right corner")
			#expect(resizable.resizeRegion(at: CGPoint(x: 1, y: 1)), "the top-left corner")
			#expect(resizable.resizeRegion(at: CGPoint(x: width / 2, y: 1)), "the top edge")
			#expect(!resizable.resizeRegion(at: CGPoint(x: width / 2, y: 12)), "below the top edge")
			#expect(!resizable.resizeRegion(at: CGPoint(x: width - 40, y: 12)), "beside the corner")
			let fixed = Self.makeWindow([.titled, .closable, .miniaturizable, .fullSizeContentView])
			#expect(!fixed.resizeRegion(at: CGPoint(x: width - 1, y: 1)), "a window that does not resize")
		}

		@Test func aWindowInTheBackgroundDragsFromAFreePointToo() throws {
			// Else a background window dragged from its whole top bar, the page's controls included.
			var now: CGPoint?
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			try #require(!window.isKeyWindow)
			drag.area = area
			now = point
			try send(.mouseMoved, at: inWindow, to: window, through: drag)
			drag.take(PointerAnswer(ask: sent().count, control: nil))
			#expect(try send(.leftMouseDown, at: inWindow, to: window, through: drag) == nil)
			#expect(window.drags == 1)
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
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			drag.area = area
			now = point
			try send(.mouseMoved, at: inWindow, to: window, through: drag)
			drag.take(PointerAnswer(ask: sent().count, control: nil))
			let down = try send(.leftMouseDown, at: inWindow, to: window, through: drag, clickCount: 2)
			#expect(down == nil, "not the page's")
			#expect(window.drags == 0)
			#expect(window.zooms == setting.asks.zooms)
			#expect(window.minimizes == setting.asks.minimizes)
		}

		@Test func `a stopped drag takes the pointer back, leaves the window movable, follows nothing more`() throws {
			let (drag, window, sent) = makeDrag { [point] in point }
			defer { drag.stop() }
			drag.area = area
			let down = try event(.leftMouseDown, at: inWindow, in: window)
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
			// A press, the window moving under the pointer, and a menu tracking would each give the pointer again.
			NSApp.sendEvent(down)
			NotificationCenter.default.post(name: NSWindow.didMoveNotification, object: window)
			let menu = NSMenu()
			NotificationCenter.default.post(name: NSMenu.didBeginTrackingNotification, object: menu)
			NotificationCenter.default.post(name: NSMenu.didEndTrackingNotification, object: menu)
			#expect(sent() == [point, nil])
			#expect(window.drags == 1)
		}

		@Test func thePointerOverAnotherWindowOnTopIsNotThePages() throws {
			// Also a drag or a release, which comes to the window of its press wherever it is.
			var now: CGPoint? = point
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			drag.topmost = { [window] _ in window.windowNumber + 1 }
			drag.area = area
			#expect(sent().isEmpty, "the pointer over another window")
			drag.topmost = { [window] _ in window.windowNumber }
			drag.giveAgain()
			drag.take(PointerAnswer(ask: sent().count, control: CGRect(x: 290, y: 4, width: 40, height: 20)))
			#expect(!window.isMovable)
			drag.topmost = { [window] _ in window.windowNumber + 1 }
			now = nil
			try send(.leftMouseDragged, at: CGPoint(x: inWindow.x + 10, y: inWindow.y), to: window, through: drag)
			try send(.leftMouseUp, at: CGPoint(x: inWindow.x + 10, y: inWindow.y), to: window, through: drag)
			#expect(sent() == [point, nil])
			#expect(window.isMovable)
		}

		@Test func anExitOrAMenuEndsTheVisitAlsoWhenThePointerIsBackThereByThen() throws {
			// The exit, or the menu's end, gave the point again unchanged, and the ended visit's free answer made the
			// next press drag the window.
			let (drag, window, sent) = makeDrag { [point] in point }
			defer { drag.stop() }
			drag.area = area
			try send(.mouseMoved, at: inWindow, to: window, through: drag)
			let left = try #require(drag.pointer.lastAsk)
			try send(.mouseExited, at: CGPoint(x: inWindow.x, y: 401), to: window, through: drag)
			try send(.mouseEntered, at: inWindow, to: window, through: drag)
			drag.take(PointerAnswer(ask: left, control: nil))
			#expect(!window.isMovable, "the page's until it answers this visit")
			let menu = NSMenu()
			let before = try #require(drag.pointer.lastAsk)
			NotificationCenter.default.post(name: NSMenu.didBeginTrackingNotification, object: menu)
			#expect(sent().last == .some(nil), "the menu takes the pointer's moves: the page looks nowhere meanwhile")
			NotificationCenter.default.post(name: NSMenu.didEndTrackingNotification, object: menu)
			drag.take(PointerAnswer(ask: before, control: nil))
			#expect(!window.isMovable, "the page's until it answers the visit after the menu")
			#expect(sent() == [point, nil, point, nil, point])
		}

		@Test func aMenuTrackingMakesTheWindowMovableUntilItEnds() {
			// A window that is not movable ignores Window › Center and the tiling commands.
			let (drag, window, sent) = makeDrag { [point] in point }
			defer { drag.stop() }
			drag.area = area
			drag.take(PointerAnswer(ask: sent().count, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
			#expect(!window.isMovable)
			let menu = NSMenu()
			NotificationCenter.default.post(name: NSMenu.didBeginTrackingNotification, object: menu)
			#expect(window.isMovable, "Window › Center while a menu tracks")
			NotificationCenter.default.post(name: NSMenu.didEndTrackingNotification, object: menu)
			#expect(!window.isMovable)
		}

		@Test func noPointIsThePagesWhileASheetIsOnTheWindowWhichIsMovableThen() throws {
			// A page dialog's sheet holds the page's script; the pointer it was given meanwhile went unanswered, and
			// the window did not drag from its bar until the dialog ended.
			var now: CGPoint? = point
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			drag.area = area
			drag.take(PointerAnswer(ask: sent().count, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
			#expect(!window.isMovable)
			let sheet = postNotification(NSWindow.willBeginSheetNotification, object: window)
			defer { sheet.end() }
			#expect(sent().last == .some(nil))
			#expect(window.isMovable, "as under a browser's dialog")
			now = CGPoint(x: point.x + 10, y: point.y)
			try send(.mouseMoved, at: CGPoint(x: inWindow.x + 10, y: inWindow.y), to: window, through: drag)
			#expect(sent().last == .some(nil), "no point the page's meanwhile")
			#expect(window.isMovable)
			sheet.end()
			#expect(sent().last == now, "given again once it ended")
			#expect(!window.isMovable, "not answered yet")
		}

		@Test func aSheetAlreadyOnTheWindowAsTheDragStartsCountsToo() async throws {
			// The drag saw no begin of it, gave the page the point and made the window not movable.
			let window = Self.makeWindow([.titled, .fullSizeContentView])
			let sheet = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 100, height: 90), styleMask: [.titled], backing: .buffered,
				defer: false)
			window.orderBack(nil)
			defer { window.orderOut(nil) }
			window.beginSheet(sheet) { _ in }
			defer { if window.attachedSheet === sheet { window.endSheet(sheet) } }
			try await until("the sheet on the window") { window.attachedSheet === sheet }
			let (drag, _, sent) = makeDrag(on: window) { [point] in point }
			defer { drag.stop() }
			drag.area = area
			#expect(sent().allSatisfy { $0 == nil })
			#expect(window.isMovable)
			window.endSheet(sheet)
			try await until("the point given once the sheet ended") { sent().last == point }
		}

		@Test func aSheetLeftUnderACriticalOneThatEndedStillCounts() async throws {
			// AppKit shows a critical sheet over another, not after it; the count took the two for one, and the end of
			// the critical one gave the page the point.
			let window = Self.makeWindow([.titled, .fullSizeContentView])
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
			let (drag, _, sent) = makeDrag(on: window) { [point] in point }
			defer { drag.stop() }
			drag.area = area
			window.endSheet(critical)
			try await until("the first sheet left") { window.attachedSheet === first }
			#expect(sent().allSatisfy { $0 == nil })
			#expect(window.isMovable)
			window.endSheet(first)
			try await until("the point given once the last ended") { sent().last == point }
		}

		@Test func aDragUnderAnotherWindowEndsTheVisitAlsoWhenThePointerIsBackThere() throws {
			// The live pointer back at the point gave it again, unchanged, and the ended visit's free answer made the
			// next press drag the window.
			var now: CGPoint?
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			drag.area = area
			let other = window.convertPoint(toScreen: CGPoint(x: inWindow.x + 30, y: inWindow.y))
			drag.topmost = { [window] screen in screen == other ? window.windowNumber + 1 : window.windowNumber }
			now = point
			try send(.mouseMoved, at: inWindow, to: window, through: drag)
			let ended = try #require(drag.pointer.lastAsk)
			try send(.rightMouseDragged, at: CGPoint(x: inWindow.x + 30, y: inWindow.y), to: window, through: drag)
			try send(.rightMouseUp, at: inWindow, to: window, through: drag)
			drag.take(PointerAnswer(ask: ended, control: nil))
			let press = try send(.leftMouseDown, at: inWindow, to: window, through: drag)
			#expect(press != nil, "the page's until it answers this visit")
			#expect(window.drags == 0)
			#expect(sent() == [point, nil, point])
		}

		@Test func thePointerIsGivenAsItEntersAndWhereAMenuLeftItWithNoMoveAfter() throws {
			// Else a marked empty spot could not drag on the first press, however long the pointer rested.
			var now: CGPoint?
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			drag.area = area
			now = point
			try send(.mouseEntered, at: inWindow, to: window, through: drag)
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
		}

		/// Which window the moves below the bar come to.
		enum Mover: CaseIterable {
			case theWindow, anotherWindow
		}

		@Test(arguments: Mover.allCases)
		func movesBelowTheBarAskTheWindowServerNothingAndReadThePointerAtMostOnce(mover: Mover) throws {
			// Each move asked which window is on top, 0.1 ms each; a sheet's moves read the pointer twice, for the page
			// and for the window's movability.
			var reads = 0
			let (drag, window, sent) = makeDrag {
				reads += 1
				return CGPoint(x: 300, y: 320)
			}
			defer { drag.stop() }
			let target =
				switch mover {
				case .theWindow: window
				case .anotherWindow:
					NSPanel(contentRect: window.frame, styleMask: .borderless, backing: .buffered, defer: false)
				}
			drag.area = area
			reads = 0
			var asked = 0
			drag.topmost = { [target] _ in
				asked += 1
				return target.windowNumber
			}
			for _ in 1...100 { try send(.mouseMoved, at: CGPoint(x: 300, y: 80), to: target, through: drag) }
			#expect(sent().isEmpty)
			#expect(asked == 0)
			#expect(reads == (mover == .anotherWindow ? 100 : 0), "the live pointer read once a move of another window")
		}

		@Test func aWindowButtonIsWhereAppKitsHitTestFindsItEdgesIncluded() throws {
			// The frame said the button where AppKit hit the title bar.
			let window = Self.makeWindow(
				[.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
				frame: CGRect(x: 0, y: 0, width: 480, height: 360))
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
			// A commit, a hello, the area set or the window moved while a menu tracked gave the point again, and an
			// answer to that came to count after the menu closed.
			var reads = 0
			let (drag, window, sent) = makeDrag { [point] in
				reads += 1
				return point
			}
			defer { drag.stop() }
			let menu = NSMenu()
			// A submenu too, which closes first.
			let submenu = NSMenu()
			let tracking = postNotification(NSMenu.didBeginTrackingNotification, object: menu)
			defer { tracking.end() }
			let subTracking = postNotification(NSMenu.didBeginTrackingNotification, object: submenu)
			defer { subTracking.end() }
			drag.area = area
			drag.giveAgain()
			NotificationCenter.default.post(name: NSWindow.didMoveNotification, object: window)
			try send(.mouseMoved, at: inWindow, to: window, through: drag)
			let during = try #require(drag.pointer.lastAsk)
			#expect(sent() == [nil], "a new bridge still gets its nil")
			subTracking.end()
			#expect(sent() == [nil], "the menu still tracks")
			#expect(reads == 0, "the pointer not even read while a menu tracks")
			tracking.end()
			drag.take(PointerAnswer(ask: during, control: nil))
			#expect(sent() == [nil, point])
			#expect(!window.isMovable, "the visit after the menu has no answer yet")
			try send(.leftMouseDown, at: inWindow, to: window, through: drag)
			#expect(window.drags == 0)
		}

		@Test func anAnswerTakenWhileAnotherWindowCoversThePointEndsTheVisit() throws {
			// The app saw the point was no longer the page's, and the return to it found the old answer.
			let (drag, window, sent) = makeDrag { [point] in point }
			defer { drag.stop() }
			drag.area = area
			let first = try #require(drag.pointer.lastAsk)
			drag.topmost = { [window] _ in window.windowNumber + 1 }
			drag.take(PointerAnswer(ask: first, control: nil))
			#expect(sent() == [point, nil])
			drag.topmost = { [window] _ in window.windowNumber }
			try send(.mouseEntered, at: inWindow, to: window, through: drag)
			try send(.leftMouseDown, at: inWindow, to: window, through: drag)
			#expect(window.drags == 0, "the page has not answered the visit after")
			#expect(sent() == [point, nil, point])
		}

		@Test func anotherWindowsEventAwayFromThePointEndsTheVisitAlsoWhenThePointerIsBackThere() throws {
			// A drag a panel captured crossed the page at P, went back to the panel at Q and was at P again before the
			// drag at Q was dispatched; the visit at P went on, and its late free answer dragged.
			var now: CGPoint?
			let (drag, window, sent) = makeDrag { now }
			defer { drag.stop() }
			// A panel 200 points to the left: its coordinates are not the page window's.
			let panel = NSPanel(
				contentRect: CGRect(x: -200, y: 0, width: 400, height: 400), styleMask: .borderless, backing: .buffered,
				defer: false)
			let atInPanel = panel.convertPoint(fromScreen: window.convertPoint(toScreen: inWindow))
			// The same numbers in the panel: 200 points left of the point.
			let away = inWindow
			drag.area = area
			drag.topmost = { [window, panel] screen in screen.x < 200 ? panel.windowNumber : window.windowNumber }
			try send(.leftMouseDown, at: away, to: panel, through: drag)
			now = point
			try send(.leftMouseDragged, at: atInPanel, to: panel, through: drag)
			let first = try #require(drag.pointer.lastAsk)
			try send(.leftMouseDragged, at: away, to: panel, through: drag)
			#expect(sent() == [point, nil, point], "the visit ends at the event away from the point")
			try send(.leftMouseUp, at: atInPanel, to: panel, through: drag)
			drag.take(PointerAnswer(ask: first, control: nil))
			try send(.leftMouseDown, at: inWindow, to: window, through: drag)
			#expect(sent() == [point, nil, point])
			#expect(window.drags == 0, "no answer to the visit after the excursion")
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
			// The window 100 points taller with its bottom-left corner kept (no move), or moved 100 points up (no
			// resize), took the page from under the pointer and back.
			let window = Self.makeWindow(
				[.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
				frame: CGRect(x: 100, y: 140, width: 500, height: 280))
			let resting = window.convertPoint(
				toScreen: NSPoint(x: 300, y: try #require(window.contentView).bounds.height - 10))
			let (drag, _, sent) = makeDrag(on: window) { [window] in window.pagePoint(ofScreen: resting) }
			defer { drag.stop() }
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
			#expect(sent() == [at, nil], "the bar moved away from the pointer")
			window.setFrame(original, display: false)
			#expect(sent() == [at, nil, at])
			drag.take(PointerAnswer(ask: first, control: nil))
			#expect(!drag.pointer.isFree(at: at), "an answer to the visit before counts not for the return")
		}

		@Test func aKeyMakesTheWindowMovableWhileItIsDispatchedForTheWindowMenusShortcuts() async throws {
			// Fill, Center and Move & Resize by their shortcuts were disabled while the pointer rested on a page
			// control in the bar.
			var reads = 0
			let (drag, window, sent) = makeDrag { [point] in
				reads += 1
				return point
			}
			defer { drag.stop() }
			drag.area = area
			drag.take(PointerAnswer(ask: sent().count, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
			#expect(!window.isMovable)
			let key = try #require(
				NSEvent.keyEvent(
					with: .keyDown, location: .zero, modifierFlags: [.function, .control], timestamp: 1,
					windowNumber: window.windowNumber, context: nil, characters: "f", charactersIgnoringModifiers: "f",
					isARepeat: false, keyCode: 3))
			#expect(drag.handle(key) != nil)
			#expect(window.isMovable, "while the key is dispatched")
			await Task.yield()
			#expect(!window.isMovable, "the control again, right after")
			#expect(TitlebarDrag.events.contains(.keyDown))
			// A key on a window movable already costs nothing.
			drag.take(PointerAnswer(ask: sent().count, control: nil))
			try #require(window.isMovable)
			reads = 0
			#expect(drag.handle(key) != nil)
			await Task.yield()
			#expect(reads == 0)
		}
	}
}
