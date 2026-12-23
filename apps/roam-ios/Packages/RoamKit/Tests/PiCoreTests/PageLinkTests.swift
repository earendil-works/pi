import Foundation
import Testing

@testable import PiCore

@Suite struct PageLinkTests {
	private func link(_ route: String) throws -> PageLink? {
		PageLink(try #require(URL(string: "pi://open/studio\(route)")), scheme: "pi")
	}

	@Test func `a link gives its Pi and its route`() throws {
		let link = try #require(try link("/w/a?tab=1#top"))
		#expect(link.pi == "studio")
		#expect(link.route == "/w/a?tab=1#top")
	}

	@Test func `a route has at most the 2,048 characters the bridge takes`() throws {
		#expect(try link("/" + String(repeating: "x", count: 2_047)) != nil)
		#expect(try link("/" + String(repeating: "x", count: 2_048)) == nil)
		#expect(try link("/w#" + String(repeating: "x", count: 2_048)) == nil)
	}
}
