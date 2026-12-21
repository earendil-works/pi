// The files a drag carries out of the page (the host bridge's `fileDrag`, `apps/roam/plugins/host-bridge/spec/README.md`):
// a drag out of the page carries text, which another app takes as words (Finder: a text clipping); the page offers the
// files it carries too (`drag`, in `dragstart`), and the app puts them where the drag is dropped, as the files
// themselves.
//
// - The page's `drag` reaches the app a moment before WebKit starts the drag, on the same connection: the app takes it
//   for a drag WebKit starts within 2 s (WebViewDrags.swift), and for none later. It then starts the drag itself: one
//   file promise per file (FilePromise.swift), the first carrying the page's own data too (its text, its types), with
//   WebKit's image where WebKit would draw it; the web view stays the drag's source, so the page's `dragend` is
//   WebKit's own.
// - A promised file's address is asked of the page once the destination asks for the file (`download`, numbered): the
//   page answers a single-use address of the Pi's (its origin only; any other is none), or none. An ask the page never
//   answers is none after a minute, as is every ask of a document that went away.
// - Over the page itself the drag would show only files, and its drop would be WebKit's upload of them: while the app
//   carries a drag, the web view never sees it; the page is told where it is (`over`, the latest point only, `nil` once
//   it left) and where it was dropped (`drop`), and plays it there.

import AppKit
import OSLog
import UniformTypeIdentifiers
import WebKit

/// The files a drag carries out of one window's page (see the file's head).
@MainActor
final class FileDrag: WebViewDragHandler {
	private let outbox: BridgeOutbox
	/// The Pi's origin, none before the app connected: the only one a file's address may be on.
	private let origin: () -> Origin?
	/// Whether a web view in the window is the page's.
	private let isPage: (WKWebView) -> Bool
	/// The window the page is in, while it is attached.
	weak var window: NSWindow?
	/// The page's latest `drag`, and when it came.
	private var offer: (files: [DraggedFile], at: ContinuousClock.Instant)?
	/// Whether the app carries a drag it started for the page, until its end.
	private var carrying = false
	/// The latest drag's file promises: a provider holds its delegate weakly, and the destination may ask for a file
	/// after the drag ended.
	private var promises: [FilePromise] = []
	/// The asks for an address on their way to the page, by number.
	private var asks: [Int: CheckedContinuation<URL?, Never>] = [:]
	/// The number of the latest ask.
	private var asked = 0

	/// How long after the page's `drag` WebKit's start of a drag is that drag's.
	static let offerLasts = Duration.seconds(2)
	/// How long an ask waits for the page's answer.
	static let askLasts = Duration.seconds(60)

	/// The files of the page in the web view `isPage` names, telling the page through `outbox`; addresses on `origin`
	/// only.
	init(outbox: BridgeOutbox, origin: @escaping () -> Origin?, isPage: @escaping (WKWebView) -> Bool) {
		self.outbox = outbox
		self.origin = origin
		self.isPage = isPage
	}

	/// The page offers `files` for the drag it starts now.
	func offered(_ files: [DraggedFile]) {
		offer = (files, .now)
		// Taken now, before WebKit starts the drag: the window's web view is SwiftUI's, there by now.
		if let view = window?.contentView?.webView(where: isPage) { WebViewDrags.handle(view, with: self) }
	}

	/// The page answered the ask numbered `ask`: `url` when it is an address on the Pi's origin, else none.
	func answered(ask: Int, url: String?) {
		let address = url.flatMap(URL.init(string:)).flatMap { url in
			Origin(url) == origin() && ["http", "https"].contains(url.scheme?.lowercased()) ? url : nil
		}
		if url != nil, address == nil { Logger.window.error("drag: the page answered an address not of the Pi") }
		asks.removeValue(forKey: ask)?.resume(returning: address)
	}

	/// The document went away (`bye`, a new one's `hello`): its offer goes, and its asks answer none.
	func reset() {
		offer = nil
		for ask in asks.values { ask.resume(returning: nil) }
		asks = [:]
	}

	/// Asks the page for the single-use address of the file with the id `file`.
	///
	/// - Returns: The address, or none when the page can't give one or a minute passed.
	func address(of file: String) async -> URL? {
		asked += 1
		let ask = asked
		guard outbox.sendDownload(ask: ask, file: file) else { return nil }
		Task { [weak self] in
			try? await Task.sleep(for: Self.askLasts)
			self?.asks.removeValue(forKey: ask)?.resume(returning: nil)
		}
		return await withCheckedContinuation { asks[ask] = $0 }
	}

	// MARK: - WebKit's drag calls

	func startDrag(in view: WKWebView, image: NSImage, at location: NSPoint, event: NSEvent, pasteboard: NSPasteboard)
		-> Bool
	{
		defer { offer = nil }
		// WebKit's web view is its drags' source in Objective-C, which Swift's view of it doesn't say.
		guard let offer, offer.at.duration(to: .now) < Self.offerLasts,
			let source = view as AnyObject as? any NSDraggingSource
		else { return false }
		// The page's own data, as WebKit put it: the first promise carries it.
		let data = (pasteboard.types ?? []).compactMap { type in pasteboard.data(forType: type).map { (type, $0) } }
		var origin = location
		if view.isFlipped { origin.y -= image.size.height }
		let frame = NSRect(origin: origin, size: image.size)
		promises = offer.files.map { file in
			FilePromise(file: file) { [weak self] in await self?.address(of: file.file) }
		}
		let items = promises.enumerated().map { index, promise in
			let provider = promise.provider(carrying: index == 0 ? data : [])
			let item = NSDraggingItem(pasteboardWriter: provider)
			// Each file a little apart, the first with WebKit's image.
			let offset = CGFloat(index) * 6
			item.setDraggingFrame(frame.offsetBy(dx: offset, dy: -offset), contents: index == 0 ? image : nil)
			return item
		}
		carrying = true
		view.beginDraggingSession(with: items, event: event, source: source)
		return true
	}

	func dragOver(_ info: any NSDraggingInfo, in view: WKWebView) -> NSDragOperation? {
		guard own(info, in: view) else { return nil }
		outbox.sendOver(at: point(info, in: view))
		return .copy
	}

	func dragExited(_ info: (any NSDraggingInfo)?, in view: WKWebView) -> Bool {
		guard let info, own(info, in: view) else { return false }
		outbox.sendOver(at: nil)
		return true
	}

	func dragDropped(_ info: any NSDraggingInfo, in view: WKWebView, prepare: Bool) -> Bool? {
		guard own(info, in: view) else { return nil }
		if !prepare { outbox.sendDrop(at: point(info, in: view)) }
		return true
	}

	func dragConcluded(_ info: (any NSDraggingInfo)?, in view: WKWebView) -> Bool {
		guard let info else { return false }
		return own(info, in: view)
	}

	func dragEnded(in view: WKWebView) {
		carrying = false
	}

	/// Whether `info` is the drag the app carries for the page of `view`.
	private func own(_ info: any NSDraggingInfo, in view: WKWebView) -> Bool {
		carrying && (info.draggingSource as AnyObject?) === view
	}

	/// The drag's point in the page: CSS pixels of the viewport, from its top left.
	private func point(_ info: any NSDraggingInfo, in view: WKWebView) -> CGPoint {
		let local = view.convert(info.draggingLocation, from: nil)
		return CGPoint(x: local.x, y: view.isFlipped ? local.y : view.bounds.height - local.y)
	}
}
