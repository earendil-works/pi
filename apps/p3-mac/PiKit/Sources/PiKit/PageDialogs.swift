// The page's dialogs (alert, confirm, prompt, the file picker) as the app's own sheets on the page's window, where a
// browser would draw its own. The page's script waits for the answer: a dialog still open when the page leaves its
// window (the window closed) is answered with cancel (Astra, review round 23: else the page waited for good), and so is
// one whose document another replaced or whose process ended (Astra, review round 25: it stayed over the new page).
import AppKit
import WebKit

@MainActor
final class PageDialogs: WebPage.DialogPresenting {
	/// The window the current document's dialogs come to: none while no document of the signed-in Pi is current (the
	/// window model's; a dialog asked for then is answered with cancel). The dialogs open on the window before are
	/// answered with cancel.
	weak var window: NSWindow? {
		didSet { if window !== oldValue { cancelOpen() } }
	}

	/// The page's dialogs open now, each a sheet on `parent`, the newest last: a file chooser does not hold the page's
	/// script, which may show a dialog meanwhile (Astra, review round 24).
	private var open: [(sheet: NSWindow, parent: NSWindow)] = []

	func handleJavaScriptAlert(message: String, initiatedBy frame: WebPage.FrameInfo) async {
		_ = await sheet(alert(message, buttons: [String(localized: "OK", bundle: .module)]))
	}

	func handleJavaScriptConfirm(message: String, initiatedBy frame: WebPage.FrameInfo) async -> WebPage.JavaScriptConfirmResult {
		let buttons = [String(localized: "OK", bundle: .module), String(localized: "Cancel", bundle: .module)]
		return await sheet(alert(message, buttons: buttons)) == .alertFirstButtonReturn ? .ok : .cancel
	}

	func handleJavaScriptPrompt(message: String, defaultText: String?, initiatedBy frame: WebPage.FrameInfo) async
		-> WebPage.JavaScriptPromptResult
	{
		let buttons = [String(localized: "OK", bundle: .module), String(localized: "Cancel", bundle: .module)]
		let prompt = alert(message, buttons: buttons)
		let field = NSTextField(string: defaultText ?? "")
		field.frame = NSRect(x: 0, y: 0, width: 260, height: 22)
		prompt.accessoryView = field
		prompt.window.initialFirstResponder = field
		return await sheet(prompt) == .alertFirstButtonReturn ? .ok(field.stringValue) : .cancel
	}

	func handleFileInputPrompt(parameters: WKOpenPanelParameters, initiatedBy frame: WebPage.FrameInfo) async
		-> WebPage.FileInputPromptResult
	{
		guard let window else { return .cancel }
		let panel = NSOpenPanel()
		panel.allowsMultipleSelection = parameters.allowsMultipleSelection
		panel.canChooseDirectories = parameters.allowsDirectories
		panel.canChooseFiles = true
		let response = await opened(panel, on: window) { await panel.beginSheetModal(for: window) }
		return response == .OK ? .selected(panel.urls) : .cancel
	}

	private func alert(_ message: String, buttons: [String]) -> NSAlert {
		let alert = NSAlert()
		alert.messageText = message
		for title in buttons { alert.addButton(withTitle: title) }
		return alert
	}

	/// Shows `alert` as a sheet on the page's window and gives the button pressed (none once the window went).
	func sheet(_ alert: NSAlert) async -> NSApplication.ModalResponse {
		guard let window else { return .cancel }
		return await opened(alert.window, on: window) { await alert.beginSheetModal(for: window) }
	}

	/// The answer of `sheet` on `parent`, which `begin` shows; open until then.
	private func opened(
		_ sheet: NSWindow, on parent: NSWindow, _ begin: () async -> NSApplication.ModalResponse
	) async -> NSApplication.ModalResponse {
		open.append((sheet, parent))
		defer { open.removeAll { $0.sheet === sheet } }
		return await begin()
	}

	/// Answers the dialogs open now with cancel, the one on top first: their document is gone (another one replaced
	/// it, its process ended) or left the window.
	func cancelOpen() {
		let dialogs = open
		open = []
		for dialog in dialogs.reversed() { dialog.parent.endSheet(dialog.sheet, returnCode: .cancel) }
	}
}
