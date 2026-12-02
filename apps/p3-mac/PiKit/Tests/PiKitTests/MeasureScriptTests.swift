// The measurement's cleanup (scripts/measure.sh's `remove_run`): it removes the run's two Pis' stores and its work
// directory only once both stores are named; with one that cannot be, also as its Pi's directory is gone, it removes
// nothing and fails (Astra, review rounds 24 and 26: one store went though both were said kept; a gone directory was
// skipped). And measure.swift's interrupts (scripts/test-measure-interrupts.sh, with stand-ins: no screen, no app, no
// preferences of the developer's): one during a launch quits the launched instance, not another of the same
// executable, and one while the frames are taken away launches nothing (Astra, review rounds 27 and 28).
import Foundation
import Testing

@Suite struct MeasureScriptTests {
	/// The script, from this file's place in the checkout.
	private let script = URL(filePath: #filePath)
		.deletingLastPathComponent().appending(path: "../../../scripts/measure.sh").standardized

	/// The p3 Pi at the cleanup.
	enum P3Pi {
		/// Its store named.
		case named
		/// Its store not to be named (no hash).
		case unnamed
		/// Its directory gone: `pi_store` names nothing for it, as the script's, which enters the directory.
		case gone
	}

	/// Runs `remove_run` on a work directory with both Pis' directories, each Pi's store a directory of its own (Astra,
	/// review round 25: one for both let a cleanup of only the last pass), `pi_store` naming the blank Pi's, the p3 Pi's
	/// as `p3` says; gives whether it succeeded and whether the work directory and each store are still there.
	private func removeRun(_ p3: P3Pi) throws -> (succeeded: Bool, work: Bool, stores: [Bool]) {
		let files = FileManager.default
		let scratch = files.temporaryDirectory.appending(path: "pi-measure-test-\(UUID())", directoryHint: .isDirectory)
		let work = scratch.appending(path: "work", directoryHint: .isDirectory)
		let stores = ["blank-store", "p3-store"].map { scratch.appending(path: $0, directoryHint: .isDirectory) }
		let pis = [work.appending(path: "blank")] + (p3 == .gone ? [] : [work.appending(path: "p3")])
		for directory in pis + stores {
			try files.createDirectory(at: directory, withIntermediateDirectories: true)
		}
		defer { try? files.removeItem(at: scratch) }
		// The blank Pi's is named first: a store named before the one that cannot be is kept too.
		let other = p3 == .unnamed ? "return 1" : #"[ -d "$1" ] && echo "$SCRATCH/p3-store""#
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

	@Test func anInterruptQuitsOnlyTheLaunchedInstanceAndAdmitsNoLaunchAfterIt() throws {
		let shell = Process()
		shell.executableURL = URL(filePath: "/bin/sh")
		shell.arguments = [script.deletingLastPathComponent().appending(path: "test-measure-interrupts.sh").path]
		let output = Pipe()
		shell.standardOutput = output
		shell.standardError = output
		try shell.run()
		let printed = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
		shell.waitUntilExit()
		#expect(shell.terminationStatus == 0, "\(printed)")
	}

	@Test func bothStoresNamedItRemovesThemAndTheWork() throws {
		let (succeeded, work, stores) = try removeRun(.named)
		#expect(succeeded && !work && stores == [false, false])
	}

	@Test(arguments: [P3Pi.unnamed, .gone])
	func aStoreThatCannotBeNamedRemovesNothing(_ p3: P3Pi) throws {
		let (succeeded, work, stores) = try removeRun(p3)
		#expect(!succeeded && work && stores == [true, true])
	}
}
