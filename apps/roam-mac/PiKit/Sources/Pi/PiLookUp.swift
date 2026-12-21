// The default Pi's command `pi-look-up` as the app reads it (`apps/roam`'s `plugins/host-bridge/`; the answers:
// `apps/roam/docs/radius-sharing.md`), run on its command channel (CommandChannel.swift) as the Radius commands are
// (RadiusCommands.swift): the app never resolves a deep link's Pi itself, it asks the default Pi which Pi the id names,
// with `{"pi": <the id>, "route": <the route>}` (the command refuses any other arguments, as `invalid`). The answer
// names the Pi only: the app opens the route its deep link gave.
//
// The answer is wire input, a trust boundary. Every claimed answer (`pi`, `unreachable`, `signedOut`) names its relay;
// a relay the app does not open yet is its own answer (the app opens only Radius's Pis for now), so a relay's sign-in
// or reach is never taken for Radius's. A Radius Pi (relay `pi.radius`) is named by its gateway (an http(s) address
// with a host), its organization's id (not empty) and its Radius server id (a lowercase UUID, as `radius-pis` gives
// it): the same identity the Radius source lists (`Pi.ID.radius`, RadiusSource.swift), own or shared. `notClaimed`
// names no relay: no relay knows the id (or the route is no page's). Anything else is `unexpected`.

import Foundation

/// What the default Pi says a deep link's Pi id names.
enum PiLookUp: Equatable, Sendable {
	/// The Radius Pi of that identity.
	case pi(Pi.ID)
	/// An answer of the relay `relay`, which the app does not open yet.
	case otherRelay(String)
	/// No Pi the default Pi knows of: no relay knows the id (or Radius does not list it yet), or the route is no
	/// page's.
	case notClaimed
	/// Radius could not be asked about the Pi (unreachable, or failing).
	case unreachable
	/// Radius knows the Pi, but the default Pi is not signed in to Radius, or must sign in again.
	case signedOut
}

extension CommandChannel {
	/// Runs `pi-look-up` for the Pi id `pi` at `route`: which Pi it names, or why none.
	@concurrent func lookUp(pi: String, route: String) async throws -> PiLookUp {
		struct Answer: Decodable, Sendable {
			struct Named: Decodable, Sendable {
				let gateway: String?
				let organization: String?
				let server: String?
			}
			let kind: String
			let relay: String?
			let pi: Named?
		}
		let answer = try await run("pi-look-up", args: ["pi": pi, "route": route], as: Answer.self)
		switch answer.kind {
		case "notClaimed": return .notClaimed
		case "pi", "unreachable", "signedOut": break
		default: throw CommandChannelError.unexpected("pi-look-up answered \(answer.kind)")
		}
		guard let relay = answer.relay else {
			throw CommandChannelError.unexpected("pi-look-up answered \(answer.kind) of no relay")
		}
		guard relay == "pi.radius" else { return .otherRelay(relay) }
		switch answer.kind {
		case "unreachable": return .unreachable
		case "signedOut": return .signedOut
		default: break
		}
		guard let gateway = answer.pi?.gateway, isRadiusGateway(gateway), let organization = answer.pi?.organization,
			!organization.isEmpty, let server = answer.pi?.server, isRadiusServerID(server)
		else { throw CommandChannelError.unexpected("pi-look-up named no Radius Pi") }
		return .pi(.radius(gateway: gateway, organization: organization, server: server))
	}
}
