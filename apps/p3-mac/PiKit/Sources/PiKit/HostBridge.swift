// The app's side of the host bridge, as far as the skeleton needs it (ERNDL-1084; the page's side and the wire format:
// `apps/p3/plugins/host-bridge/bridge.ts`; the whole bridge: ERNDL-1106):
//
// - The app numbers the values it sends (`sequence`): it grows with each, and never starts again for this bridge's web
//   view, also not at a sign-in, so a number of the document before never counts for the next.
// - The first safe areas go in as one line of data before any page script runs (`window.piHost = { version, sequence:
//   0, safeAreas }`, a user script at document start: WebKit runs it as it creates the document, before the app learns
//   of the commit and sends anything to it). It is replaced with every change, so a page loaded or reloaded later
//   starts with the current values, numbered 0: the next document gets it too, maybe before the app took its commit, so
//   its number must not count for the document before. It runs in every top-level document, whatever its origin: the
//   window keeps to the Pi's pages (PageNavigation.swift).
// - A message sets `window.piHost` in the page (when newer than the values there) and dispatches `pi-host` with it:
//   page code that starts later (after an apply of the bridge plugin) reads the current values. A change is
//   `safe-areas`; after each commit the app asks the new document for `ready` with `show` (`show()`): the current
//   values again with a new number, which only that document can answer with. The pointer in the titlebar area goes to
//   the page as `pointer` (`pointer(_:)`), the latest one once the one before was delivered; the page answers with the
//   control under it.
// - The page's messages arrive at the handler `piHost`, in the page's world, and are taken only from the main frame on
//   the Pi's own origin: frames inside the page and other sites get nothing through. Every message, both ways, says the
//   bridge's version (`version`): the app takes the page's only in its own.
import Foundation
import WebKit

/// What the page tells the app.
enum PageMessage: Equatable {
	/// The bridge started in this document, in `version`.
	case hello(version: Int)
	/// The values numbered `sequence` are applied and a frame with them is on screen.
	case ready(sequence: Int)
	/// At the pointer's point `at` the app gave, the page has the control whose box is `control`, or none; with the
	/// values numbered `sequence`.
	case pointer(sequence: Int, at: CGPoint, control: CGRect?)

	/// The message `body` holds, or `nil` for anything else (a trust boundary: whatever the page posted). The version
	/// is read first: in another one only `hello` is taken, whatever else it holds (its shape is that version's); in the
	/// app's version objects are closed, as the bridge's are.
	init?(body: Any) {
		guard let message = body as? [String: Any], let kind = message["kind"] as? String,
			let number = Self.number(message["version"]), let version = Int(exactly: number)
		else { return nil }
		guard version == HostBridge.version else {
			guard kind == "hello" else { return nil }
			self = .hello(version: version)
			return
		}
		switch kind {
		case "hello" where message.count == 2:
			self = .hello(version: version)
		case "ready" where message.count == 3:
			guard let sequence = Self.sequence(message["sequence"]) else { return nil }
			self = .ready(sequence: sequence)
		case "pointer" where message.count == 5:
			guard let sequence = Self.sequence(message["sequence"]), let at = Self.point(message["at"]) else { return nil }
			if message["control"] is NSNull {
				self = .pointer(sequence: sequence, at: at, control: nil)
			} else {
				guard let control = Self.rect(message["control"]) else { return nil }
				self = .pointer(sequence: sequence, at: at, control: control)
			}
		default:
			return nil
		}
	}

	/// A values number as the bridge has it: an integer from 0 to 2^53 - 1.
	private static func sequence(_ value: Any?) -> Int? {
		guard let number = number(value), let sequence = Int(exactly: number), sequence >= 0, sequence <= (1 << 53) - 1
		else { return nil }
		return sequence
	}

	/// A point as the bridge has it: a closed object of two lengths.
	private static func point(_ value: Any?) -> CGPoint? {
		guard let point = value as? [String: Any], point.count == 2, let x = length(point["x"]), let y = length(point["y"])
		else { return nil }
		return CGPoint(x: x, y: y)
	}

	/// A box as the bridge has it: a closed object of four lengths.
	private static func rect(_ value: Any?) -> CGRect? {
		guard let rect = value as? [String: Any], rect.count == 4, let x = length(rect["x"]), let y = length(rect["y"]),
			let width = length(rect["width"]), let height = length(rect["height"])
		else { return nil }
		return CGRect(x: x, y: y, width: width, height: height)
	}

	/// A length as the bridge has it: a number from 0 to 100,000.
	private static func length(_ value: Any?) -> CGFloat? {
		guard let length = number(value) else { return nil }
		return length.isFinite && length >= 0 && length <= 100_000 ? CGFloat(length) : nil
	}

	/// A JSON number: they arrive as NSNumber, and a Bool is one too, but no number.
	private static func number(_ value: Any?) -> Double? {
		guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
		return number.doubleValue
	}
}

/// The bridge to one page: the safe areas in, the page's messages out.
@MainActor
final class HostBridge {
	/// The handler's name in the page: `window.webkit.messageHandlers.piHost`.
	static let handler = "piHost"
	/// The bridge's version the app speaks: in every message it sends, and the one it takes (`VERSION` in bridge.ts).
	nonisolated static let version = 1

	private let controller: WKUserContentController
	private let receiver = Receiver()
	/// The page the changes go to, once it exists.
	weak var page: WebPage?
	/// The Pi's page: messages from any other origin are dropped. None before the app connected.
	var origin: URL?
	/// The page's messages, from the main frame on the Pi's origin only.
	var onMessage: ((PageMessage) -> Void)?
	/// The safe areas given last, as JSON.
	private var current: String?
	/// The number of the values sent last: it grows with each, never starting again.
	private var sequence = 0
	/// The user script with the current values, once there are any.
	private var script: WKUserScript?
	/// The pointer still to give the page (`.some(nil)`: it left the area), while one given before is on its way.
	private var nextPointer: CGPoint??
	/// Whether a pointer given to the page is on its way.
	private var pointerOnItsWay = false

	/// The bridge on `configuration`'s content controller, before its page exists.
	init(configuration: inout WebPage.Configuration) {
		controller = configuration.userContentController
		controller.add(receiver, contentWorld: .page, name: Self.handler)
		receiver.receive = { [weak self] message in self?.received(message) }
	}

	/// Whether a message from a frame (`isMainFrame`, its origin's `scheme`, `host` and `port`) comes from the Pi at
	/// `origin`. WebKit gives a default port as 0, and an origin naming none has http's, 80 (the Pi's origin is http).
	nonisolated static func accepts(isMainFrame: Bool, scheme: String, host: String, port: Int, from origin: URL?) -> Bool {
		guard isMainFrame, let origin, scheme == origin.scheme, host == origin.host() else { return false }
		return (port == 0 ? 80 : port) == (origin.port ?? 80)
	}

	/// Gives `areas` to the page with a new number: the user script for documents that load from now on, and a message
	/// to the page.
	func update(_ areas: SafeAreas) {
		current = areas.json
		replaceScript()
		_ = send("safe-areas")
	}

	/// Asks a new document for `ready`: the current safe areas again, with a new number, which it returns (none before
	/// any values): the document's `ready` with that number or a later one is the first that can count for it.
	func show() -> Int? {
		send("show")
	}

	/// Puts the current values (numbered 0) in the user script, in the old one's place among the web view's user
	/// scripts: one that runs after it reads them.
	private func replaceScript() {
		guard let current else { return }
		let script = WKUserScript(
			source: "window.piHost = { version: \(Self.version), sequence: 0, safeAreas: \(current) };",
			injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page)
		var scripts = controller.userScripts
		if let index = scripts.firstIndex(where: { $0 === self.script }) {
			scripts[index] = script
		} else {
			scripts.append(script)
		}
		// WebKit removes user scripts only all at once.
		controller.removeAllUserScripts()
		scripts.forEach(controller.addUserScript)
		self.script = script
	}

	/// Numbers the current values anew and sends them to the page as a message of `kind`.
	private func send(_ kind: String) -> Int? {
		guard let current else { return nil }
		sequence += 1
		if let page {
			let arguments: [String: Any] = ["kind": kind, "version": Self.version, "json": current, "sequence": sequence]
			Task {
				// A document that went away meanwhile (a navigation) gets the user script instead.
				_ = try? await page.callJavaScript(Self.message, arguments: arguments, contentWorld: .page)
			}
		}
		return sequence
	}

	/// Gives the page the pointer's point in the titlebar area, or `nil` once it left it: the latest only, once the one
	/// before was delivered (a pointer moves faster than the page needs to hear of it).
	func pointer(_ at: CGPoint?) {
		nextPointer = .some(at)
		if !pointerOnItsWay { sendPointer() }
	}

	private func sendPointer() {
		guard let page, case .some(let at) = nextPointer else { return }
		nextPointer = nil
		pointerOnItsWay = true
		let point: Any = at.map { ["x": Double($0.x), "y": Double($0.y)] } ?? NSNull()
		Task {
			// A document that went away meanwhile gets the pointer at its next move, or after its `ready`.
			_ = try? await page.callJavaScript(Self.pointerMessage, arguments: ["version": Self.version, "at": point], contentWorld: .page)
			pointerOnItsWay = false
			sendPointer()
		}
	}

	/// What the app runs in the page for the pointer: the message alone (`window.piHost` holds the values only).
	static let pointerMessage = """
		window.dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "pointer", version, at } }));
		"""

	/// What the app runs in the page for a message: `window.piHost` kept current, then the message. Values older than
	/// the page has do not replace them (each send is a task of its own; one may run late): a bridge started later reads
	/// `window.piHost`. The message goes out all the same: the page ignores older values but answers a late `show`.
	static let message = """
		const safeAreas = JSON.parse(json);
		if (!(window.piHost && window.piHost.sequence >= sequence)) window.piHost = { version, sequence, safeAreas };
		window.dispatchEvent(new CustomEvent("pi-host", { detail: { kind, version, sequence, safeAreas } }));
		"""

	private func received(_ message: WKScriptMessage) {
		let frame = message.frameInfo
		let source = frame.securityOrigin
		guard Self.accepts(isMainFrame: frame.isMainFrame, scheme: source.protocol, host: source.host, port: source.port, from: origin),
			let parsed = PageMessage(body: message.body)
		else { return }
		onMessage?(parsed)
	}

	/// Holds the callback for WebKit, which keeps its message handlers.
	private final class Receiver: NSObject, WKScriptMessageHandler {
		var receive: ((WKScriptMessage) -> Void)?

		func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
			receive?(message)
		}
	}
}
