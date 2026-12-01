// The page's dialogs (alert, confirm, prompt, the file picker) as the app's own sheets on the page's window, where a
// browser would draw its own.
import AppKit
import WebKit

@MainActor
final class PageDialogs: WebPage.DialogPresenting {
	/// The page's window; a page loads only after it is set.
	weak var window: NSWindow?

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
		return await panel.beginSheetModal(for: window) == .OK ? .selected(panel.urls) : .cancel
	}

	private func alert(_ message: String, buttons: [String]) -> NSAlert {
		let alert = NSAlert()
		alert.messageText = message
		for title in buttons { alert.addButton(withTitle: title) }
		return alert
	}

	/// Shows `alert` as a sheet on the page's window and gives the button pressed (none once the window went).
	private func sheet(_ alert: NSAlert) async -> NSApplication.ModalResponse {
		guard let window else { return .cancel }
		return await alert.beginSheetModal(for: window)
	}
}
