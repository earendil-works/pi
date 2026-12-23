import Foundation
import OSLog
import PiCore
import WebKit

@MainActor
final class HostBridge {
	/// The handler's name in the page: `window.webkit.messageHandlers.piHost`.
	static let handler = "piHost"

	let outbox = BridgeOutbox()
	private let receiver = Receiver()
	var onMessage: ((PageMessage) -> Void)?
	var onNative: ((NativePageMessage) -> Void)?

	/// The bridge on the content controller of `configuration`, before its page exists.
	init(configuration: WKWebViewConfiguration) {
		configuration.userContentController.add(receiver, contentWorld: .page, name: Self.handler)
		receiver.receive = { [weak self] message in self?.received(message) }
	}

	/// Checks the origin inside the page, because WebKit may have replaced the document since the app made the call.
	static let script = """
		if (location.origin !== origin) return;
		window.dispatchEvent(new CustomEvent("pi-host", { detail: JSON.parse(json) }));
		"""

	private func received(_ message: WKScriptMessage) {
		let frame = message.frameInfo
		// Every frame can post to this handler. Only the Pi's own page speaks for the Pi.
		guard frame.isMainFrame, let origin = Origin(frame.securityOrigin), origin == outbox.origin else { return }
		switch NativePageMessage.read(message.body) {
		case .message(let native):
			onNative?(native)
			return
		case .report(let why):
			Logger.window.error("bridge: a malformed message from the page: \(why, privacy: .public)")
			return
		case .other: break
		}
		switch PageMessage.read(message.body) {
		case .message(let parsed): onMessage?(parsed)
		case .ignore: break
		case .report(let why):
			Logger.window.error("bridge: a malformed message from the page: \(why, privacy: .public)")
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

extension RoamWebView: BridgeOutbox.Page {
	@MainActor func runScript(_ message: HostMessage, origin: Origin) async throws {
		_ = try await callAsyncJavaScript(
			HostBridge.script, arguments: ["origin": origin.serialized, "json": message.phoneJSON], contentWorld: .page)
	}
}

extension RoamWebView: @MainActor PageSignIn.Evaluator {
	@MainActor func evaluate(_ script: String, arguments: sending [String: Any]) async throws -> Any? {
		try await callAsyncJavaScript(script, arguments: arguments, contentWorld: .page)
	}
}
