// Where a page of a Pi is (PageRoute.swift): a route and its address on the Pi's origin (a route's `//` is a path, not
// a host), none under `/_p4/` or `/_pi-roam/`; the Pi's own pages are those on its origin (OriginTests.swift), none before the app
// connected; where Back and Forward may go: a page of the Pi on its origin now, not the sign-in's document, another
// origin's page (a Pi started again on another port), nor an `about:` page.

import Foundation
import Testing

@testable import PiKit

@Suite struct PageRouteTests {
	private let origin = URL(string: "http://127.0.0.1:8789")!

	@Test func `a route's address on the Pi's origin, and the route of a page`() {
		#expect(PageRoute.address(of: "/w/pi?x=1#y", on: origin).absoluteString == "http://127.0.0.1:8789/w/pi?x=1#y")
		#expect(
			PageRoute.address(of: "//notes/today", on: origin).absoluteString == "http://127.0.0.1:8789//notes/today",
			"a path, not a host")
		#expect(PageRoute.route(of: URL(string: "http://127.0.0.1:8789/w/pi?x=1#y")!) == "/w/pi?x=1#y")
		#expect(PageRoute.route(of: URL(string: "http://127.0.0.1:8789")!) == "/")
		#expect(PageRoute.route(of: URL(string: "http://127.0.0.1:8789/_p4/signed-in")!) == nil)
	}

	@Test(arguments: ["notes", "", "@elsewhere.example/w", "?tab=2", ":8790/w"])
	func `a route that is no path on the origin is the origin's root`(route: String) {
		#expect(PageRoute.address(of: route, on: origin).absoluteString == "http://127.0.0.1:8789/")
	}

	@Test func `the sign-in's document is p4's path on the origin, and no route`() {
		let document = PageRoute.signInDocument(on: origin)
		#expect(document.absoluteString == "http://127.0.0.1:8789/_p4/signed-in")
		#expect(PageRoute.isSignInDocument(document, of: origin))
		#expect(!PageRoute.isRoute("/_p4/signed-in") && !PageRoute.isRoute("/_p4/sign-in/owner/x"))
		#expect(PageRoute.isRoute("/w/_p4/x") && PageRoute.isRoute("/_p4"))
		// Pi Roam's own prefix, which it serves beside the old one: no route either.
		#expect(!PageRoute.isRoute("/_pi-roam/signed-in") && !PageRoute.isRoute("/_pi-roam/sign-in/owner/x"))
		#expect(PageRoute.isRoute("/w/_pi-roam/x") && PageRoute.isRoute("/_pi-roam"))
		#expect(PageRoute.route(of: URL(string: "http://127.0.0.1:8789/_pi-roam/invite/x")!) == nil)
	}

	@Test(arguments: [
		("http://127.0.0.1:8789/w/x", "http://127.0.0.1:8789", true),
		("http://127.0.0.1:8790/", "http://127.0.0.1:8789", false),
		("http://localhost:8789/", "http://127.0.0.1:8789", false),
		("https://127.0.0.1:8789/", "http://127.0.0.1:8789", false),
		("http://127.0.0.1:8789/", nil, false),
	])
	func `a page is the Pi's own only on its origin`(page: String, pi: String?, own: Bool) throws {
		let url = try #require(URL(string: page))
		#expect(PageRoute.sameOrigin(url, pi.flatMap { URL(string: $0) }) == own)
	}

	@Test func `a page of the Pi on its origin is a page to go to`() {
		#expect(PageRoute.isPage(URL(string: "http://127.0.0.1:8789/w/a?tab=2")!, of: origin))
		#expect(PageRoute.isPage(URL(string: "http://127.0.0.1:8789/")!, of: origin))
	}

	@Test func `the sign-in's document is none to go to`() {
		#expect(!PageRoute.isPage(URL(string: "http://127.0.0.1:8789/_p4/signed-in")!, of: origin))
		#expect(PageRoute.isSignInDocument(URL(string: "http://127.0.0.1:8789/_p4/signed-in")!, of: origin))
	}

	@Test func `another origin's page and an about page are no step`() {
		#expect(!PageRoute.isPage(URL(string: "http://127.0.0.1:9001/w/a")!, of: origin))
		#expect(!PageRoute.isPage(URL(string: "about:blank")!, of: origin))
	}
}
