// Where a page of a Pi is: its route (the path, query and fragment of a page on the Pi's origin, as the window keeps it
// and loads it again), the address a route has on the Pi's origin, and Pi Roam's own path the app signs in at
// (`/_pi-roam/signed-in`). That page and every other one under Pi Roam's own prefixes, `/_pi-roam/` and the old
// `/_p4/` (where Pi Roam serves every one of its own routes too), belong to the app's own steps, never a
// route. Origins compare as a browser serializes them (Origin.swift: a missing port is the scheme's default).

import Foundation

/// The routes and addresses of a Pi's pages.
public enum PageRoute {
	/// Pi Roam's page that answers 200 to a valid sign-in as `Bearer`, 401 otherwise (its `SIGNED_IN_PATH`).
	public static let signedInPath = "/_pi-roam/signed-in"

	/// The prefixes of Pi Roam's own routes: `/_pi-roam/`, and the old `/_p4/`, where it serves them too.
	public static let ownPrefixes = ["/_pi-roam/", "/_p4/"]

	/// Whether `route` (a path with its query and fragment) is the window's to keep and load again: one of the Pi's
	/// pages, not one of the app's own steps under Pi Roam's own prefixes.
	public static func isRoute(_ route: String) -> Bool {
		!ownPrefixes.contains { route.hasPrefix($0) }
	}

	/// The route of `url`: its path, query and fragment, none under Pi Roam's own prefixes.
	public static func route(of url: URL) -> String? {
		let path = url.path(percentEncoded: true)
		let route =
			(path.isEmpty ? "/" : path) + (url.query(percentEncoded: true).map { "?" + $0 } ?? "")
			+ (url.fragment(percentEncoded: true).map { "#" + $0 } ?? "")
		return isRoute(route) ? route : nil
	}

	/// `origin` + `route` (a path with its query and fragment, `//notes` a path too); the origin's root when the route
	/// is no path or no address, as the Windows app's.
	///
	/// A path after the serialized origin stays on it: the leading `/` ends the authority, whatever follows.
	public static func address(of route: String, on origin: URL) -> URL {
		guard let pi = Origin(origin) else { return origin }
		guard route.hasPrefix("/"), let address = URL(string: pi.serialized + route) else {
			return URL(string: pi.serialized + "/") ?? origin
		}
		return address
	}

	/// The address of the sign-in's document of the Pi at `origin`: `/_pi-roam/signed-in` on it.
	static func signInDocument(on origin: URL) -> URL {
		origin.appending(path: signedInPath)
	}

	/// Whether `url` is on `origin`; never before the app connected (no origin).
	public static func sameOrigin(_ url: URL, _ origin: URL?) -> Bool {
		guard let origin, let piOrigin = Origin(origin) else { return false }
		return Origin(url) == piOrigin
	}

	/// Whether `url` is a page of the Pi at `origin`: on that origin, not one of the app's own steps under Pi Roam's
	/// own prefixes.
	public static func isPage(_ url: URL, of origin: URL) -> Bool {
		sameOrigin(url, origin) && route(of: url) != nil
	}

	/// Whether `url` is `/_pi-roam/signed-in` on `origin`.
	public static func isSignInDocument(_ url: URL, of origin: URL) -> Bool {
		sameOrigin(url, origin) && url.path(percentEncoded: true) == signedInPath
	}
}
