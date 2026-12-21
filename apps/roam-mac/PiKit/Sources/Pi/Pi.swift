// A Pi as the app knows it: one per Pi, whatever lists it. Sources list Pis (PiSource.swift), the app's directory
// merges them by their identity (PiDirectory.swift); the windows and menus read Pis, never where they come from. A Pi's
// identity is what a window keeps across launches (its restored value, PiWindow.swift); its state is its source's last
// word on it; its routes say how a window reaches it, best first.
//
// This Mac's Pis are named by Pi Roam's names (`pi-roam --pi <name>`; the default Pi is `default`), their data
// directories in the Pis folder (`packages/env/docs/paths.md`); the dev app keeps its own apart, each in a directory of
// its own (`Pi.Place`). A Pi's name is Pi Roam's rule wherever the app reads one (`pi-roam list`'s answer) or uses one
// (the command a cover offers to copy): it holds nothing a shell reads. A Pi of the Radius account the default Pi is
// signed in to (RadiusSource.swift) is named by where Radius keeps it: its gateway, its organization and its Radius
// server id. A Pi of this Mac that registered with Radius says its server id (`radiusServer`), so the directory makes
// one Pi of it and the account's own Pi of that id, this Mac's; while it runs, it is named by the name an owner gave it
// at Radius, if any (ThisMacSource.swift).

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
		/// by the Pi in the data directory `via`, the one signed in to the account (the default Pi).
		case radius(gateway: String, organization: String, server: String, via: URL)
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
	/// The default Pi's name, as Pi Roam names it.
	static let defaultName = "default"

	/// Whether Pi Roam takes `name` as a Pi's name (`apps/roam/src/files.ts`, `isPiName`): a lower case letter or a
	/// digit, then up to 31 of them, `-` or `_`.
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
	/// No variable moves it, as none moves Pi Roam's on macOS: the app started from Finder sees no shell's, and must
	/// find the Pi `pi-roam` in Terminal runs.
	static func pisFolder(home: URL) -> URL {
		home.appending(path: "Library/Application Support/Pi/pis", directoryHint: .isDirectory)
	}

	/// The data directory Pi Roam keeps the Pi `name` in, for the home folder `home`: in its Pis folder.
	static func dataDirectory(of name: String, home: URL) -> URL {
		pisFolder(home: home).appending(path: name, directoryHint: .isDirectory)
	}

	/// Where the app keeps its Pis of this Mac, by its variant (README, "Variants"): the one place each pi-roam the app
	/// runs is told, and the app's paths are read from.
	enum Place: Hashable, Sendable {
		/// Pi Roam's own Pis of the home folder, by name (`pi-roam [--pi <name>]`), listed by `pi-roam list --json`,
		/// their data directories in `pis` (`Pi.pisFolder`): the public app's, the Pis `pi-roam` in Terminal manages.
		case standard(pis: URL)
		/// Each Pi in a directory of its own, `<pis>/<name>` (`pi-roam --dir`: its config, plugins, log and cache
		/// there too), listed by reading `pis`: the dev app's, `~/Library/Application Support/Pi Dev/pis`, apart from
		/// Pi Roam's own.
		case folder(pis: URL)

		/// The folder of its Pis' data directories.
		var pis: URL {
			switch self {
			case .standard(let pis), .folder(let pis): pis
			}
		}

		/// The data directory of the Pi `name`.
		func dataDirectory(of name: String) -> URL {
			pis.appending(path: name, directoryHint: .isDirectory)
		}

		/// The arguments that name the Pi `name` to pi-roam: none for the default Pi and `--pi <name>` for another
		/// one of Pi Roam's own, as a person's `pi-roam` names them; `--dir <its data directory>` in a folder.
		func arguments(naming name: String) -> [String] {
			switch self {
			case .standard: name == Pi.defaultName ? [] : ["--pi", name]
			case .folder: ["--dir", directoryPath(of: name)]
			}
		}

		/// The path of the data directory of the Pi `name` as `--dir` takes it, with no trailing slash.
		func directoryPath(of name: String) -> String {
			pis.appending(path: name, directoryHint: .notDirectory).path(percentEncoded: false)
		}

		/// The place of the app with the folder `folder` in Application Support (its `PiAppFolder`), for the home
		/// folder `home`: Pi Roam's own for `Pi`, its Pis folder of `home`; else that folder's `pis`.
		static func of(folder: String, home: URL) -> Place {
			if folder == "Pi" { return .standard(pis: pisFolder(home: home)) }
			return .folder(
				pis: home.appending(path: "Library/Application Support/\(folder)/pis", directoryHint: .isDirectory))
		}
	}

	/// The app's folder in Application Support (README, "Variants"): `Pi`, the dev app's `Pi Dev`.
	///
	/// Its `Info.plist` key `PiAppFolder`, from `Config/App.xcconfig`; `Pi` where the bundle names none (a test
	/// runner's). It holds the app's own files (its runtime copies) and names its Pis' place (`place`).
	static let appFolder =
		(Bundle.main.object(forInfoDictionaryKey: "PiAppFolder") as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Pi"

	/// Where the app keeps its Pis, in its home folder (`URL.homeDirectory`).
	static let place = Place.of(folder: appFolder, home: .homeDirectory)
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

	/// How a window reaches it where no source says: a Pi of this Mac in its data directory in `place` (the app's), as
	/// Pi Roam keeps it; a Radius Pi through Radius, opened by the default Pi there in its organization, as the
	/// account's own or shared with it as the account lists it (RadiusConnection.swift).
	func presumedRoute(place: Pi.Place = Pi.place) -> Pi.Route {
		switch self {
		case .local(let name):
			.socket(dataDirectory: place.dataDirectory(of: name))
		case .radius(let gateway, let organization, let server):
			.radius(
				gateway: gateway, organization: organization, server: server,
				via: place.dataDirectory(of: Pi.defaultName))
		}
	}

	/// The command that starts it in Terminal, in the app's place (`command(place:)`).
	var command: String? { command(place: Pi.place) }

	/// The command that starts it in Terminal in `place`: `pi-roam` for Pi Roam's own default Pi, else
	/// `pi-roam --pi <name>`, and `pi-roam --dir '<data directory>'` in a folder; none for a name Pi Roam does not take
	/// (a value restored from another version, say), which Pi Roam would refuse, and none for a Radius Pi, which runs
	/// elsewhere.
	///
	/// A name Pi Roam takes needs no quoting: it holds nothing the shell reads. A data directory is quoted.
	func command(place: Pi.Place) -> String? {
		guard case .local(let name) = self, Pi.isPiName(name) else { return nil }
		switch place {
		case .standard: return name == Pi.defaultName ? "pi-roam" : "pi-roam --pi \(name)"
		case .folder:
			let path = place.directoryPath(of: name).replacing("'", with: #"'\''"#)
			return "pi-roam --dir '\(path)'"
		}
	}
}
