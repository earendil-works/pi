// The website data store of the Pi a window shows: each Pi has its own, persistent (owner, 2026-11-28). The reason
// given then was p3's sign-in cookie: with one store, the local Pi and a teammate's remote Pi would each get the
// other's cookie on every request, since a browser shares cookies between the ports of one host. Pi Roam keeps its
// sign-in in local storage instead, which is the origin's, port included. The decision stands, for two reasons that
// still hold: cookies any page of a Pi sets are still shared per host, and each Pi's data (its sign-in, what its page
// keeps) goes with its store when the store is removed. As p2-mac does (`apps/p2-mac/Sources/P2Mac/Brain.swift`,
// `dataStoreID`), the store's identifier is a UUID made of the first 16 bytes of SHA-256 of `pi-roam:<key>`.
//
// The key is the Pi's id once the app can read it without opening the Pi's store (ERNDL-1088, "What the commands need
// underneath", 1: the id in `pi.json`). Until then it is the Pi's data directory, by its real path as Pi Roam knows a
// Pi (`apps/roam/src/files.ts`), else as given while there is no directory yet; the window's command channel uses the
// same directory, so the store and the Pi it signs in to never part. A directory moved, or first seen through a link
// before it existed, gets a new store: the app signs in again by itself, and the Pi's data is untouched, but what the
// page kept in the browser (its local storage: pane layouts) starts empty, and the old store stays on disk. The same
// holds once, when the key becomes the Pi's id. A Pi reached through Radius has no data directory here: its key is
// `radius:<gateway>/<organization>/<server id>`, which names it at Radius.

import CryptoKit
import Darwin
import Foundation

/// The Pi's data directory as the app knows it: its real path, else (no directory yet) the absolute path as given,
/// without a trailing slash and with its `..` kept (a link before it may lead elsewhere).
func piDataDirectory(_ dataDirectory: URL) -> URL {
	var path = dataDirectory.absoluteURL.path(percentEncoded: false)
	while path.count > 1, path.hasSuffix("/") { path.removeLast() }
	let real = realpath(path, nil)
	defer { free(real) }
	return URL(filePath: real.map { String(cString: $0) } ?? path, directoryHint: .isDirectory)
}

/// The identifier of the data store of the Pi in `directory`, as `piDataDirectory` gives it (resolved once, by the
/// caller, for the store and the command channel alike): the same for the same directory, in every run.
func piDataStoreID(for directory: URL) -> UUID {
	// The path of a directory's URL ends with a slash; the key is the path without it.
	var key = directory.path(percentEncoded: false)
	if key.count > 1, key.hasSuffix("/") { key.removeLast() }
	return piDataStoreID(key: key)
}

/// The identifier of the data store of the Pi of a Radius account at `gateway`, in the organization `organization`,
/// with the Radius server id `server`: the same in every run.
func piDataStoreID(gateway: String, organization: String, server: String) -> UUID {
	piDataStoreID(key: "radius:\(gateway)/\(organization)/\(server)")
}

/// The identifier of the data store of the Pi `key` names: the first 16 bytes of SHA-256 of `pi-roam:<key>`.
private func piDataStoreID(key: String) -> UUID {
	let digest = Array(SHA256.hash(data: Data("pi-roam:\(key)".utf8)))
	return UUID(
		uuid: (
			digest[0], digest[1], digest[2], digest[3], digest[4], digest[5], digest[6], digest[7],
			digest[8], digest[9], digest[10], digest[11], digest[12], digest[13], digest[14], digest[15]
		))
}
