// The page's dialogs as sheets (PageDialogs.swift): a dialog of a frame on another origin says whose it is, the Pi's
// own say their message only; every dialog open on the page's window is answered with cancel once the page leaves it,
// also two at once (a file chooser does not hold the page's script, which may show a dialog meanwhile: Astra, review
// round 24). The file chooser itself is not here: ending an open panel's sheet ends the `swift test` process (measured,
// review round 24); in an app's process it answers cancel and the app goes on (Opus, review round 25), the path its
// sheet takes here too.

import AppKit
import Testing

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct PageDialogsTests {
		@Test func aDialogOfAFrameOnAnotherOriginSaysWhoseItIsThePisOwnNothing() {
			// Owner, 2026-12-03. Real frames: PiWindowModelTests.
			let pi = Origin(URL(string: "http://127.0.0.1:8789")!)
			let other = Origin(URL(string: "https://example.com")!)
			#expect(PageDialogs.heading(isMainFrame: true, origin: pi, pi: pi) == nil)
			#expect(PageDialogs.heading(isMainFrame: false, origin: pi, pi: pi) == nil, "a frame of the Pi's own")
			#expect(
				PageDialogs.heading(isMainFrame: false, origin: other, pi: pi)
					== "An embedded page at https://example.com says:")
			#expect(
				PageDialogs.heading(isMainFrame: false, origin: nil, pi: pi) == "An embedded page says:",
				"an opaque origin")
			// Before the app connected too (Opus and Astra, review round 34).
			#expect(PageDialogs.heading(isMainFrame: false, origin: nil, pi: nil) == "An embedded page says:")
			#expect(
				PageDialogs.heading(isMainFrame: false, origin: other, pi: nil)
					== "An embedded page at https://example.com says:")
		}

		@Test func everyDialogOpenOnTheWindowIsAnsweredWithCancelOnceThePageLeavesIt() async throws {
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
				defer: false)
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
}
