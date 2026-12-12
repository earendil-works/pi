// The measurement's cleanup (scripts/measure.sh's `remove_run`), run on stand-in Pis' directories and stores.

import Foundation
import Testing

@testable import PiKit

@Suite struct MeasureScriptTests {
	/// The script, in the checkout's app folder.
	private let script = Checkout.appFolder.appending(path: "scripts/measure.sh")

	/// The p4 Pi at the cleanup.
	enum P4Pi {
		/// Its store named.
		case named
		/// Its store not to be named (no hash).
		case unnamed
		/// Its directory gone: `pi_store` names nothing for it, as the script's, which enters the directory.
		case gone
	}

	/// Runs `remove_run` on a work directory with both Pis' directories, each Pi's store a directory of its own (one
	/// for both would let a cleanup of only the last pass), `pi_store` naming the blank Pi's, the p4 Pi's as `p4` says;
	/// gives how it ended and whether the work directory and each store are still there.
	private func removeRun(_ p4: P4Pi) async throws -> (end: ChildEnd, work: Bool, stores: [Bool]) {
		let files = FileManager.default
		let scratch = files.temporaryDirectory.appending(path: "pi-measure-test-\(UUID())", directoryHint: .isDirectory)
		let work = scratch.appending(path: "work", directoryHint: .isDirectory)
		let stores = ["blank-store", "p4-store"].map { scratch.appending(path: $0, directoryHint: .isDirectory) }
		let pis = [work.appending(path: "blank")] + (p4 == .gone ? [] : [work.appending(path: "p4")])
		for directory in pis + stores {
			try files.createDirectory(at: directory, withIntermediateDirectories: true)
		}
		defer { try? files.removeItem(at: scratch) }
		// The blank Pi's is named first: a store named before the one that cannot be is kept too.
		let other = p4 == .unnamed ? "return 1" : #"[ -d "$1" ] && echo "$SCRATCH/p4-store""#
		let lookup =
			#"pi_store() { if [ "$1" = "$blank" ]; then echo "$SCRATCH/blank-store"; else "# + other + "; fi; }"
		let shell = try await ChildProcess.run(
			URL(filePath: "/bin/sh"),
			[
				"-c",
				#"eval "$(sed -n '/^remove_run() {$/,/^}$/p' "$0")"; "#
					+ #"work=$SCRATCH/work; blank=$work/blank; pi=$work/p4; "#
					+ lookup + "; remove_run",
				script.path,
			],
			environment: ["SCRATCH": scratch.path, "PATH": "/usr/bin:/bin"], deadline: .seconds(30))
		return (shell.end, files.fileExists(atPath: work.path), stores.map { files.fileExists(atPath: $0.path) })
	}

	@Test func bothStoresNamedItRemovesThemAndTheWork() async throws {
		let (end, work, stores) = try await removeRun(.named)
		#expect(end == .exited(0) && !work && stores == [false, false])
	}

	@Test(arguments: [P4Pi.unnamed, .gone])
	func aStoreThatCannotBeNamedRemovesNothing(_ p4: P4Pi) async throws {
		let (end, work, stores) = try await removeRun(p4)
		#expect(end == .exited(1) && work && stores == [true, true])
	}
}
