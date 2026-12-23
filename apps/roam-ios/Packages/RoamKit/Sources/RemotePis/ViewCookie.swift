import Foundation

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

	static func exchange(_ grant: URL) async throws -> HTTPCookie {
		guard var components = URLComponents(url: grant, resolvingAgainstBaseURL: false) else {
			throw Failure.refused(0)
		}
		// As written: decoded and encoded again, a `+` in the grant's token would reach the origin as a space.
		components.percentEncodedQueryItems = components.percentEncodedQueryItems?.filter { $0.name != "path" }
		guard let address = components.url else { throw Failure.refused(0) }
		var request = URLRequest(url: address)
		request.setValue("navigate", forHTTPHeaderField: "Sec-Fetch-Mode")
		request.setValue("document", forHTTPHeaderField: "Sec-Fetch-Dest")
		request.setValue("none", forHTTPHeaderField: "Sec-Fetch-Site")
		return try cookie(in: try await Wire.send(request, to: grant), for: grant)
	}

	static func cookie(in answer: Wire.Answer, for grant: URL) throws -> HTTPCookie {
		// `HTTPCookie` knows the field by this spelling only.
		let fields = answer.headers["set-cookie"].map { ["Set-Cookie": $0] } ?? [:]
		guard answer.status == 204, let cookie = HTTPCookie.cookies(withResponseHeaderFields: fields, for: grant).first
		else { throw Failure.refused(answer.status) }
		return cookie
	}
}
