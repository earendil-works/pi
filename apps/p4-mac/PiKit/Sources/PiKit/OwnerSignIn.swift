// Signing the web view in as the owner, done by the app itself: it posts the owner link's token to the link's page, as
// the page's own script would (p3's `apps/p3/plugins/sign-in/link.ts`), and puts the sign-in cookie p3 answers with
// into the web view's cookie store. The web view then opens the Pi's page signed in, and never shows the link's page.
//
// Why not open the link in the web view: a link is used up by the next one anyone asks for (`p3` in a terminal prints
// one). The page's script would then show "This link is used up or expired.", which the app cannot tell from a page
// still loading. Here the app sees the refusal at once and asks for a fresh link.
import Foundation
import WebKit

/// Why a sign-in failed.
enum OwnerSignInError: Error, Equatable {
	/// p3 refused the token: the link was used up or expired (403).
	case refused
	/// p3 answered the post with another status (a redirect included), or with no cookie.
	case unexpected
}

/// Redeems `connection`'s owner link: signs in the web view whose cookies `store` holds.
@MainActor
func redeemOwnerLink(of connection: PiConnection, into store: WKHTTPCookieStore) async throws {
	// The link's page, without its token: a token in the URL would end up in errors' failing URLs.
	var page = URLComponents(url: connection.ownerLink, resolvingAgainstBaseURL: false)!
	// `CommandChannel.connect` gives only links with a token.
	let token = page.fragment!
	page.fragment = nil
	var request = URLRequest(url: page.url!)
	request.httpMethod = "POST"
	request.setValue("application/json", forHTTPHeaderField: "content-type")
	request.httpBody = try JSONSerialization.data(withJSONObject: ["token": token])
	// Its cookies are kept in memory only: the cookie goes to the web view's store alone.
	let configuration = URLSessionConfiguration.ephemeral
	// A local Pi answers at once; one that does not is asked again.
	configuration.timeoutIntervalForResource = CommandChannel.timeout / .seconds(1)
	let session = URLSession(configuration: configuration)
	defer { session.finishTasksAndInvalidate() }
	let (_, response) = try await session.data(for: request, delegate: NoRedirects())
	guard let http = response as? HTTPURLResponse else { throw OwnerSignInError.unexpected }
	if http.statusCode == 403 { throw OwnerSignInError.refused }
	guard http.statusCode == 200 else { throw OwnerSignInError.unexpected }
	let headers = http.allHeaderFields as? [String: String] ?? [:]
	let cookies = HTTPCookie.cookies(withResponseHeaderFields: headers, for: connection.origin)
	guard !cookies.isEmpty else { throw OwnerSignInError.unexpected }
	for cookie in cookies { await store.setCookie(cookie) }
}

/// Follows no redirect: the token goes to the Pi's origin only, and the cookies taken are the Pi's answer.
private final class NoRedirects: NSObject, URLSessionTaskDelegate {
	func urlSession(
		_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
		newRequest request: URLRequest
	) async -> URLRequest? {
		nil
	}
}
