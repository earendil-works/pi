// The app's side of the host bridge, as far as the skeleton needs it (ERNDL-1084; the page's side and the wire format:
// `apps/p3/plugins/host-bridge/bridge.ts`; the whole bridge: ERNDL-1106):
//
// - The first safe areas go in as one line of data before any page script runs (`window.piHost = { safeAreas }`, a
//   user script at document start). It is replaced with every change, so a page loaded or reloaded later starts with
//   the current values.
// - A change sets `window.piHost.safeAreas` in the page and dispatches `pi-host` with the message: page code that
//   starts later (after an apply of the bridge plugin) reads the current values. It is sent again to each new document
//   (`resend`): one restored from the back-forward cache kept the values it had when it was left.
// - The page's messages arrive at the handler `piHost`, in the page's world, and are taken only from the main frame
//   on the Pi's own origin: frames inside the page and other sites get nothing through.
import Foundation
import WebKit

/// What the page tells the app.
enum PageMessage: Equatable {
	/// The bridge started in this document, in `version`: the document is p3's page with a bridge.
	case hello(version: Int)
	/// Its first frame with content is on screen: the app shows the page from now on.
	case ready
	/// Its controls in the titlebar area: the app drags the window from the rest of it.
	case controls([CGRect])

	/// Most controls a message may name: the bridge's `MAX_CONTROLS` (a page with more sends its whole titlebar area).
	static let maxControls = 200

	/// The message `body` holds, or `nil` for anything else (a trust boundary: whatever the page posted). Objects are
	/// closed, as the bridge's are.
	init?(body: Any) {
		guard let message = body as? [String: Any], let kind = message["kind"] as? String else { return nil }
		switch kind {
		case "hello" where message.count == 2:
			guard let number = Self.number(message["version"]), let version = Int(exactly: number) else { return nil }
			self = .hello(version: version)
		case "ready" where message.count == 1:
			self = .ready
		case "controls" where message.count == 2:
			guard let list = message["controls"] as? [Any], list.count <= Self.maxControls else { return nil }
			var rects: [CGRect] = []
			for item in list {
				guard let rect = item as? [String: Any], rect.count == 4, let x = Self.length(rect["x"]), let y = Self.length(rect["y"]),
					let width = Self.length(rect["width"]), let height = Self.length(rect["height"])
				else { return nil }
				rects.append(CGRect(x: x, y: y, width: width, height: height))
			}
			self = .controls(rects)
		default:
			return nil
		}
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
	/// The bridge's version the app speaks, in its safe areas and the `hello` it takes (`VERSION` in bridge.ts).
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

	/// Gives `areas` to the page: the user script for documents that load from now on, and a message to the page.
	func update(_ areas: SafeAreas) {
		let json = areas.json
		current = json
		controller.removeAllUserScripts()
		controller.addUserScript(WKUserScript(
			source: "window.piHost = { safeAreas: \(json) };", injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
		send(json)
	}

	/// Gives the current safe areas to a new document again: one restored from the back-forward cache missed changes.
	func resend() {
		if let current { send(current) }
	}

	private func send(_ json: String) {
		guard let page else { return }
		Task {
			// A document that went away meanwhile (a navigation) gets the user script instead.
			_ = try? await page.callJavaScript(Self.change, arguments: ["json": json], contentWorld: .page)
		}
	}

	/// What the app runs in the page for a change: `window.piHost` kept current, then the message.
	private static let change = """
		const safeAreas = JSON.parse(json);
		if (typeof window.piHost !== "object" || window.piHost === null) window.piHost = {};
		window.piHost.safeAreas = safeAreas;
		window.dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "safe-areas", safeAreas } }));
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
