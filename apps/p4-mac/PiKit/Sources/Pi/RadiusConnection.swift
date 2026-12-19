// How a window reaches a Pi of the Radius account (PiConnection.swift; RadiusSource.swift lists them): through the Pi
// signed in to the account (the default Pi), as the app holds no Radius token. The window's table stays the one it
// runs for a Pi of this Mac (WindowState.swift, shared with the Windows app):
//
// - `origin()` (the effect `ask`): first the account's Pis (`radius-pis`, RadiusCommands.swift): Radius mints a grant,
//   and the origin exchanges it, for a Pi offline too (Radius's `grantPiServer`, cortex's `exchangeGrant`), whose page
//   would then fail to load and end at the window's fallback; so only a Pi the account lists `online` goes on (in its
//   organization: a Pi shared with the account is in its own). Then a grant from Radius (`radius-open`, for the path
//   `/`, which the app never loads: the grant is exchanged without it), exchanged for the origin's view cookie
//   (ViewCookie.swift) put into the Pi's own data store; the grant's origin is the Pi's. Whether `radius-open` names
//   the Pi's organization is the listing's word, not the window's: a Pi the account lists as its own opens without it,
//   as older default Pis take none; any other (shared with the account) in its organization, from its identity, also
//   for a window restored on it before the directory listed it, where `radius-open` without it would open the
//   account's own Pi of that server id. A Pi offline or unknown, one the account does not list (another account signed
//   in now, the Pi gone), and no grant (signed out of Radius, Pi not offered to the account, no such Pi, an older
//   default Pi without the commands, the default Pi not running) or a refused exchange throw: the window waits for the
//   Pi, as for a Pi of this Mac that does not answer, but backs off (`waiting`: each ask is two requests to Radius);
//   its cover says what the directory knows of it (WindowCover.swift).
// - `signInLink(for:)` (the effect `redeem`): p4's `radius` sign-in on the Pi's origin, `/_p4/sign-in/radius/`, whose
//   post signs in whom Radius vouches for (the plugin's `remote-identities.ts`): the owner, or on a Pi shared with the
//   account the person it is shared with, who has a role there (measured with a shared Pi, 2026-12: signed in);
//   `PageSignIn.redeem` posts to it from `/_p4/signed-in` as to an owner link, and keeps the sign-in token it answers
//   with.
// - `keepUp()`, for the page's life: the view cookie renewed with a fresh grant (the Pi found in the account's listing
//   first, for its organization) every `ViewCookie.renewEvery`, `ViewCookie.retryAfter` after a failure, on the clock
//   it is given (the continuous one: a renewal that fell due while the Mac slept runs as it wakes); the page is never
//   reloaded.
// - `loss(at:from:)`: the origin sends a page whose view cookie expired to the gateway's `/pi/forward` (any host but the
//   Pi's own, as p2-mac takes it): the window takes that navigation as the Pi lost, and signs in again through a new
//   grant, at the route the forward names.

import Foundation
import OSLog

/// Where a Radius Pi's view cookie goes: the Pi's own website data store.
protocol ViewCookieJar: Sendable {
	/// Puts `cookie` into the store.
	func set(_ cookie: HTTPCookie) async
}

/// How a window reaches a Pi of the Radius account.
struct RadiusConnection: PiConnection, Sendable {
	/// Why the Pi cannot be opened now.
	enum Refusal: Error, Equatable {
		/// The default Pi is not signed in to Radius.
		case signedOut
		/// Radius does not offer Pi to the account.
		case notEnabled
		/// The account does not list the Pi: the default Pi is signed in to another account now, or the Pi is gone.
		case notListed
		/// The account lists the Pi offline.
		case offline
		/// The account lists the Pi, but Radius does not know whether it is online.
		case unknown
		/// Radius has no Pi the account may open with that server id in that organization.
		case notFound
	}

	/// The command channel of the Pi signed in to the account (the default Pi).
	let channel: CommandChannel
	/// The account's gateway, and the Pi's organization's id (the account's, unless the Pi is shared with it).
	let gateway: String
	let organization: String
	/// The Pi's Radius server id.
	let server: String
	/// The Pi's own data store's cookies.
	let cookies: any ViewCookieJar
	/// The clock the renewals wait on.
	let clock: any Clock<Duration>

	/// Each ask is two requests to Radius: from 5 seconds, doubling up to a minute, only while someone sees the window.
	var waiting: PiWait { .backingOff(first: .seconds(5), cap: .seconds(60)) }

	/// The connection to the Pi `server` in `organization` of the account at `gateway`, through the Pi whose command
	/// channel is `channel`, its view cookie going into `cookies`, renewed on `clock`.
	init(
		channel: CommandChannel, gateway: String, organization: String, server: String, cookies: any ViewCookieJar,
		clock: any Clock<Duration> = ContinuousClock()
	) {
		self.channel = channel
		self.gateway = gateway
		self.organization = organization
		self.server = server
		self.cookies = cookies
		self.clock = clock
	}

	/// A fresh grant for a Pi the account lists online, exchanged for the origin's view cookie, put into the Pi's
	/// store: the grant's origin.
	func origin() async throws -> URL {
		let listed = try await self.listed()
		switch listed.state {
		case .running: break
		case .stopped: throw Refusal.offline
		case .unknown, .starting, .notAnswering: throw Refusal.unknown
		}
		let grant = try await grant(for: listed)
		let cookie = try await ViewCookie.exchange(grant)
		await cookies.set(cookie)
		// Checked by `radiusOpen`: the grant has an origin.
		return URL(string: Origin(grant)!.serialized)!
	}

	/// p4's `radius` sign-in on the Pi's origin `origin`.
	func signInLink(for origin: URL) async throws -> URL {
		PageRoute.address(of: Self.signInPath, on: origin)
	}

	/// p4's `radius` sign-in provider's route (the plugin's `remote-sign-in.ts`), under the old prefix, which Pi Roam
	/// serves too: `/_pi-roam/sign-in/radius/` in step 2 of the rename.
	static let signInPath = "/_p4/sign-in/radius/"

	/// Renews the view cookie for the page's life: every `ViewCookie.renewEvery`, `ViewCookie.retryAfter` after a
	/// failure, until the task is cancelled.
	func keepUp() async {
		var wait = ViewCookie.renewEvery
		while (try? await clock.sleep(for: wait)) != nil {
			do {
				await cookies.set(try await ViewCookie.exchange(try await grant(for: try await listed())))
				wait = ViewCookie.renewEvery
			} catch {
				Logger.radius.error(
					"Radius: renewing the view cookie failed: \(String(describing: error), privacy: .public)")
				wait = ViewCookie.retryAfter
			}
		}
	}

	/// Whether a navigation to `url` says the Pi was lost: the gateway's `/pi/forward`, where the Pi's origin sends a
	/// page whose view cookie expired, at the route its `path` names (if one of the Pi's pages).
	func loss(at url: URL, from origin: URL) -> PiLoss? {
		guard url.path() == "/pi/forward", !PageRoute.sameOrigin(url, origin) else { return nil }
		let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "path" }
		return PiLoss(route: path?.value.flatMap { $0.hasPrefix("/") && PageRoute.isRoute($0) ? $0 : nil })
	}

	/// The Pi as the account lists it (`radius-pis`), by its gateway, organization and server id; throws while the
	/// account lists no such Pi.
	private func listed() async throws -> RadiusPis.Listed {
		switch try await channel.radiusPis() {
		case .signedOut: throw Refusal.signedOut
		case .notEnabled: throw Refusal.notEnabled
		case .pis(let account, let pis):
			guard account.gateway == gateway,
				let pi = pis.first(where: {
					$0.server == server && $0.whose.organization(own: account.organization) == organization
				})
			else { throw Refusal.notListed }
			return pi
		}
	}

	/// A grant from Radius for the root of the Pi as the account lists it, `listed`, or why there is none.
	private func grant(for listed: RadiusPis.Listed) async throws -> URL {
		// The account's own opens without its organization, as older Pis take none; any other in its organization: the
		// default Pi opens the account's own by its server id without it.
		let named: String? =
			switch listed.whose {
			case .own: nil
			case .shared: organization
			}
		return switch try await channel.radiusOpen(server: server, path: "/", organization: named) {
		case .grant(let url): url
		case .signedOut: throw Refusal.signedOut
		case .notEnabled: throw Refusal.notEnabled
		case .notFound: throw Refusal.notFound
		}
	}
}
