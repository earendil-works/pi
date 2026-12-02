// The page's dialogs as sheets (PageDialogs.swift): every dialog open on the page's window is answered with cancel once
// the page leaves it, also two at once (a file chooser does not hold the page's script, which may show a dialog
// meanwhile: Astra, review round 24). The file chooser itself is not here: ending an open panel's sheet ends the `swift
// test` process (measured, review round 24); in an app's process it answers cancel and the app goes on (Opus, review
// round 25), the path its sheet takes here too.
import AppKit
import Testing
@testable import PiKit

@Suite(.serialized) @MainActor struct PageDialogsTests {
	@Test func everyDialogOpenOnTheWindowIsAnsweredWithCancelOnceThePageLeavesIt() async throws {
		_ = NSApplication.shared
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
		window.isReleasedWhenClosed = false
		window.orderBack(nil)
		defer {
			for left in window.sheets { window.endSheet(left, returnCode: .abort) }
			window.orderOut(nil)
		}
		let dialogs = PageDialogs()
		dialogs.window = window
		var answers: [NSApplication.ModalResponse] = []
		for _ in 0..<2 {
			Task { answers.append(await dialogs.sheet(NSAlert())) }
		}
		try await until("both on the window") { window.sheets.count == 2 }
		dialogs.window = nil
		try await until("both answered") { answers.count == 2 }
		#expect(answers == [.cancel, .cancel])
		#expect(window.sheets.isEmpty)
	}
}
