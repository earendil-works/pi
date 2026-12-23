// The deep link of a Pi's page (DeepLink.swift): `<scheme>://open/<pi id>/<route>` gives the Pi's id and the route, the
// route `/` when no path follows the id, the query and the fragment the route's, all as written (encoded), also with
// the scheme or the host in another case; refused, each for its reason: another scheme, another host (also one written
// encoded), a user (also an empty one with a password, or one that decodes to nothing), a port (also an empty one or
// one too large to read), no path (a query or nothing right after the host), a missing or empty id, an id with other
// characters (also an encoded one) or longer than 128 characters, a route starting `//`, one with a path segment that
// does not decode or decodes to a `/`, `\` or NUL (also one a combining mark follows), one with a `.` or `..` segment
// in its path (also encoded, in any case), one under Pi Roam's own `_pi-roam` or `_p4` (also encoded), and a URL longer
// than the cap; dots that are no segment, ones in the query or fragment, and Pi Roam's names elsewhere or in another
// case are a page's, as are a `/`, `\`, NUL or bytes that do not decode in the query or the fragment.

import Foundation
import Testing

@testable import PiCore

@Suite struct DeepLinkTests {
	/// The app's scheme in the tests.
	private static let scheme = "com.earendil.pi-roam.dev"
	/// A Pi id: a Radius server id.
	private static let id = "01a27dfb-bc79-7167-abde-65baaf6a6e4f"

	/// The deep link `text` is.
	private static func read(_ text: String) throws -> DeepLink {
		try DeepLink(try #require(URL(string: text)), scheme: scheme)
	}

	@Test(arguments: [
		("com.earendil.pi-roam.dev://open/\(id)/at/w/ws?app=pi.coding.app", id, "/at/w/ws?app=pi.coding.app"),
		("com.earendil.pi-roam.dev://open/\(id)", id, "/"),
		("com.earendil.pi-roam.dev://open/\(id)/", id, "/"),
		("com.earendil.pi-roam.dev://open/\(id)?app=x", id, "/?app=x"),
		("com.earendil.pi-roam.dev://open/\(id)#top", id, "/#top"),
		("com.earendil.pi-roam.dev://open/\(id)/w/my%20ws?tab=2&x=%2F#end", id, "/w/my%20ws?tab=2&x=%2F#end"),
		// Dots that are no segment of their own, a dot segment in the query or fragment, Pi Roam's names further down
		// or in another case: a page's.
		("com.earendil.pi-roam.dev://open/\(id)/w/.a/a./...?x=..#..", id, "/w/.a/a./...?x=..#.."),
		("com.earendil.pi-roam.dev://open/\(id)/w/_p4/_pi-roam", id, "/w/_p4/_pi-roam"),
		("com.earendil.pi-roam.dev://open/\(id)/_P4/x", id, "/_P4/x"),
		("com.earendil.pi-roam.dev://open/\(id)/_p4x/y", id, "/_p4x/y"),
		// A `/`, `\`, NUL or bytes that do not decode in the query or the fragment: the page's, not the router's.
		("com.earendil.pi-roam.dev://open/\(id)/w?a=%2F%5C%00%FF#%2F%FF", id, "/w?a=%2F%5C%00%FF#%2F%FF"),
		("com.earendil.pi-roam.dev://open/\(id)/w/%C3%A9", id, "/w/%C3%A9"),
		("COM.Earendil.PI-Roam.DEV://OPEN/\(id)/w", id, "/w"),
		("com.earendil.pi-roam.dev://open/studio_2.local-Mac/w", "studio_2.local-Mac", "/w"),
		(
			"com.earendil.pi-roam.dev://open/\(String(repeating: "a", count: 128))", String(repeating: "a", count: 128),
			"/"
		),
	])
	func `the deep link gives the Pi's id and the route, as written`(_ url: String, _ pi: String, _ route: String)
		throws
	{
		let link = try Self.read(url)
		#expect(link.pi == pi && link.route == route)
	}

	@Test(arguments: [
		("com.earendil.pi-roam://open/\(id)/w", "another scheme"),
		("https://open/\(id)/w", "another scheme"),
		("com.earendil.pi-roam.dev://close/\(id)/w", "not open"),
		("com.earendil.pi-roam.dev://%6Fpen/\(id)/w", "not open"),
		("com.earendil.pi-roam.dev:open/\(id)/w", "not open"),
		("com.earendil.pi-roam.dev://user@open/\(id)/w", "not just open and its path"),
		("com.earendil.pi-roam.dev://user:secret@open/\(id)/w", "not just open and its path"),
		("com.earendil.pi-roam.dev://:secret@open/\(id)/w", "not just open and its path"),
		("com.earendil.pi-roam.dev://%FF@open/\(id)/w", "not just open and its path"),
		("com.earendil.pi-roam.dev://open:80/\(id)/w", "not just open and its path"),
		("com.earendil.pi-roam.dev://open:99999999999999999999/\(id)/w", "not just open and its path"),
		("com.earendil.pi-roam.dev://open:/\(id)/w", "not just open and its path"),
		("com.earendil.pi-roam.dev://open", "not just open and its path"),
		("com.earendil.pi-roam.dev://open?pi=\(id)", "not just open and its path"),
		("com.earendil.pi-roam.dev://open#\(id)", "not just open and its path"),
		("com.earendil.pi-roam.dev://open/", "no Pi id"),
		("com.earendil.pi-roam.dev://open//w", "no Pi id"),
		("com.earendil.pi-roam.dev://open/?app=x", "no Pi id"),
		("com.earendil.pi-roam.dev://open/%30\(id.dropFirst())/w", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/a%2Fb/w", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/%FF/w", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/my%20pi/w", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/pi:1/w", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/pi~1/w", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/%C3%A9/w", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/\(String(repeating: "a", count: 129))", "not a Pi id"),
		("com.earendil.pi-roam.dev://open/\(id)//w", "not a route"),
		("com.earendil.pi-roam.dev://open/\(id)//", "not a route"),
		("com.earendil.pi-roam.dev://open/\(id)/.", "a dot segment"),
		("com.earendil.pi-roam.dev://open/\(id)/..", "a dot segment"),
		("com.earendil.pi-roam.dev://open/\(id)/w/../_p4/x", "a dot segment"),
		("com.earendil.pi-roam.dev://open/\(id)/w/./x?q", "a dot segment"),
		("com.earendil.pi-roam.dev://open/\(id)/%2e%2E/x", "a dot segment"),
		("com.earendil.pi-roam.dev://open/\(id)/w/%2E", "a dot segment"),
		("com.earendil.pi-roam.dev://open/\(id)/.%2e/", "a dot segment"),
		("com.earendil.pi-roam.dev://open/\(id)/_p4/signed-in", "Pi Roam's own route"),
		("com.earendil.pi-roam.dev://open/\(id)/_pi-roam/x?y", "Pi Roam's own route"),
		("com.earendil.pi-roam.dev://open/\(id)/_p4", "Pi Roam's own route"),
		("com.earendil.pi-roam.dev://open/\(id)/%5Fp4/x", "Pi Roam's own route"),
		("com.earendil.pi-roam.dev://open/\(id)/_pi%2Droam/x", "Pi Roam's own route"),
		("com.earendil.pi-roam.dev://open/\(id)/%FF", "a segment that does not decode"),
		("com.earendil.pi-roam.dev://open/\(id)/w/%C3", "a segment that does not decode"),
		("com.earendil.pi-roam.dev://open/\(id)/w/a%E2%82/b", "a segment that does not decode"),
		("com.earendil.pi-roam.dev://open/\(id)/w/a%2Fb", "a segment with a /, \\ or NUL"),
		("com.earendil.pi-roam.dev://open/\(id)/%2f", "a segment with a /, \\ or NUL"),
		("com.earendil.pi-roam.dev://open/\(id)/w/a%5Cb", "a segment with a /, \\ or NUL"),
		("com.earendil.pi-roam.dev://open/\(id)/w/%00", "a segment with a /, \\ or NUL"),
		// A combining mark after them: one character, its first scalar the `/` or `\`.
		("com.earendil.pi-roam.dev://open/\(id)/w/a%2F%CC%81b", "a segment with a /, \\ or NUL"),
		("com.earendil.pi-roam.dev://open/\(id)/w/a%5C%CC%81b", "a segment with a /, \\ or NUL"),
	])
	func `any other URL is refused for its reason`(_ url: String, _ reason: String) throws {
		#expect(throws: LinkFailure.refused(reason)) { try Self.read(url) }
	}

	@Test func `a URL longer than the cap is refused, one at the cap taken`() throws {
		let start = "\(Self.scheme)://open/\(Self.id)/w/"
		let tail = String(repeating: "a", count: DeepLink.maxLength - start.count)
		#expect(try Self.read(start + tail).route == "/w/" + tail)
		#expect(throws: LinkFailure.refused("longer than 8192 characters")) { try Self.read(start + tail + "a") }
	}
}
