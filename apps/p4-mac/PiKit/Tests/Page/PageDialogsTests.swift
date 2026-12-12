// The page's dialogs as sheets (PageDialogs.swift): a dialog of a frame on another origin says whose it is, the Pi's
// own say their message only; every dialog open on the page's window is answered with cancel once the page leaves it,
// also two at once (a file chooser does not hold the page's script, which may show a dialog meanwhile: Astra, review
// round 24). The file chooser itself is not here: ending an open panel's sheet ends the `swift test` process (measured,
// review round 24); in an app's process it answers cancel and the app goes on (Opus, review round 25), the path its
// sheet takes here too. The page's script gets what the person pressed, through a real page: a confirm's OK true and
// Cancel false, a prompt's OK the text in its field (its default text first) and Cancel null.

import AppKit
import Testing
import WebKit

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

		/// A dialog of the page's script and the button the person presses on it.
		enum Answer: CaseIterable {
			case confirmOK, confirmCancel, promptOK, promptCancel

			/// The script showing the dialog, its result as JSON.
			var script: String {
				switch self {
				case .confirmOK, .confirmCancel: "return JSON.stringify(confirm('Sure?'))"
				case .promptOK, .promptCancel: "return JSON.stringify(prompt('Name?', 'Pi'))"
				}
			}

			/// The button pressed.
			var button: String {
				switch self {
				case .confirmOK, .promptOK: "OK"
				case .confirmCancel, .promptCancel: "Cancel"
				}
			}

			/// What the script gets: for a prompt answered OK, the text typed in its field.
			var result: String {
				switch self {
				case .confirmOK: "true"
				case .confirmCancel: "false"
				case .promptOK: #""typed""#
				case .promptCancel: "null"
				}
			}
		}

		@Test(arguments: Answer.allCases)
		func `the page's script gets the button pressed, and a prompt the text typed`(answer: Answer) async throws {
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
				defer: false)
			window.isReleasedWhenClosed = false
			window.orderBack(nil)
			let dialogs = PageDialogs()
			dialogs.window = window
			// No dialog comes to the window after the test: one still open is answered with cancel.
			defer {
				dialogs.window = nil
				for left in window.sheets { window.endSheet(left, returnCode: .abort) }
				window.orderOut(nil)
			}
			let page = WebPage(dialogPresenter: dialogs)
			for try await _ in page.load(html: "<p>Dialogs</p>") {}
			var results: [String?] = []
			Task { results.append(try? await page.callJavaScript(answer.script) as? String) }
			try await until("the dialog on the window") { window.sheets.count == 1 }
			let sheet = try #require(window.sheets.first?.contentView)
			let fields = sheet.descendants(NSTextField.self).filter(\.isEditable)
			switch answer {
			case .confirmOK, .confirmCancel:
				try #require(fields.isEmpty)
			case .promptOK, .promptCancel:
				// Its default text in it.
				try #require(fields.count == 1)
				#expect(fields[0].stringValue == "Pi")
				fields[0].stringValue = "typed"
			}
			try #require(sheet.descendants(NSButton.self).first { $0.title == answer.button }).performClick(nil)
			try await until("the script answered") { !results.isEmpty }
			#expect(results == [answer.result])
		}
	}
}

extension NSView {
	/// The views of `type` in this view's subtree, this one included.
	fileprivate func descendants<View: NSView>(_ type: View.Type) -> [View] {
		[self as? View].compactMap { $0 } + subviews.flatMap { $0.descendants(type) }
	}
}
