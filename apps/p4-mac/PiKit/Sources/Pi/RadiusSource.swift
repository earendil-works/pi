// The source of the Radius account's Pis: the account the default Pi is signed in to, asked through the default Pi's
// command channel (`radius-pis`, RadiusCommands.swift), as the app holds no Radius token. Its title is the account's
// organization's name ("Radius" while it has none). It lists the account's own Pis in Radius's order, each named by
// its gateway, organization and server id (`Pi.ID.radius`): online running, offline stopped (Radius drops a Pi after
// 30 days offline, the app keeps no time of its own), unknown unknown; an online Pi whose page speaks no host bridge
// (a p2 Pi) listed but not showable; each reached through Radius by the Pi asked (`Pi.Route.radius`,
// RadiusConnection.swift). An own one a Pi of This Mac registered as is that Pi, This Mac's (PiDirectory.swift). The
// Pis other people share with the account follow, in any organization: each named by its organization too (Radius
// names no owner) and opened there (`shared`), the menus listing them under "Shared with you"; none is This Mac's,
// whatever its server id.
//
// Signed out (or to sign in again), its listing says how the person signs in: the default Pi signs in in the browser
// (`RadiusSignIn`, RadiusCommands.swift). Radius not offering Pi to the account is a listing of its own, and so is a
// default Pi without the Radius commands (an older Pi: `unknown`); the menus leave both out. While the default Pi does
// not run, starts or does not answer, the listing keeps what it had: loading before its first answer (the app's own
// start ends with a refresh), else failed with its Pis before; any other failure fails it the same way. Each is logged.

import Foundation
import OSLog

/// The Pis of the default Pi's Radius account.
@MainActor
@Observable
final class RadiusSource: PiSource {
	/// The account's organization's name; "Radius" while there is none.
	var title: String { organization ?? String(localized: "Radius", bundle: .module) }

	private(set) var listing = PiListing.loading
	/// The name of the organization of the Pis listed, while it has one.
	private var organization: String?

	/// The default Pi's command channel.
	@ObservationIgnored private let channel: CommandChannel

	/// The Pis of the Radius account of the default Pi, whose command channel is `channel`.
	init(defaultPi channel: CommandChannel) {
		self.channel = channel
	}

	/// The Radius account's Pis.
	func lists(_ id: Pi.ID) -> Bool {
		if case .radius = id { true } else { false }
	}

	func refresh() async {
		do {
			switch try await channel.radiusPis() {
			case .signedOut:
				organization = nil
				listing = .signedOut(signIn: RadiusSignIn(channel: channel))
				Logger.radius.info("Radius: signed out")
			case .notEnabled:
				organization = nil
				listing = .notEnabled
				Logger.radius.info("Radius: Pi not offered to the account")
			case .pis(let account, let listed):
				organization = account.organizationName.isEmpty ? nil : account.organizationName
				listing = .loaded(listed.map { Self.pi($0, of: account, via: channel.dataDirectory) })
				Logger.radius.info("Radius: \(listed.count, privacy: .public) Pis listed")
			}
		} catch CommandChannelError.unknownCommand(let name) {
			organization = nil
			listing = .unavailable
			Logger.radius.info("Radius: the default Pi has no \(name, privacy: .public): an older version of Pi Roam")
		} catch {
			let why = String(describing: error)
			Logger.radius.error("Radius: radius-pis failed: \(why, privacy: .public)")
			if case .loading = listing, Self.isNotRunning(error) { return }
			listing = .failed(why: why, listing.pis)
		}
	}

	/// Whether `error` says the default Pi does not run, starts or does not answer.
	private static func isNotRunning(_ error: any Error) -> Bool {
		switch error as? CommandChannelError {
		case .noPi, .starting, .silent: true
		case .notOwners, .unknownCommand, .unexpected, nil: false
		}
	}

	/// The Pi `listed` of `account`, opened by the Pi in the data directory `via` (the one asked), in its organization:
	/// named as it reported, else by its server id, a shared one with its organization's name after it; not showable
	/// while online without the host bridge.
	private static func pi(_ listed: RadiusPis.Listed, of account: RadiusAccount, via: URL) -> Pi {
		let organization = listed.whose.organization(own: account.organization)
		let id = Pi.ID.radius(gateway: account.gateway, organization: organization, server: listed.server)
		let reported = listed.name ?? id.name
		let (name, shared) =
			switch listed.whose {
			case .own: (reported, false)
			case .shared(_, let organizationName):
				(String(localized: "\(reported) · \(organizationName)", bundle: .module), true)
			}
		let route = Pi.Route.radius(
			gateway: account.gateway, organization: organization, server: listed.server, shared: shared, via: via)
		return Pi(
			id: id, name: name, state: listed.state, routes: [route],
			showable: listed.state != .running || listed.hostBridge, shared: shared)
	}
}
