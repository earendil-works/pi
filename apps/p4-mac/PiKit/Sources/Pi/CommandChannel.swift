// The running p4's command channel: the socket in its data directory (`<data directory>/server.sock`), which only the
// owner's OS user can reach (p4's `apps/p4/src/local-socket.ts`). One JSON line each way per connection. The app asks
// it two things, each one step of the window's sign-in (WindowState.swift): whether the Pi runs and on which port
// (`status`: the effect `ask`), and a fresh one-time owner link (the sign-in plugin's command `owner-link`: the effect
// `redeem`), which the app redeems to sign the Pi's data store in as the owner (PageSignIn.swift). The start's model
// asks it too, at launch and at the person's Start Pi, before it starts a Pi (LocalPi.swift).
//
// The answer decides which origin the window trusts: the exchange (LocalSocket.swift) first makes sure the socket is
// the owner's.

import Foundation

/// Why the channel gave no answer the app can use.
enum CommandChannelError: Error, Equatable {
	/// Nobody holds the socket: no Pi runs on this data directory.
	case noPi
	/// The Pi is starting: it has no port yet, or its plugins (the owner link's among them) are not loaded yet.
	case starting
	/// The holder did not answer in time.
	case silent
	/// The data directory or the process holding its socket is not this user's alone.
	case notOwners
	/// An answer the app cannot use: one p4 does not give, or a refusal (`failed`: the command threw, as `owner-link`
	/// does while its server does not listen yet).
	case unexpected(String)
}

/// The command channel of the Pi in a data directory.
struct CommandChannel {
	let dataDirectory: URL

	/// How long one question may take, connecting included: as long as `p4` gives its server (`ASK_MS`).
	static let timeout = Duration.seconds(5)

	/// Asks whether the Pi runs, and gives the origin of its page: `http://127.0.0.1:<port>`.
	///
	/// Off the caller's actor (`@concurrent`), like all the reading and checking of the answer: the caller
	/// gets the origin.
	@concurrent func origin() async throws -> URL {
		let status = try await ask(#"{"kind":"status"}"#)
		guard let kind = status["kind"] as? String else { throw CommandChannelError.unexpected("status without kind") }
		if kind == "starting" { throw CommandChannelError.starting }
		// A JSON number, never a Bool (which `NSNumber` would turn into 1).
		guard kind == "running", let port = HostBridgeWire.number(status["port"]).flatMap({ Int(exactly: $0) }),
			(1...65535).contains(port)
		else {
			throw CommandChannelError.unexpected("status \(kind)")
		}
		return URL(string: "http://127.0.0.1:\(port)")!
	}

	/// Asks for a fresh owner link of the Pi at `origin` (as `origin()` gave it), which uses up the one before: the
	/// link's page on that origin, with its token in the fragment.
	///
	/// Off the caller's actor (`@concurrent`), like all the reading and checking of the answer: the caller
	/// gets the link.
	@concurrent func ownerLink(for origin: URL) async throws -> URL {
		// Asking for a link uses up the one before: a sign-in given up meanwhile (a window closed) asks for none, as the
		// exchange writes nothing once the task was cancelled.
		let answer = try await ask(#"{"kind":"command","name":"owner-link"}"#)
		let kind = answer["kind"] as? String
		// A command asked while the Pi's plugins load is answered with its status again (p4's `server.ts`).
		if kind == "starting" { throw CommandChannelError.starting }
		guard kind == "answer" else { throw CommandChannelError.unexpected("owner-link answered \(kind ?? "nothing")") }
		guard let text = answer["value"] as? String, let link = URL(string: text) else {
			throw CommandChannelError.unexpected("an owner-link answer without a link")
		}
		// The owner link's page on the Pi's own origin, with its token: the app redeems it there, from the Pi's
		// document, and nowhere else.
		guard link.scheme == "http", link.host() == "127.0.0.1", link.port == origin.port,
			link.path() == "/_p4/sign-in/owner/", link.fragment()?.isEmpty == false
		else { throw CommandChannelError.unexpected("an owner link that is not the Pi's") }
		return link
	}

	/// Sends `request` (one JSON object) as one line and reads one JSON object back, where `origin` and `ownerLink`
	/// run: off the caller's actor.
	private func ask(_ request: String) async throws -> [String: Any] {
		let data = try await LocalSocket.exchange(
			in: dataDirectory.path(percentEncoded: false), line: Data("\(request)\n".utf8), timeout: Self.timeout)
		// A trust boundary: the answer of a process of this user's, checked by `exchange`.
		guard let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
			throw CommandChannelError.unexpected("no JSON object")
		}
		return answer
	}
}
