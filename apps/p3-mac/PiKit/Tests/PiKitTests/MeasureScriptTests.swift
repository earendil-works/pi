// The measurement's cleanup (scripts/measure.sh's `remove_run`): it removes the run's two Pis' stores and its work
// directory only once both stores are named; with one that cannot be, it removes nothing and fails (Astra, review round
// 24: one store went though both were said kept).
import Foundation
import Testing

@Suite struct MeasureScriptTests {
	/// The script, from this file's place in the checkout.
	private let script = URL(filePath: #filePath)
		.deletingLastPathComponent().appending(path: "../../../scripts/measure.sh").standardized

	/// Runs `remove_run` on a work directory with both Pis' directories, each Pi's store a directory of its own (Astra,
	/// review round 25: one for both let a cleanup of only the last pass), `pi_store` naming the blank Pi's, and the p3
	/// Pi's only when `bothNamed`; gives whether it succeeded and whether the work directory and each store are still there.
	private func removeRun(bothNamed: Bool) throws -> (succeeded: Bool, work: Bool, stores: [Bool]) {
		let files = FileManager.default
		let scratch = files.temporaryDirectory.appending(path: "pi-measure-test-\(UUID())", directoryHint: .isDirectory)
		let work = scratch.appending(path: "work", directoryHint: .isDirectory)
		let stores = ["blank-store", "p3-store"].map { scratch.appending(path: $0, directoryHint: .isDirectory) }
		for directory in [work.appending(path: "blank"), work.appending(path: "p3")] + stores {
			try files.createDirectory(at: directory, withIntermediateDirectories: true)
		}
		defer { try? files.removeItem(at: scratch) }
		// The blank Pi's is named first: a store named before the one that cannot be is kept too.
		let other = bothNamed ? #"echo "$SCRATCH/p3-store""# : "return 1"
		let lookup = #"pi_store() { if [ "$1" = "$blank" ]; then echo "$SCRATCH/blank-store"; else "# + other + "; fi; }"
		let shell = Process()
		shell.executableURL = URL(filePath: "/bin/sh")
		shell.arguments = [
			"-c",
			#"eval "$(sed -n '/^remove_run() {$/,/^}$/p' "$0")"; work=$SCRATCH/work; blank=$work/blank; pi=$work/p3; "#
				+ lookup + "; remove_run",
			script.path,
		]
		shell.environment = ["SCRATCH": scratch.path, "PATH": "/usr/bin:/bin"]
		shell.standardError = FileHandle.nullDevice
		try shell.run()
		shell.waitUntilExit()
		return (
			shell.terminationStatus == 0, files.fileExists(atPath: work.path), stores.map { files.fileExists(atPath: $0.path) }
		)
	}

	@Test func bothStoresNamedItRemovesThemAndTheWork() throws {
		let (succeeded, work, stores) = try removeRun(bothNamed: true)
		#expect(succeeded && !work && stores == [false, false])
	}

	@Test func aStoreThatCannotBeNamedRemovesNothing() throws {
		let (succeeded, work, stores) = try removeRun(bothNamed: false)
		#expect(!succeeded && work && stores == [true, true])
	}
}
