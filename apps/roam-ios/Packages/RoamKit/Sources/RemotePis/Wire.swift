import Darwin
import Foundation
import PiCore

/// Requests to Radius and to Pis.
///
/// They follow no redirect, so that a token goes only to the host it is for.
enum Wire {
	struct Answer: Sendable {
		let status: Int
		/// The header fields, their names in lowercase.
		let headers: [String: String]
		let body: Data

		init(_ response: HTTPURLResponse, body: Data) {
			status = response.statusCode
			headers = response.allHeaderFields.reduce(into: [:]) { headers, field in
				if let name = field.key as? String, let value = field.value as? String {
					headers[name.lowercased()] = value
				}
			}
			self.body = body
		}

		func decoded<T: Decodable & Sendable>(_ type: T.Type) throws(RemoteFailure) -> T {
			guard (200..<300).contains(status) else { throw .radiusFailed(status: status) }
			let decoder = JSONDecoder()
			decoder.keyDecodingStrategy = .convertFromSnakeCase
			guard let value = try? decoder.decode(type, from: body) else { throw .radiusFailed(status: 0) }
			return value
		}
	}

	static func send(_ request: URLRequest, to host: URL) async throws(RemoteFailure) -> Answer {
		var request = request
		if request.value(forHTTPHeaderField: "Accept") == nil {
			request.setValue("application/json", forHTTPHeaderField: "Accept")
		}
		// A request may carry a token, so it never goes over plain http to another machine.
		guard let url = request.url, isTrusted(url) else { throw .notEncrypted(host: PiLink.host(of: host)) }
		do {
			let (body, response) = try await session.data(for: request, delegate: NoRedirects())
			guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
			return Answer(http, body: body)
		} catch {
			throw RemoteFailure.of(error, host: host.host() ?? host.absoluteString)
		}
	}

	/// Whether `url` is https, or http on this device's loopback.
	///
	/// iOS refuses plain http to host names with a dot, but not to addresses (iOS 26.5 and 27.3). This check refuses
	/// the rest.
	static func isTrusted(_ url: URL) -> Bool {
		guard Origin(url) != nil, url.user == nil, url.password == nil else { return false }
		return url.scheme == "https" || (url.scheme == "http" && isLoopback(url))
	}

	static func isLoopback(_ url: URL) -> Bool {
		guard let host = url.host(percentEncoded: false)?.lowercased() else { return false }
		if host == "localhost" || host == "::1" { return true }
		var address = in_addr()
		return inet_aton(host, &address) == 1 && UInt32(bigEndian: address.s_addr) >> 24 == 127
	}

	private static let session: URLSession = {
		let configuration = URLSessionConfiguration.ephemeral
		configuration.httpShouldSetCookies = false
		configuration.httpCookieAcceptPolicy = .never
		configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
		configuration.timeoutIntervalForRequest = 15
		return URLSession(configuration: configuration)
	}()

	/// Refuses every redirect.
	///
	/// Swift 6.4 crashes on the async form of this delegate method.
	private final class NoRedirects: NSObject, URLSessionTaskDelegate {
		func urlSession(
			_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
			newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
		) {
			completionHandler(nil)
		}
	}
}
