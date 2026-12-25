// The running Pi Roam's command channel: the socket in its data directory (`<data directory>/server.sock`), which only
// the owner's OS user can reach (Pi Roam's `apps/roam/src/local-socket.ts`). One JSON line each way per connection. The
// app asks it two things, each one step of the window's sign-in (WindowState.swift): whether the Pi runs and on which
// port (`status`: the effect `ask`), and a fresh one-time owner link (the sign-in plugin's command `owner-link`: the
// effect `redeem`), which the app redeems to sign the Pi's data store in as the owner (PageSignIn.swift). The start's
// model asks it too, at launch and at the person's Start Pi, before it starts a Pi (LocalPi.swift), and which process
// serves the Pi, to compare its build with the app's (`serverPid`). The directory's
// sources run the Radius plugin's commands through it (RadiusCommands.swift): any server command, by its name, with its
// arguments, its answer's value decoded as the caller reads it.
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
	/// The Pi has no server command of that name: a Pi Roam server without the plugin that contributes it.
	case unknownCommand(String)
	/// The holder did not answer in time.
	case silent
	/// The data directory or the process holding its socket is not this user's alone.
	case notOwners
	/// An answer the app cannot use: one Pi Roam does not give, or a refusal (`failed`: the command threw, as
	/// `owner-link` does while its server does not listen yet).
	case unexpected(String)
}

/// The command channel of the Pi in a data directory.
struct CommandChannel: Hashable {
	let dataDirectory: URL

	/// How long one question may take, connecting included: as long as `pi-roam` gives its server (`ASK_MS`).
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

	/// Asks for the pid of the Pi's server, also of one that only starts.
	@concurrent func serverPid() async throws -> pid_t {
		let status = try await ask(#"{"kind":"status"}"#)
		guard ["running", "starting"].contains(status["kind"] as? String),
			let pid = HostBridgeWire.number(status["pid"]).flatMap({ pid_t(exactly: $0) }), pid > 1
		else { throw CommandChannelError.unexpected("a status without a pid") }
		return pid
	}

	/// Asks for a fresh owner link of the Pi at `origin` (as `origin()` gave it), which uses up the one before: the
	/// link's page on that origin, with its token in the fragment.
	///
	/// Off the caller's actor (`@concurrent`), like all the reading and checking of the answer: the caller
	/// gets the link.
	@concurrent func ownerLink(for origin: URL) async throws -> URL {
		// Asking for a link uses up the one before: a sign-in given up meanwhile (a window closed) asks for none, as the
		// exchange writes nothing once the task was cancelled.
		let text = try await run("owner-link", as: String.self)
		guard let link = URL(string: text) else {
			throw CommandChannelError.unexpected("an owner-link answer without a link")
		}
		// The owner link's page on the Pi's own origin, with its token: the app redeems it there, from the Pi's
		// document, and nowhere else. Under either of Pi Roam's own prefixes: it names it under `/_pi-roam/`, and
		// serves its routes under the old `/_p4/` too.
		guard link.scheme == "http", link.host() == "127.0.0.1", link.port == origin.port,
			PageRoute.ownPrefixes.contains(where: { link.path() == "\($0)sign-in/owner/" }),
			link.fragment()?.isEmpty == false
		else { throw CommandChannelError.unexpected("an owner link that is not the Pi's") }
		return link
	}

	/// Runs the Pi's server command `name` with the arguments `args` (none: the command takes none) and gives the value
	/// it answered, decoded as `Value`.
	///
	/// A trust boundary: `unknown` is `unknownCommand`; an answer that is no command's (a status, `failed`) or whose
	/// value does not decode as `Value` is `unexpected`; the caller checks the value's own rules. Off the caller's actor (`@concurrent`).
	@concurrent func run<Value: Decodable & Sendable>(
		_ name: String, args: [String: String]? = nil, as: Value.Type
	) async throws -> Value {
		let encoder = JSONEncoder()
		// Sorted, without escaped slashes: one request is one line, the same for the same command.
		encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
		let request = String(decoding: try encoder.encode(CommandRequest(name: name, args: args)), as: UTF8.self)
		let data = try await exchange(request)
		let decoder = JSONDecoder()
		guard let kind = try? decoder.decode(AnswerKind.self, from: data) else {
			throw CommandChannelError.unexpected("no JSON object")
		}
		// A command asked while the Pi's plugins load is answered with its status again (Pi Roam's `server.ts`).
		if kind.kind == "starting" { throw CommandChannelError.starting }
		if kind.kind == "unknown" { throw CommandChannelError.unknownCommand(name) }
		guard kind.kind == "answer" else {
			throw CommandChannelError.unexpected("\(name) answered \(kind.kind ?? "nothing")")
		}
		guard let answered = try? decoder.decode(AnsweredValue<Value>.self, from: data) else {
			throw CommandChannelError.unexpected("\(name) answered no value the app reads")
		}
		return answered.value
	}

	/// Sends `request` (one JSON object) as one line and reads one JSON object back, where `origin` and `run` run: off
	/// the caller's actor.
	private func ask(_ request: String) async throws -> [String: Any] {
		// A trust boundary: the answer of a process of this user's, checked by `exchange`.
		let data = try await exchange(request)
		guard let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
			throw CommandChannelError.unexpected("no JSON object")
		}
		return answer
	}

	/// Sends `request` (one JSON object) as one line and gives the line that came back.
	private func exchange(_ request: String) async throws -> Data {
		try await LocalSocket.exchange(
			in: dataDirectory.path(percentEncoded: false), line: Data("\(request)\n".utf8), timeout: Self.timeout)
	}
}

/// A command's request on the channel: `{"kind":"command","name":…,"args":…}`.
private struct CommandRequest: Encodable {
	let kind = "command"
	let name: String
	let args: [String: String]?
}

/// The kind of an answer on the channel.
private struct AnswerKind: Decodable {
	let kind: String?
}

/// A command's answer on the channel with its value.
private struct AnsweredValue<Value: Decodable>: Decodable {
	let value: Value
}
