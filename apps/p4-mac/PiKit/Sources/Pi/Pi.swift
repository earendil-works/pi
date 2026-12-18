// A Pi as the app knows it: one per Pi, whatever lists it. Sources list Pis (PiSource.swift), the app's directory
// merges them by their identity (PiDirectory.swift); the windows and menus read Pis, never where they come from. A Pi's
// identity is what a window keeps across launches (its restored value, PiWindow.swift); its state is its source's last
// word on it; its routes say how a window reaches it, best first.
//
// This Mac's Pis are named by p4's names (`pi-roam --pi <name>`; the default Pi is `default`), their data directories
// in the Pis folder (`packages/env/docs/paths.md`). A Pi's name is p4's rule wherever the app reads one (`pi-roam
// list`'s answer) or uses one (the command a cover offers to copy): it holds nothing a shell reads. A Pi of the Radius
// account the default Pi is signed in to (RadiusSource.swift) is named by where Radius keeps it: its gateway, its
// organization and its Radius server id. A Pi of this Mac that registered with Radius says its server id
// (`radiusServer`), so the directory makes one Pi of it and the account's own Pi of that id, this Mac's; while it runs,
// it is named by the name an owner gave it at Radius, if any (ThisMacSource.swift).

import Foundation

/// A Pi as the app knows it: one per Pi, whatever source lists it.
public struct Pi: Identifiable, Hashable, Sendable {
	/// A Pi's identity across launches.
	///
	/// A stored format (each window's restored value, SwiftUI's state restoration keeps it): a case or a field renamed
	/// is a window that no longer finds its Pi.
	public enum ID: Hashable, Codable, Sendable {
		/// A Pi of this Mac, by its name (`pi-roam --pi <name>`; the default Pi is `default`).
		case local(name: String)
		/// A Pi of a Radius account: its gateway (an address), its organization's id and its Radius server id.
		case radius(gateway: String, organization: String, server: String)
	}

	/// A Pi's state, as its source last saw it.
	enum State: Hashable, Sendable {
		/// Its server runs.
		case running
		/// Its server is starting, or its supervisor is between two starts.
		case starting
		/// Nothing runs it.
		case stopped
		/// Something holds its socket and does not answer: its server, or its supervisor.
		case notAnswering
		/// Not known: not listed yet, or its source could not ask it.
		case unknown

		/// Whether something runs the Pi, its server or its supervisor: the menu bar item's switch shows it on.
		var isOn: Bool {
			switch self {
			case .running, .starting, .notAnswering: true
			case .stopped, .unknown: false
			}
		}
	}

	/// How a window reaches a Pi.
	enum Route: Hashable, Sendable {
		/// The command channel in its data directory (CommandChannel.swift); its website data store is keyed by that
		/// directory (PiDataStore.swift).
		case socket(dataDirectory: URL)
		/// Through Radius (RadiusConnection.swift): its gateway, its organization's id and its Radius server id, opened
		/// by the Pi in the data directory `via`, the one signed in to the account (the default Pi); `shared`, a Pi
		/// another person shares with the account, which `radius-open` is told the organization of.
		case radius(gateway: String, organization: String, server: String, shared: Bool, via: URL)
	}

	/// Its identity.
	public let id: ID
	/// Its name, as the app shows it: for a Pi of this Mac, its local name, or the name an owner gave it at Radius.
	let name: String
	/// Its state, as its source last saw it.
	let state: State
	/// How a window reaches it, best first.
	let routes: [Route]
	/// The Radius server id it registered as, if its source knows one: a Pi of this Mac linked for remote access.
	var radiusServer: String? = nil
	/// Whether the app can show its page: not a Pi whose page speaks no host bridge (a p2 Pi listed by Radius).
	var showable = true
	/// Whether another person shares it with the Radius account: the menus list it under "Shared with you".
	var shared = false
}

extension Pi {
	/// The default Pi's name, as p4 names it.
	static let defaultName = "default"

	/// Whether p4 takes `name` as a Pi's name (`apps/p4/src/files.ts`, `isPiName`): a lower case letter or a digit,
	/// then up to 31 of them, `-` or `_`.
	static func isPiName(_ name: String) -> Bool {
		let scalars = Array(name.unicodeScalars)
		guard let first = scalars.first, (1...32).contains(scalars.count), isLetterOrDigit(first) else { return false }
		return scalars.dropFirst().allSatisfy { isLetterOrDigit($0) || $0 == "-" || $0 == "_" }
	}

	/// Whether `scalar` is a lower case ASCII letter or a digit.
	private static func isLetterOrDigit(_ scalar: Unicode.Scalar) -> Bool {
		("a"..."z").contains(scalar) || ("0"..."9").contains(scalar)
	}

	/// The folder of the data directories of a Mac's Pis, each named as its Pi, for the home folder `home`:
	/// `<home>/Library/Application Support/Pi/pis` (`packages/env/docs/paths.md`).
	///
	/// No variable moves it, as none moves p4's on macOS: the app started from Finder sees no shell's, and must find
	/// the Pi `pi-roam` in Terminal runs.
	static func pisFolder(home: URL) -> URL {
		home.appending(path: "Library/Application Support/Pi/pis", directoryHint: .isDirectory)
	}

	/// The data directory p4 keeps the Pi `name` in, for the home folder `home`: in its Pis folder.
	static func dataDirectory(of name: String, home: URL) -> URL {
		pisFolder(home: home).appending(path: name, directoryHint: .isDirectory)
	}
}

extension Pi.ID {
	/// The default Pi: the one the app starts, and a new window's.
	public static let defaultPi = Pi.ID.local(name: Pi.defaultName)

	/// Its name where no source names it: a window restored before the list knows its Pi, a Radius Pi that reported
	/// no name.
	///
	/// A Radius Pi's is the first group of its server id's digits.
	var name: String {
		switch self {
		case .local(let name): name
		case .radius(_, _, let server): String(server.prefix { $0 != "-" })
		}
	}

	/// How a window reaches it where no source says: a Pi of this Mac in its data directory in the Pis folder of the
	/// home folder `home` (the app's), as Pi Roam keeps it; a Radius Pi through Radius, opened by the default Pi there
	/// as the account's own (a Pi shared with the account in another organization opens once the account lists it).
	func presumedRoute(home: URL = .homeDirectory) -> Pi.Route {
		switch self {
		case .local(let name):
			.socket(dataDirectory: Pi.dataDirectory(of: name, home: home))
		case .radius(let gateway, let organization, let server):
			.radius(
				gateway: gateway, organization: organization, server: server, shared: false,
				via: Pi.dataDirectory(of: Pi.defaultName, home: home))
		}
	}

	/// The command that starts it in Terminal: `pi-roam` for the default Pi, else `pi-roam --pi <name>`; none for a
	/// name p4 does not take (a value restored from another version, say), which p4 would refuse, and none for a Radius
	/// Pi, which runs elsewhere.
	///
	/// A name p4 takes needs no quoting: it holds nothing the shell reads.
	var command: String? {
		switch self {
		case .local(Pi.defaultName): "pi-roam"
		case .local(let name) where Pi.isPiName(name): "pi-roam --pi \(name)"
		case .local, .radius: nil
		}
	}
}
