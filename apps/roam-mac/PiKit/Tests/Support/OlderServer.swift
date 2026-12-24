// A running Pi the app started from another build, for LocalPiTests and ServerUpdateTests: a runtime copy in the
// fixture's root and the socket that answers as its server. Its process is a pid alone, whose program the fixture's
// copies are told (`StandInRuntime.programs`): macOS ends a copied system program, so no real one can stand in.

import Foundation

@testable import PiKit

/// A runtime copy of another build, and the socket of the Pi that runs from it.
struct OlderServer {
	let socket: HeldSocket

	/// The copy `older-<pid>` in the fixture's root, its build made at `committedAt`, and its server `pid`, its socket in
	/// `directory` (a fresh one unless given).
	init(_ fixture: StandInRuntime, pid: pid_t = 4242, committedAt: String, in directory: URL? = nil) throws {
		let copy = fixture.root.appending(path: "older-\(pid)", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: copy, withIntermediateDirectories: true)
		try Data(#"{ "commit": "old", "committedAt": "\#(committedAt)", "node": "v26.13.1" }"#.utf8)
			.write(to: copy.appending(path: "build.json", directoryHint: .notDirectory))
		socket = try HeldSocket(
			status: #"{"kind":"running","pid":\#(pid),"workers":[],"port":8789,"version":"0.0.1","startedAt":1}"#,
			command: nil, in: directory)
	}
}
