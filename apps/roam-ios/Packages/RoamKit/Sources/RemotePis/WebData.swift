import Foundation
import WebKit

protocol ViewCookieJar: Sendable {
	func set(_ cookie: HTTPCookie) async
}

protocol WebData: Sendable {
	func cookies(of id: UUID) -> any ViewCookieJar
	func erase(_ id: UUID) async
}

/// The website data stores of WebKit.
///
/// `held` keeps every store that got a cookie. WebKit ends the network session of a store that nothing holds, and the
/// next page then finds no cookie (iOS 27.3).
struct WebKitData: WebData {
	private struct Jar: ViewCookieJar {
		let id: UUID

		func set(_ cookie: HTTPCookie) async { await WebKitData.set(cookie, in: id) }
	}

	@MainActor private static var held: [UUID: WKWebsiteDataStore] = [:]

	func cookies(of id: UUID) -> any ViewCookieJar { Jar(id: id) }

	func erase(_ id: UUID) async { await Self.eraseStore(id) }

	@MainActor private static func set(_ cookie: HTTPCookie, in id: UUID) async {
		let store = held[id] ?? WKWebsiteDataStore(forIdentifier: id)
		held[id] = store
		await store.httpCookieStore.setCookie(cookie)
	}

	@MainActor private static func eraseStore(_ id: UUID) async {
		do {
			let store = held.removeValue(forKey: id) ?? WKWebsiteDataStore(forIdentifier: id)
			await store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
		}
		// WebKit refuses while a page still uses the store, which is empty by now.
		try? await WKWebsiteDataStore.remove(forIdentifier: id)
	}
}
