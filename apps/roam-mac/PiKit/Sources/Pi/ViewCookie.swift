// The view cookie of a Radius Pi's origin (`https://<label>.rdtun.com`): the origin lets a browser in only with it. A
// grant (`radius-open`, RadiusConnection.swift) is exchanged for it as p2-mac's `ViewCookie.exchange` does: the grant's
// address without its `path`, asked as a tab's own load (the origin gives a tab its `SameSite=Lax` cookie, a frame a
// partitioned one), so the origin answers 204 with the cookie instead of redirecting to a page. The exchange keeps no
// cookie itself (an ephemeral session that sets and accepts none): the app takes it from the answer and puts it into
// the Pi's own website data store (`DataStoreCookies`), the one its page loads with (PiDataStore.swift).
//
// The cookie lasts 12 hours (Radius's CORTEX_VIEW_TTL_SECONDS), a page stays open for days: an open page's cookie is
// renewed every half lifetime with a fresh grant (`renewEvery`), 5 minutes after a failure (`retryAfter`), its page
// never reloaded (RadiusConnection.swift). A page whose cookie expired all the same is sent to the gateway's
// `/pi/forward` by the origin: the window takes that as its Pi lost and asks for a new grant.

import Foundation
import WebKit

/// The view cookie of a Radius Pi's origin.
enum ViewCookie {
	/// Half the cookie's lifetime: a renewal that fails has hours of retries before the cookie ends.
	static let renewEvery = Duration.seconds(6 * 60 * 60)
	/// After a failed renewal (Radius or the network unreachable), the next try.
	static let retryAfter = Duration.seconds(5 * 60)

	/// Why the origin gave no cookie.
	enum Failure: Error, Equatable {
		/// It answered `status`, or 204 without a cookie for the grant's host.
		case refused(Int)
	}

	/// The view cookie the Pi's origin sets for `grant`, a grant's address (as `radius-open` gives it).
	static func exchange(_ grant: URL) async throws -> HTTPCookie {
		guard var components = URLComponents(url: grant, resolvingAgainstBaseURL: false) else {
			throw Failure.refused(0)
		}
		components.queryItems = components.queryItems?.filter { $0.name != "path" }
		guard let address = components.url else { throw Failure.refused(0) }
		var request = URLRequest(url: address)
		request.setValue("navigate", forHTTPHeaderField: "Sec-Fetch-Mode")
		request.setValue("document", forHTTPHeaderField: "Sec-Fetch-Dest")
		request.setValue("none", forHTTPHeaderField: "Sec-Fetch-Site")
		let (_, response) = try await session.data(for: request)
		// A trust boundary: the origin's answer, an HTTP one for an http(s) request.
		guard let answer = response as? HTTPURLResponse else { throw Failure.refused(0) }
		let headers = answer.allHeaderFields.reduce(into: [String: String]()) { headers, field in
			if let name = field.key as? String, let value = field.value as? String { headers[name] = value }
		}
		guard answer.statusCode == 204,
			let cookie = HTTPCookie.cookies(withResponseHeaderFields: headers, for: grant).first
		else { throw Failure.refused(answer.statusCode) }
		return cookie
	}

	/// The exchange's session: it keeps no cookie, the page's store takes it (`DataStoreCookies`).
	///
	/// A grant redirected elsewhere ends in another answer than 204, a refusal.
	private static let session: URLSession = {
		let configuration = URLSessionConfiguration.ephemeral
		configuration.httpShouldSetCookies = false
		configuration.httpCookieAcceptPolicy = .never
		configuration.timeoutIntervalForRequest = 15
		return URLSession(configuration: configuration)
	}()
}

/// The cookies of the website data store with the identifier `id`: a Pi's own (PiDataStore.swift).
///
/// WebKit gives one store per identifier (measured), so the page's and this are the same.
struct DataStoreCookies: ViewCookieJar {
	let id: UUID

	/// Puts `cookie` into the store, for the page's next requests.
	@MainActor func set(_ cookie: HTTPCookie) async {
		await WKWebsiteDataStore(forIdentifier: id).httpCookieStore.setCookie(cookie)
	}
}
