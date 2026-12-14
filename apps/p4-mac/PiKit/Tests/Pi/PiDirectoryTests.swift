// The app's directory of Pis (PiDirectory.swift), on stand-in sources: its Pis are its sources' merged by identity in
// their order, a Pi found by its identity; nothing refreshes before the launch's end, which refreshes every source;
// once ready, the app becoming active, any menu beginning to track, the Dock's menu opening, an ask
// (`RefreshPisAction`) and the end of its own start of the default Pi refresh every source; a request during a run is
// one more run after it, one at a time. The table's every row is PiDirectoryStateTests'.

import AppKit
import Foundation
import Testing

@testable import PiKit

// In `OnScreen`: the directory follows the app's activation and every menu's tracking, which other suites post.
extension OnScreen {
	@Suite @MainActor struct PiDirectoryTests {
		/// A directory of `sources` that is ready: launched, each first refresh ended.
		private func ready(_ sources: [StandInSource]) async throws -> PiDirectory {
			let directory = PiDirectory(sources: sources)
			directory.launched()
			try await until("the first refreshes ended") { directory.machine.phase == .ready }
			return directory
		}

		@Test func itsPisAreItsSourcesMergedByIdentityInTheirOrder() throws {
			let elsewhere = Pi(
				id: .local(name: "dev"), name: "dev elsewhere", state: .stopped,
				routes: [.socket(dataDirectory: URL(filePath: "/elsewhere/dev", directoryHint: .isDirectory))],
				startable: false)
			let first = StandInSource(.loaded([.standIn("default", startable: true), .standIn("dev")]))
			let second = StandInSource(.failed(why: "gone", [.standIn("remote"), elsewhere]))
			let directory = PiDirectory(sources: [first, second])
			#expect(directory.pis.map(\.name) == ["default", "dev", "remote"])
			let dev = try #require(directory.pi(.local(name: "dev")))
			#expect(dev.state == .running, "named and in the state its first source says")
			#expect(dev.routes == Pi.standIn("dev").routes + elsewhere.routes, "its routes each source's in turn")
			#expect(directory.pi(.defaultPi)?.startable == true)
			#expect(directory.pi(.local(name: "test")) == nil)
		}

		@Test func nothingRefreshesBeforeTheLaunchsEndWhichRefreshesEverySource() async throws {
			let sources = [StandInSource(), StandInSource()]
			let directory = PiDirectory(sources: sources)
			directory.refresh()
			directory.dockMenuOpened()
			NotificationCenter.default.post(name: NSApplication.didBecomeActiveNotification, object: NSApp)
			postNotification(NSMenu.didBeginTrackingNotification, object: NSMenu()).end()
			// A refresh would have started at once, in a task of the main actor's: let it.
			await Task.yield()
			#expect(sources.map(\.started) == [0, 0])
			directory.launched()
			try await until("every source refreshed") { sources.map(\.ended) == [1, 1] }
		}

		@Test func onceReadyActivationAMenuTheDocksMenuAndAnAskRefreshEverySource() async throws {
			let sources = [StandInSource(), StandInSource()]
			let directory = try await ready(sources)
			NotificationCenter.default.post(name: NSApplication.didBecomeActiveNotification, object: NSApp)
			try await until("activation refreshed") { sources.map(\.ended) == [2, 2] }
			postNotification(NSMenu.didBeginTrackingNotification, object: NSMenu()).end()
			try await until("a menu refreshed") { sources.map(\.ended) == [3, 3] }
			directory.dockMenuOpened()
			try await until("the Dock's menu refreshed") { sources.map(\.ended) == [4, 4] }
			RefreshPisAction(directory: directory)()
			try await until("an ask refreshed") { sources.map(\.ended) == [5, 5] }
		}

		@Test func theEndOfItsOwnStartOfTheDefaultPiRefreshesEverySource() async throws {
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let localPi = fixture.localPi()
			let source = StandInSource()
			let directory = PiDirectory(sources: [source], localPi: localPi)
			directory.launched()
			try await until("the first refresh ended") { directory.machine.phase == .ready }
			localPi.startAsked()
			try await until("the start ended") { localPi.state == .started }
			try await until("its end refreshed") { source.ended == 2 }
		}

		@Test func aRequestDuringARunIsOneMoreRunAfterItOneAtATime() async throws {
			let source = StandInSource()
			let directory = try await ready([source])
			source.holding = true
			directory.refresh()
			try await until("the run holds") { source.started == 2 }
			directory.refresh()
			directory.dockMenuOpened()
			directory.refresh()
			#expect(source.started == 2, "one run at a time")
			source.releaseWaiting()
			try await until("one more run holds") { source.started == 3 }
			source.release()
			try await until("it ended") { source.ended == 3 && directory.machine.sources == [.idle] }
			#expect(source.mostAtOnce == 1)
		}
	}
}
