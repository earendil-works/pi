// The measurement's cleanup (scripts/measure.sh's `remove_run`): it removes the run's two Pis' stores and its work
// directory only once both stores are named; with one that cannot be, it removes nothing and fails (Astra, review round
// 24: one store went though both were said kept).
import Foundation
import Testing

@Suite struct MeasureScriptTests {
	/// The script, from this file's place in the checkout.
	private let script = URL(filePath: #filePath)
		.deletingLastPathComponent().appending(path: "../../../scripts/measure.sh").standardized

	/// Runs `remove_run` on a work directory with both Pis' directories, `pi_store` naming `store` for the blank Pi's
	/// and, unless `failing`, for the other's too; gives whether it succeeded and whether the work directory and the
	/// store are still there.
	private func removeRun(failing: Bool) throws -> (succeeded: Bool, work: Bool, store: Bool) {
		let files = FileManager.default
		let work = files.temporaryDirectory.appending(path: "pi-measure-test-\(UUID())", directoryHint: .isDirectory)
		let store = files.temporaryDirectory.appending(path: "pi-store-test-\(UUID())", directoryHint: .isDirectory)
		for directory in [work.appending(path: "blank"), work.appending(path: "p3"), store] {
			try files.createDirectory(at: directory, withIntermediateDirectories: true)
		}
		defer {
			try? files.removeItem(at: work)
			try? files.removeItem(at: store)
		}
		let lookup = failing
			? #"pi_store() { if [ "$1" = "$blank" ]; then echo "$STORE"; else return 1; fi; }"#
			: #"pi_store() { echo "$STORE"; }"#
		let shell = Process()
		shell.executableURL = URL(filePath: "/bin/sh")
		shell.arguments = [
			"-c",
			#"eval "$(sed -n '/^remove_run() {$/,/^}$/p' "$0")"; work=$WORK; blank=$work/blank; pi=$work/p3; "#
				+ lookup + "; remove_run",
			script.path,
		]
		shell.environment = ["WORK": work.path, "STORE": store.path, "PATH": "/usr/bin:/bin"]
		shell.standardError = FileHandle.nullDevice
		try shell.run()
		shell.waitUntilExit()
		return (shell.terminationStatus == 0, files.fileExists(atPath: work.path), files.fileExists(atPath: store.path))
	}

	@Test func bothStoresNamedItRemovesThemAndTheWork() throws {
		let (succeeded, work, store) = try removeRun(failing: false)
		#expect(succeeded && !work && !store)
	}

	@Test func aStoreThatCannotBeNamedRemovesNothing() throws {
		let (succeeded, work, store) = try removeRun(failing: true)
		#expect(!succeeded && work && store)
	}
}
