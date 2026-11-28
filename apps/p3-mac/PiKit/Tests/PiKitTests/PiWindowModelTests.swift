// The window's model (PiWindowModel.swift) with its real WebPage against a stand-in Pi (TestPi.swift): the page stays
// covered after its document committed and finished loading, until it says it rendered, and again for each new
// document (a reload); a document that is being navigated away from cannot show itself; a Pi that went away is asked
// for again, and the document it showed is trusted no more: its `rendered` does not show it.
import AppKit
import Foundation
import Testing
import WebKit
@testable import PiKit

@Suite(.serialized) @MainActor struct PiWindowModelTests {
	/// A model showing `pi` in a window of its own, running until `body` returns.
	private func running(_ pi: TestPi, _ body: (PiWindowModel) async throws -> Void) async throws {
		_ = NSApplication.shared
		let model = PiWindowModel(dataDirectory: pi.dataDirectory)
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
			backing: .buffered, defer: false)
		model.attach(to: window)
		let task = Task { await model.run() }
		defer {
			task.cancel()
			NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window)
		}
		try await body(model)
	}

	/// Waits up to 10 s until `done` holds.
	private func until(_ what: Comment, _ done: () -> Bool) async throws {
		let deadline = ContinuousClock.now + .seconds(10)
		while !done() {
			guard ContinuousClock.now < deadline else {
				Issue.record("not within 10 s: \(what)")
				return
			}
			try await Task.sleep(for: .milliseconds(10))
		}
	}

	/// What the page does once it rendered.
	private func rendered(_ model: PiWindowModel) async throws {
		_ = try await model.page.callJavaScript("window.webkit.messageHandlers.piHost.postMessage({ kind: 'rendered' })")
	}

	@Test func thePageStaysCoveredUntilItsDocumentSaysItRenderedAndAgainAfterAReload() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model in
			try await until("the owner link loaded") { !model.page.isLoading && model.page.url?.port == pi.port }
			#expect(!model.pageShown, "a loaded document that has not rendered stays covered")
			try await rendered(model)
			#expect(model.pageShown)
			for try await _ in model.page.reload() {}
			try await until("the reload committed") { !model.pageShown }
			try await rendered(model)
			#expect(model.pageShown)
		}
	}

	@Test func aDocumentBeingNavigatedAwayFromCannotShowItself() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model in
			try await until("the owner link loaded") { !model.page.isLoading && model.page.url?.port == pi.port }
			// The page goes elsewhere on the Pi; the answer is held, so the navigation stays provisional.
			pi.hold(true)
			let next = Task { for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {} }
			try await until("the navigation started") { model.page.isLoading }
			try await rendered(model)
			#expect(!model.pageShown, "the outgoing document's rendered shows nothing")
			pi.hold(false)
			try await next.value
			try await rendered(model)
			#expect(model.pageShown)
		}
	}

	@Test func aPiThatWentAwayIsAskedForAgainAndItsDocumentIsTrustedNoMore() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model in
			try await until("the owner link loaded") { !model.page.isLoading && model.page.url?.port == pi.port }
			try await rendered(model)
			#expect(model.pageShown)
			pi.stop()
			// The reload fails: nobody answers at the Pi's port.
			await #expect(throws: WebPage.NavigationError.self) { for try await _ in model.page.reload() {} }
			try await until("asking for the Pi again") { model.waitingForPi }
			#expect(!model.pageShown)
			try await rendered(model)
			#expect(!model.pageShown, "the document of a Pi that went away is not shown")
		}
	}
}
