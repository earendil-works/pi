import Foundation
import PiCore

/// Which pages belong to a join through Radius's page for an invite.
///
/// The page may lead anywhere. Only Radius's own page names the Pi's origin, by framing it, and only a page on that
/// origin ends the join. The Pi must first accept the sign-in that this page stored (`signInCheck`). See "Coming in by
/// link through Radius" in `apps/roam/docs/radius-sharing.md`.
struct RadiusJoin {
	private let shell: Origin
	private(set) var relay: Origin?

	init?(invite: URL) {
		guard let shell = Origin(invite) else { return nil }
		self.shell = shell
	}

	/// Whether the app loads the frame's `url` as the page itself, so that the Pi's window finds what the page stores.
	mutating func unframes(_ url: URL, for source: Origin?) -> Bool {
		guard source == shell, url.path() == "/__join-link", Wire.isTrusted(url), let origin = Origin(url) else {
			return false
		}
		relay = origin
		return true
	}

	func page(at url: URL) -> (origin: URL, route: String)? {
		guard let relay, Origin(url) == relay, let route = PageRoute.route(of: url), !route.hasPrefix("/__"),
			let origin = URL(string: relay.serialized)
		else { return nil }
		return (origin, route)
	}

	static let signInCheck = """
		if (location.origin !== origin) return false;
		const kept = localStorage.getItem("pi.sign-in");
		if (kept === null) return false;
		const answer = await fetch(origin + path, {
			headers: { authorization: "Bearer " + kept }, cache: "no-store", redirect: "error",
			signal: AbortSignal.timeout(15000),
		});
		return answer.status === 200;
		"""
}
