import Foundation
import OSLog

/// A link of the app's scheme to a page of a Pi, `<scheme>://open/<pi id>/<route>`.
public struct PageLink: Equatable, Sendable {
	/// The Pi's id, as the app gives it out.
	public let pi: String
	/// The route of the page, with its query and fragment.
	public let route: String

	/// The page that `url` links to, or `nil` if it is no such link.
	public init?(_ url: URL, scheme: String) {
		do {
			let link = try DeepLink(url, scheme: scheme)
			// The bridge names a route without its fragment, and at most this long.
			guard link.route.unicodeScalars.count <= 2_048, isRouteKey(String(link.route.prefix { $0 != "#" })) else {
				throw LinkFailure.refused("no route the bridge may name")
			}
			pi = link.pi
			route = link.route
		} catch {
			Logger.window.info("no link to a page: \(String(describing: error), privacy: .public)")
			return nil
		}
	}
}
