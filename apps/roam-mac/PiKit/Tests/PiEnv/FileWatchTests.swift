// The watch of agent.json, given a folder path through a link (`/tmp`) as FSEvents never reports it.

import Darwin
import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct FileWatchTests {
	private final class Told: Sendable {
		private let count = Mutex(0)
		var times: Int { count.withLock { $0 } }
		func tell() { count.withLock { $0 += 1 } }
	}

	enum Change: CaseIterable {
		/// pi-env's atomic write.
		case renamedOver
		/// The watch begins before the first enrollment.
		case madeInAFolderMadeLater
		/// pi-env's uninstall (Rust's `remove_dir_all`), then a new enrollment.
		case folderRemovedWholeAndMadeAgain
	}

	@Test(arguments: Change.allCases)
	func `a change is told`(change: Change) async throws {
		let parent = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: parent) }
		let folder = parent.appending(path: "env", directoryHint: .isDirectory)
		let agent = folder.appending(path: "agent.json")
		if change != .madeInAFolderMadeLater {
			try FileManager.default.createDirectory(
				at: folder.appending(path: "bin"), withIntermediateDirectories: true)
			for file in [agent, folder.appending(path: "bin/pi-env")] { try Data("{}".utf8).write(to: file) }
		}
		let told = Told()
		let watch = try #require(FileWatch("agent.json", in: folder, queue: .main) { told.tell() })
		switch change {
		case .renamedOver:
			try Data("{}".utf8).write(to: folder.appending(path: "agent.json.new"))
			try #require(rename(folder.appending(path: "agent.json.new").path, agent.path) == 0)
			try await until("told") { told.times >= 1 }
		case .madeInAFolderMadeLater:
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
			try Data("{}".utf8).write(to: agent)
			try await until("told") { told.times >= 1 }
		case .folderRemovedWholeAndMadeAgain:
			try FileManager.default.removeItem(at: folder)
			try await until("the removal told") { told.times >= 1 }
			let removed = told.times
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
			try await until("the folder made again told") { told.times > removed }
		}
		withExtendedLifetime(watch) {}
	}
}
