// WebKit's drag calls on the page's web view, for the files a drag carries out of the page (FileDrag.swift; the host
// bridge's `fileDrag`). WebKit starts a drag from the page with AppKit's older `dragImage(_:at:offset:event:pasteboard:
// source:slideBack:)` on its web view (its pasteboard holds the page's data), never `beginDraggingSession`, and takes a
// drag over the web view through the view's `NSDraggingDestination` methods; the source's end comes as the view's
// `draggingSession(_:endedAt:operation:)`. SwiftUI's `WebView` makes its own web view, which the app cannot subclass,
// so the app replaces these methods of `WKWebView` once (Swift cannot override `dragImage`, which it marks
// unavailable), each asking the handler of that web view first and calling WebKit's own when it has none or leaves the
// call to WebKit: a web view no handler took, every other app's among them, keeps WebKit's behaviour. The handlers are
// held weakly, by their web view.

import AppKit
import OSLog
import ObjectiveC
import WebKit

/// What takes a web view's drag calls before WebKit (FileDrag.swift); each answers `nil` (or `false`) to leave the
/// call to WebKit.
@MainActor
protocol WebViewDragHandler: AnyObject {
	/// WebKit starts a drag in `view`: whether the handler started it in WebKit's place.
	func startDrag(in view: WKWebView, image: NSImage, at location: NSPoint, event: NSEvent, pasteboard: NSPasteboard)
		-> Bool
	/// A drag entered or moved over `view`: the operation it allows there, or `nil`: WebKit's.
	func dragOver(_ info: any NSDraggingInfo, in view: WKWebView) -> NSDragOperation?
	/// A drag left `view`: whether the handler took it.
	func dragExited(_ info: (any NSDraggingInfo)?, in view: WKWebView) -> Bool
	/// A drag is dropped on `view` (`prepare` first, then `perform`): whether it was taken, or `nil`: WebKit's.
	func dragDropped(_ info: any NSDraggingInfo, in view: WKWebView, prepare: Bool) -> Bool?
	/// A drag's end after its drop on `view`: whether the handler took it.
	func dragConcluded(_ info: (any NSDraggingInfo)?, in view: WKWebView) -> Bool
	/// A drag `view` is the source of ended; WebKit's own end follows.
	func dragEnded(in view: WKWebView)
}

/// The web views' drag calls (see the file's head).
@MainActor
enum WebViewDrags {
	/// Gives the drag calls of `view` to `handler` first, from now on.
	static func handle(_ view: WKWebView, with handler: any WebViewDragHandler) {
		_ = installed
		handlers.setObject(handler, forKey: view)
	}

	/// The handler of `view`, if one took it.
	fileprivate static func handler(of view: WKWebView) -> (any WebViewDragHandler)? {
		handlers.object(forKey: view) as? any WebViewDragHandler
	}

	/// Each web view's handler, both held weakly.
	private static let handlers = NSMapTable<WKWebView, AnyObject>.weakToWeakObjects()

	/// The replaced methods, once.
	private static let installed: Void = {
		replaceAcceptsFirstMouse()
		replaceDragImage()
		replaceDestination()
		replaceSessionEnd()
	}()

	/// Replaces the method named `name` in `WKWebView` with the block `block` makes of the implementation it replaces.
	///
	/// The one replaced is WebKit's, or one `WKWebView` inherits, which runs on it as its own.
	private static func replace(_ name: String, _ block: (IMP) -> Any) {
		let selector = NSSelectorFromString(name)
		guard let method = class_getInstanceMethod(WKWebView.self, selector) else {
			Logger.window.error("drag: WKWebView has no \(name, privacy: .public)")
			return
		}
		let original = method_getImplementation(method)
		let replacement = imp_implementationWithBlock(block(original))
		if !class_addMethod(WKWebView.self, selector, replacement, method_getTypeEncoding(method)) {
			method_setImplementation(method, replacement)
		}
	}

	private typealias AcceptsFirstMouse = @convention(c) (WKWebView, Selector, NSEvent) -> ObjCBool

	/// The page's web view accepts the first mouse: without it a press on an inactive window only activates
	/// the window and never reaches the page (measured on macOS 27: the default is false), so the first
	/// click on anything in the page would do nothing but focus the window.
	private static func replaceAcceptsFirstMouse() {
		let name = "acceptsFirstMouse:"
		replace(name) { _ in
			let block: AcceptsFirstMouse = { _, _, _ in true }
			return block
		}
	}

	private typealias DragImage =
		@convention(c) (WKWebView, Selector, NSImage, NSPoint, NSSize, NSEvent, NSPasteboard, AnyObject, ObjCBool) ->
		Void

	/// WebKit's start of a drag, which the handler may start in its place.
	private static func replaceDragImage() {
		let name = "dragImage:at:offset:event:pasteboard:source:slideBack:"
		replace(name) { original in
			let webKit = unsafeBitCast(original, to: DragImage.self)
			let block:
				@convention(block) (WKWebView, NSImage, NSPoint, NSSize, NSEvent, NSPasteboard, AnyObject, ObjCBool)
					-> Void = { view, image, at, offset, event, pasteboard, source, slideBack in
						let taken = MainActor.assumeIsolated {
							handler(of: view)?.startDrag(
								in: view, image: image, at: at, event: event, pasteboard: pasteboard) ?? false
						}
						if !taken {
							webKit(
								view, NSSelectorFromString(name), image, at, offset, event, pasteboard, source,
								slideBack)
						}
					}
			return block
		}
	}

	private typealias Over = @convention(c) (WKWebView, Selector, any NSDraggingInfo) -> NSDragOperation
	private typealias Left = @convention(c) (WKWebView, Selector, (any NSDraggingInfo)?) -> Void
	private typealias Drop = @convention(c) (WKWebView, Selector, any NSDraggingInfo) -> ObjCBool

	/// The drag calls of the web view as a destination.
	private static func replaceDestination() {
		for name in ["draggingEntered:", "draggingUpdated:"] {
			replace(name) { original in
				let webKit = unsafeBitCast(original, to: Over.self)
				let block: @convention(block) (WKWebView, any NSDraggingInfo) -> NSDragOperation = { view, info in
					let taken = MainActor.assumeIsolated { handler(of: view)?.dragOver(info, in: view) }
					return taken ?? webKit(view, NSSelectorFromString(name), info)
				}
				return block
			}
		}
		replace("draggingExited:") { original in
			let webKit = unsafeBitCast(original, to: Left.self)
			let block: @convention(block) (WKWebView, (any NSDraggingInfo)?) -> Void = { view, info in
				let taken = MainActor.assumeIsolated { handler(of: view)?.dragExited(info, in: view) ?? false }
				if !taken { webKit(view, NSSelectorFromString("draggingExited:"), info) }
			}
			return block
		}
		for (name, prepare) in [("prepareForDragOperation:", true), ("performDragOperation:", false)] {
			replace(name) { original in
				let webKit = unsafeBitCast(original, to: Drop.self)
				let block: @convention(block) (WKWebView, any NSDraggingInfo) -> ObjCBool = { view, info in
					let taken = MainActor.assumeIsolated {
						handler(of: view)?.dragDropped(info, in: view, prepare: prepare)
					}
					return taken.map { ObjCBool($0) } ?? webKit(view, NSSelectorFromString(name), info)
				}
				return block
			}
		}
		replace("concludeDragOperation:") { original in
			let webKit = unsafeBitCast(original, to: Left.self)
			let block: @convention(block) (WKWebView, (any NSDraggingInfo)?) -> Void = { view, info in
				let taken = MainActor.assumeIsolated { handler(of: view)?.dragConcluded(info, in: view) ?? false }
				if !taken { webKit(view, NSSelectorFromString("concludeDragOperation:"), info) }
			}
			return block
		}
	}

	private typealias Ended = @convention(c) (WKWebView, Selector, NSDraggingSession, NSPoint, NSDragOperation) -> Void

	/// The end of a drag the web view is the source of: the handler hears of it, then WebKit (the page's `dragend`).
	private static func replaceSessionEnd() {
		let name = "draggingSession:endedAtPoint:operation:"
		replace(name) { original in
			let webKit = unsafeBitCast(original, to: Ended.self)
			let block: @convention(block) (WKWebView, NSDraggingSession, NSPoint, NSDragOperation) -> Void = {
				view, session, point, operation in
				MainActor.assumeIsolated { handler(of: view)?.dragEnded(in: view) }
				webKit(view, NSSelectorFromString(name), session, point, operation)
			}
			return block
		}
	}
}
