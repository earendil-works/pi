import Foundation
import OSLog
import WebKit

/// The host bridge's WebKit side for one page (ERNDL-1474): the page's messages in, the app's scripts out.
///
/// The page's messages arrive at the handler `piHost`, in the page's world, and are taken only from the main frame on
/// the Pi's own origin: frames inside the page and other sites get nothing through. Each is read as the wire format
/// says (HostBridgeWire.swift); a known kind that does not fit is ignored and logged. The app's messages go out
/// through the outbox (BridgeOutbox.swift), each a script WebKit runs in the page (`runScript`).
@MainActor
final class HostBridge {
	/// The handler's name in the page: `window.webkit.messageHandlers.piHost`.
	static let handler = "piHost"

	/// The app's messages to the page: give it the page (`outbox.page`) once it exists.
	let outbox = BridgeOutbox()
	private let receiver = Receiver()
	/// The Pi's page: messages from any other origin are dropped, and none go to a document on another.
	///
	/// None before the app connected. Each setting is a sign-in anew for the outbox: its messages waiting to go out
	/// go nowhere.
	var origin: URL? {
		didSet { outbox.origin = origin.flatMap(Origin.init) }
	}
	/// The page's messages, from the main frame on the Pi's origin only.
	var onMessage: ((PageMessage) -> Void)?

	/// The bridge on the content controller of `configuration`, before its page exists.
	init(configuration: inout WebPage.Configuration) {
		configuration.userContentController.add(receiver, contentWorld: .page, name: Self.handler)
		receiver.receive = { [weak self] message in self?.received(message) }
	}

	/// Whether a message from a frame (`isMainFrame`, on `origin`, none if opaque) comes from the Pi at `pi`.
	nonisolated static func accepts(isMainFrame: Bool, origin: Origin?, from pi: Origin?) -> Bool {
		isMainFrame && origin != nil && origin == pi
	}

	/// What the app runs in the page for a message: `pi-host` with it, in a document on the Pi's origin
	/// only (`origin`: `Origin.serialized`).
	///
	/// It runs in the main frame. The guard uses nothing the page can replace: `location` is unforgeable, a page's own
	/// `URL` is not.
	static let script = """
		if (location.origin !== origin) return;
		window.dispatchEvent(new CustomEvent("pi-host", { detail: JSON.parse(json) }));
		"""

	private func received(_ message: WKScriptMessage) {
		let frame = message.frameInfo
		guard
			Self.accepts(isMainFrame: frame.isMainFrame, origin: Origin(frame.securityOrigin), from: outbox.origin)
		else {
			return
		}
		switch PageMessage.read(message.body) {
		case .message(let parsed):
			onMessage?(parsed)
		case .ignore:
			break
		case .report(let why):
			Logger.bridge.error("bridge: a malformed message from the page: \(why, privacy: .public)")
		}
	}

	/// Holds the callback for WebKit, which keeps its message handlers.
	private final class Receiver: NSObject, WKScriptMessageHandler {
		var receive: ((WKScriptMessage) -> Void)?

		func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
			receive?(message)
		}
	}
}

extension WebPage: BridgeOutbox.Page {
	/// Runs the bridge's script (`HostBridge.script`) for `message`, in a document on `origin` only.
	///
	/// - Throws: The script failed: its document went away under it, its process ended, or the page broke what it
	///   uses.
	func runScript(_ message: HostMessage, origin: Origin) async throws {
		_ = try await callJavaScript(
			HostBridge.script, arguments: ["origin": origin.serialized, "json": message.json], contentWorld: .page)
	}
}

extension WebPage: PageSignIn.Evaluator {
	/// Runs `script` in the page's main frame and world (`callJavaScript`).
	///
	/// - Throws: The script threw, or its document went away under it.
	func evaluate(_ script: String, arguments: sending [String: Any]) async throws -> Any? {
		try await callJavaScript(script, arguments: arguments)
	}
}
