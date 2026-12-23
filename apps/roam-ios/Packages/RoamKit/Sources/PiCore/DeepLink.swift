// The URL of the app's scheme that opens a Pi's page in the app (a deep link): `<bundle id>://open/<pi id>/<route>`,
// e.g. `com.earendil.pi-roam.dev://open/01a27dfb-bc79-7167-abde-65baaf6a6e4f/at/w/ws?app=pi.coding.app` (the route
// `/at/w/ws?app=pi.coding.app`), the app's URL scheme being its bundle identifier (App/Info.plist's
// `CFBundleURLTypes`). Planned, not built yet: an "Open in Pi" offer beside a shared Pi's link, made by the Radius
// shell or by the radius plugin's page; either may offer the public app's scheme (`com.earendil.pi-roam`) and the dev
// app's (`com.earendil.pi-roam.dev`), for whichever app the person has. Until then a deep link comes only from whoever
// writes one (`open`, a test). It names the Pi by its id, not by a link to it (owner): the offer knows the Pi's id, a
// relay's address for it is the relay's own, and the app never reads a link.
//
// A trust boundary: any page or app may open such a URL, so it is read strictly, its components as written (encoded):
// the scheme the app's bundle id (in any case, as macOS matches schemes), the host `open` as written, no user (a
// password comes with one, if only an empty one) and no port (also no empty or overflowing one, which reads as none):
// the path right after the host. Its first segment is the Pi's id (`isPiID`: letters, digits, `.`, `_` and `-`, 1 to
// 128 characters, so nothing percent-encoded); the rest of the path, with the query and the fragment as written, is the
// route (`/` when no path follows the id), the whole URL at most `maxLength` characters. A route is a page's
// (`checkRoute`): none starting `//`, no path segment that does not decode or decodes to a `/`, `\` or NUL, no `.` or
// `..` segment, and no first segment `_pi-roam` or `_p4` (Pi Roam's own), segments decoded (`%2e` is `.`). Anything
// else is `refused` (LinkOpener.swift: logged, never shown, never acted on). The app reads neither further: it asks the
// default Pi which Pi the id names (PiLookUp.swift) and opens that Pi at the route.

import Foundation

/// A deep link of the app: the Pi it names and the route of the page to open.
struct DeepLink: Equatable, Sendable {
	/// The Pi's id, as written: letters, digits, `.`, `_` and `-`.
	let pi: String
	/// The route of the page: a path starting with `/`, with its query and fragment, as written (encoded).
	let route: String

	/// The longest URL the app reads, in characters (a URL's text is ASCII): far above any route, far below what would
	/// cost.
	static let maxLength = 8192

	/// The deep link `url` is, given to the app whose URL scheme is `scheme` (its bundle identifier); `refused` if it
	/// is none.
	init(_ url: URL, scheme: String) throws(LinkFailure) {
		guard url.absoluteString.utf8.count <= Self.maxLength else {
			throw .refused("longer than \(Self.maxLength) characters")
		}
		guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw .refused("no URL") }
		guard parts.scheme?.lowercased() == scheme.lowercased() else { throw .refused("another scheme") }
		guard parts.percentEncodedHost?.lowercased() == "open" else { throw .refused("not open") }
		// The host followed by its path at once: no port between, also no empty or overflowing one (which reads as
		// none).
		guard parts.percentEncodedUser == nil, let text = parts.string,
			let host = parts.rangeOfHost, text[host.upperBound...].hasPrefix("/")
		else { throw .refused("not just open and its path") }
		let path = parts.percentEncodedPath.dropFirst()
		let id = path.prefix { $0 != "/" }
		guard !id.isEmpty else { throw .refused("no Pi id") }
		guard Self.isPiID(id) else { throw .refused("not a Pi id") }
		let rest = path.dropFirst(id.count)
		try Self.checkRoute(rest)
		pi = String(id)
		route =
			(rest.isEmpty ? "/" : String(rest)) + (parts.percentEncodedQuery.map { "?" + $0 } ?? "")
			+ (parts.percentEncodedFragment.map { "#" + $0 } ?? "")
	}

	/// Checks that the route's path `path` (as written, after the id) is a page's, else `refused`.
	///
	/// The default Pi refuses the same routes (`pi-look-up`); the app checks them at its own trust boundary.
	private static func checkRoute(_ path: Substring) throws(LinkFailure) {
		// A page would read a route starting `//` as another host.
		guard !path.hasPrefix("//") else { throw .refused("not a route") }
		// Decoded as the default Pi's router decodes them (`.`, `%2E` and `%2e` alike), which refuses a segment that
		// does not decode or decodes to a `/`, `\` or NUL.
		var segments: [String] = []
		for segment in path.split(separator: "/", omittingEmptySubsequences: false).dropFirst() {
			guard let decoded = segment.removingPercentEncoding else {
				throw .refused("a segment that does not decode")
			}
			// By scalar: a `/` followed by a combining mark is one character, not equal to `/`.
			guard !decoded.unicodeScalars.contains(where: { $0 == "/" || $0 == "\\" || $0 == "\0" }) else {
				throw .refused("a segment with a /, \\ or NUL")
			}
			segments.append(decoded)
		}
		guard !segments.contains(where: { $0 == "." || $0 == ".." }) else { throw .refused("a dot segment") }
		guard segments.first != "_pi-roam", segments.first != "_p4" else { throw .refused("Pi Roam's own route") }
	}

	/// Whether `id` is a Pi's id the app asks about: letters, digits, `.`, `_` and `-` (ASCII), 1 to 128 of them.
	private static func isPiID(_ id: Substring) -> Bool {
		id.count <= 128
			&& id.utf8.allSatisfy { byte in
				switch byte {
				case UInt8(ascii: "a")...UInt8(ascii: "z"), UInt8(ascii: "A")...UInt8(ascii: "Z"),
					UInt8(ascii: "0")...UInt8(ascii: "9"), UInt8(ascii: "."), UInt8(ascii: "_"), UInt8(ascii: "-"):
					true
				default: false
				}
			}
	}
}
