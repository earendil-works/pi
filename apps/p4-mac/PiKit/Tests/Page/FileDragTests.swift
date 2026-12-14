// The files a drag carries out of the page (FileDrag.swift), without a drag: a file's address is asked of the page
// (`download`, numbered), and its answer counts only as an address on the Pi's origin; a document that goes away
// answers its asks with none. A drag itself, through WebKit and Finder, is the person's to try.

import Foundation
import Testing
import WebKit

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct FileDragTests {
	let origin = Origin(scheme: "http", host: "127.0.0.1", port: 8789)!

	/// The window's drag of files over `page`, on the Pi's origin.
	private func drag(over page: AskedPage) -> FileDrag {
		let outbox = BridgeOutbox()
		outbox.page = page
		outbox.origin = origin
		return FileDrag(outbox: outbox, origin: { [origin] in origin }, isPage: { _ in true })
	}

	@Test func `a file's address is asked of the page, and its answer on the Pi's origin is the address`() async throws
	{
		let page = AskedPage()
		let drag = drag(over: page)
		async let address = drag.address(of: "1.1")
		try await until("the ask runs") { page.asks == [1] }
		drag.answered(ask: 1, url: "http://127.0.0.1:8789/x/pi.files/download/w/m/a.txt?s=1")
		#expect(await address == URL(string: "http://127.0.0.1:8789/x/pi.files/download/w/m/a.txt?s=1"))
	}

	@Test(arguments: [
		"https://elsewhere.example/a.txt", "http://127.0.0.1:8790/a.txt", "file:///etc/passwd", "not an address",
	])
	func `an answer off the Pi's origin is no address`(url: String) async throws {
		let page = AskedPage()
		let drag = drag(over: page)
		async let address = drag.address(of: "1.1")
		try await until("the ask runs") { page.asks == [1] }
		drag.answered(ask: 1, url: url)
		#expect(await address == nil)
	}

	@Test func `the page's none, and a document gone away, are no address`() async throws {
		let page = AskedPage()
		let drag = drag(over: page)
		async let first = drag.address(of: "1.1")
		try await until("the first ask runs") { page.asks == [1] }
		drag.answered(ask: 1, url: nil)
		#expect(await first == nil)
		async let second = drag.address(of: "1.2")
		try await until("the second ask runs") { page.asks == [1, 2] }
		drag.reset()
		#expect(await second == nil)
		// An answer after it counts for nothing.
		drag.answered(ask: 2, url: "http://127.0.0.1:8789/a.txt")
	}
}

/// A page that runs the app's scripts at once and records the asks for an address by number.
private final class AskedPage: BridgeOutbox.Page {
	var asks: [Int] = []

	func runScript(_ message: HostMessage, origin: Origin) async throws {
		if case .download(let ask, _) = message { asks.append(ask) }
	}
}
