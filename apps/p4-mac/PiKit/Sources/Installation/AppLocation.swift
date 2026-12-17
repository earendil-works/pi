// Where the app runs, and how it moves to Applications (owner, 2026-12-05, ERNDL-1198; the offer at launch is
// AppMove.swift's): an app opened from its mounted disk image, or from a path macOS translocated it to (a quarantined
// app the person never moved in the Finder, run from a random read-only place), is on a read-only volume. From there
// copying its runtime crosses volumes, file by file with every hash checked: 97 s from the mounted DMG on an M2
// (2026-12-05), against about 1 s for one APFS clone from Applications.
//
// The move copies the bundle with `ditto` (25 to 27 s out of the mounted DMG, measured 2026-12-09) into a staging name
// beside the destination, takes the quarantine off every file of the copy (it would have macOS translocate the copy
// again: the person did not move it in the Finder; `ditto --noqtn` keeps it, measured on macOS 27.2), then renames it
// into place: no half-copied app is ever there. A copy of this app already there (the same bundle id) goes to the Trash
// first, unless it runs; any other app there (another bundle id under this app's name) is never touched, and stops the
// move. Both are asked again once the copy is ready (the copy takes half a minute, in which the person may open or
// replace what is there). Once the copy is in place, a copy of this app there under its name from before the rename
// to Pi Roam, `Pi.app`, goes to the Trash too, unless it runs; any other `Pi.app` (p2's, another bundle id) is left as
// it is, and so is one that could not go. Then the moved app is started once this one quit, and the disk image is
// ejected (Relaunch.swift); a translocated original stays where it is (finding it needs a private Security call).

import Darwin
import Foundation

/// Why the move did not happen.
enum AppMoveError: Error, Equatable {
	/// An app at the destination runs: the person quits it first.
	case running(URL)
	/// Another app is at the destination (another bundle id, or none: no app this one may replace): it is left as it
	/// is.
	case otherApp(URL, bundleID: String?)
	/// `ditto` did not copy the app: its last line, or how it ended.
	case copyFailed(String)
	/// A file of the copy kept its quarantine: its path and why.
	case quarantineKept(String)
}

extension AppMoveError: LocalizedError {
	/// The move's failure as the alert says it: the app's own reasons in its words, a failed step's line as given.
	var errorDescription: String? {
		switch self {
		case .running(let app):
			String(
				localized: "Quit the Pi Roam app in \(app.deletingLastPathComponent().standardizedFileURL.path) first.",
				bundle: .module)
		case .otherApp(let app, _):
			// What to do, with the app and its folder named as the Finder shows them (owner, 2026-12-15): `Pi Roam.app`
			// is "Pi Roam" in "Applications". Over 120 columns: the literal is the string catalog's key, kept whole.
			String(
				localized:
					"Another app named “\(Self.finderName(of: app))” is already in \(Self.finderName(of: app.deletingLastPathComponent())). Move it to the Trash or rename it, then open Pi Roam again.",
				bundle: .module)
		case .copyFailed(let line), .quarantineKept(let line): line
		}
	}

	/// The name the Finder shows for the item at `url`: an app without its extension where the Finder hides it, a
	/// folder in the person's language ("Applications").
	static func finderName(of url: URL) -> String {
		FileManager.default.displayName(atPath: url.standardizedFileURL.path)
	}
}

enum AppLocation {
	/// Whether the app at `bundle` runs from a read-only volume: its disk image, or a translocated path.
	///
	/// Asked of the file system itself: Foundation's `volumeIsReadOnly` says false for the sealed
	/// system volume (measured).
	static func isReadOnly(_ bundle: URL) -> Bool {
		var volume = statfs()
		return statfs(bundle.path(percentEncoded: false), &volume) == 0 && Int32(volume.f_flags) & MNT_RDONLY != 0
	}

	/// The folder the app moves to: `system` (`/Applications`) when the person may write there, else `Applications`
	/// in `home`, made when missing.
	static func applicationsFolder(
		system: URL = URL(filePath: "/Applications", directoryHint: .isDirectory), home: URL = .homeDirectory
	) throws -> URL {
		if access(system.path(percentEncoded: false), W_OK) == 0 { return system }
		let own = home.appending(path: "Applications", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true)
		return own
	}

	/// The disk image volume `bundle` runs from, to eject after the move: its volume, unless that is the system's or
	/// a translocation's.
	static func diskImage(of bundle: URL) -> URL? {
		guard isReadOnly(bundle), !bundle.path(percentEncoded: false).contains("/AppTranslocation/"),
			let volume = try? bundle.resourceValues(forKeys: [.volumeURLKey]).volume,
			volume.path(percentEncoded: false) != "/"
		else { return nil }
		return volume
	}

	/// How long the move's copy may take: 25 to 27 s out of the mounted DMG on an M2.
	static let copyDeadline = Duration.seconds(600)

	/// The app's name before the rename to Pi Roam: a copy of it there under that name goes once the move is done.
	static let formerName = "Pi.app"

	/// What is at a path the move may replace.
	private enum Occupant: Equatable {
		/// Nothing.
		case none
		/// An app of another bundle id, or no app (no bundle id): never replaced.
		case other(bundleID: String?)
		/// A copy of this app (the same bundle id) that runs.
		case running
		/// A copy of this app that does not run: it may go to the Trash.
		case copy
	}

	/// What is at `path`, for an app of the bundle id `own` (nil: none, so nothing is its copy); `isRunning` says
	/// whether an app runs from a path.
	private static func occupant(of path: URL, own: String?, isRunning: (URL) -> Bool) -> Occupant {
		guard FileManager.default.fileExists(atPath: path.path(percentEncoded: false)) else { return .none }
		let there = bundleID(of: path)
		guard let own, there == own else { return .other(bundleID: there) }
		return isRunning(path) ? .running : .copy
	}

	/// Copies the app at `bundle` into `folder`, under its name, without its quarantine: a staging copy first, then a
	/// copy of itself already there (if any) to the Trash, then the rename, then a copy of itself under `formerName`
	/// there (if any) to the Trash.
	///
	/// Only a copy of itself is replaced, an app of the same bundle id, and not while it runs (`isRunning` says whether
	/// an app runs from a path); anything else there stops the move, untouched (`otherApp`). Under `formerName` anything
	/// but such a copy stays, and the move is done whether it went or not. `trash` puts what is at a path in the Trash.
	/// Off the caller's actor (`@concurrent`): the walk that takes the quarantine off, the trash and the rename block
	/// their thread.
	@concurrent static func move(
		_ bundle: URL, into folder: URL, isRunning: (URL) -> Bool,
		trash: (URL) throws -> Void = { try FileManager.default.trashItem(at: $0, resultingItemURL: nil) }
	) async throws -> URL {
		let destination = folder.appending(path: bundle.lastPathComponent, directoryHint: .isDirectory)
		let own = bundleID(of: bundle)
		// Whether something is at the destination, once it is shown to be a copy of this app that does not run.
		func replaceable() throws -> Bool {
			switch occupant(of: destination, own: own, isRunning: isRunning) {
			case .none: return false
			case .other(let there): throw AppMoveError.otherApp(destination, bundleID: there)
			case .running: throw AppMoveError.running(destination)
			case .copy: return true
			}
		}
		// Asked before the copy too: what stops the move stops it before half a minute is spent on it.
		_ = try replaceable()
		let staging = folder.appending(
			path: ".\(bundle.lastPathComponent)-\(UUID().uuidString)", directoryHint: .isDirectory)
		let outcome = try await ChildProcess.run(
			URL(filePath: "/usr/bin/ditto"), [bundle.standardizedFileURL.path, staging.standardizedFileURL.path],
			deadline: copyDeadline)
		guard outcome.end == .exited(0) else {
			try? FileManager.default.removeItem(at: staging)
			throw AppMoveError.copyFailed(outcome.lastErrorLine ?? "ditto: \(outcome.end)")
		}
		do {
			try unquarantine(staging)
			// Asked again: the copy took half a minute, in which the person may have opened or replaced what is there.
			if try replaceable() { try trash(destination) }
			try FileManager.default.moveItem(at: staging, to: destination)
		} catch {
			try? FileManager.default.removeItem(at: staging)
			throw error
		}
		let former = folder.appending(path: formerName, directoryHint: .isDirectory)
		// The move is done: a copy under the former name that could not go stays, as one that runs does. The names
		// compared as the file system would: on a case-insensitive volume a moved `pi.app` is the former name's file.
		if bundle.lastPathComponent.lowercased() != formerName.lowercased(),
			occupant(of: former, own: own, isRunning: isRunning) == .copy
		{
			try? trash(former)
		}
		return destination
	}

	/// The bundle id in the `Contents/Info.plist` of the app at `app`, read from the file; nil when it has none.
	///
	/// From the file, not `Bundle`: it keeps what it read once, also of an app since replaced.
	static func bundleID(of app: URL) -> String? {
		let plist = app.appending(path: "Contents/Info.plist")
		guard let data = try? Data(contentsOf: plist),
			let info = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
		else { return nil }
		return info["CFBundleIdentifier"] as? String
	}

	/// Takes the quarantine off `folder` and everything in it, links aside (`Quarantine.remove(at:)`).
	private static func unquarantine(_ folder: URL) throws {
		var paths = [folder.standardizedFileURL.path]
		if let walk = FileManager.default.enumerator(atPath: paths[0]) {
			for case let path as String in walk { paths.append(paths[0] + "/" + path) }
		}
		for path in paths {
			do {
				try Quarantine.remove(at: path)
			} catch {
				throw AppMoveError.quarantineKept("\(path): \(error.reason)")
			}
		}
	}
}
