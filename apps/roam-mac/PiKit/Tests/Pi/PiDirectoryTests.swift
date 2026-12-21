// The app's directory of Pis (PiDirectory.swift), on stand-in sources: its Pis are its sources' merged by identity in
// their order, each in the section of the source that lists it first, a Pi found by its identity; an own Pi of the
// Radius account another source's Pi registered as is that Pi, named as that source says, its Radius route after its
// own, shown in that source's section only, and its identity (a restored window's) finds that Pi, where a Pi shared
// with the account with the same server id stays its own; a merged Pi is in its first source's
// state unless that source could not tell (unknown, not answering) and another saw it run, then running (a Pi stopped
// here and online at Radius stopped, offline at Radius telling nothing); nothing refreshes before the launch's end,
// which refreshes every source; once ready, the app becoming active, any menu beginning to track, the Dock's menu
// opening, an ask (`RefreshPisAction`) and the end of each of its own starts (the default Pi's, a named Pi's made
// later) refresh every source; a request during a run is one more run after it, one at a time. The table's every row is
// PiDirectoryStateTests'.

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
				routes: [.socket(dataDirectory: URL(filePath: "/elsewhere/dev", directoryHint: .isDirectory))])
			let first = StandInSource(.loaded([.standIn("default"), .standIn("dev")]))
			let second = StandInSource(.failed(why: "gone", [.standIn("remote"), elsewhere]))
			let directory = PiDirectory(sources: [first, second])
			#expect(directory.pis.map(\.name) == ["default", "dev", "remote"])
			let dev = try #require(directory.pi(.local(name: "dev")))
			#expect(dev.state == .running, "named and in the state its first source says")
			#expect(dev.routes == Pi.standIn("dev").routes + elsewhere.routes, "its routes each source's in turn")
			#expect(directory.pi(.local(name: "test")) == nil)
			#expect(directory.pis(of: first).map(\.name) == ["default", "dev"])
			#expect(directory.pis(of: second).map(\.name) == ["remote"], "in the section of its first source only")
		}

		@Test func anOwnPiOfTheAccountThatAnotherSourcesPiRegisteredAsIsThatPiItsIdentityFindingIt() throws {
			let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
			let radius = { (server: String, name: String) in
				let id = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
				return Pi(id: id, name: name, state: .running, routes: [id.presumedRoute()])
			}
			var dev = Pi.standIn("dev", .stopped)
			dev.radiusServer = server
			let thisMac = StandInSource(.loaded([.standIn("default"), dev]))
			let account = StandInSource(
				.loaded([radius(server, "dev at Radius"), radius("1c6a3d4f-2b3c-4d4e-9fa0-b1c2d3e4f5a6", "studio")]))
			let directory = PiDirectory(sources: [thisMac, account])
			#expect(directory.pis.map(\.name) == ["default", "dev", "studio"])
			#expect(directory.pis(of: account).map(\.name) == ["studio"])
			#expect(directory.pis(of: thisMac).map(\.name) == ["default", "dev"])
			let restored = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
			let one = try #require(directory.pi(.local(name: "dev")))
			#expect(one.state == .stopped, "named and in the state This Mac says")
			#expect(one.routes == dev.routes + [restored.presumedRoute()], "its socket first, then Radius")
			#expect(one.radiusServer == server)
			#expect(directory.pi(restored) == one, "its Radius identity finds it")
			let studio = Pi.ID.radius(
				gateway: "https://radius.pi.dev", organization: "org", server: "1c6a3d4f-2b3c-4d4e-9fa0-b1c2d3e4f5a6")
			#expect(directory.pi(studio)?.name == "studio", "one This Mac does not list is the Radius Pi")
			dev.radiusServer = nil
			thisMac.listing = .loaded([.standIn("default"), dev])
			#expect(directory.pis(of: account).map(\.name) == ["dev at Radius", "studio"], "listed once more")
		}

		@Test func onlyTheAccountsOwnPiWithTheServerIDThisMacsPiRegisteredAsIsThatPi() throws {
			// Radius keeps a server id unique only within an organization: a Pi shared with the account from another
			// organization may carry the id This Mac's Pi registered as in the account's.
			let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
			let own = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
			let shared = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org-2", server: server)
			var dev = Pi.standIn("dev", .stopped)
			dev.radiusServer = server
			let thisMac = StandInSource(.loaded([.standIn("default"), dev]))
			let account = StandInSource(
				.loaded([
					Pi(id: own, name: "dev at Radius", state: .running, routes: [own.presumedRoute()]),
					Pi(
						id: shared, name: "lab · Other", state: .running, routes: [shared.presumedRoute()],
						shared: true),
				]))
			let directory = PiDirectory(sources: [thisMac, account])
			#expect(directory.pis(of: account).map(\.name) == ["lab · Other"], "the shared Pi is not hidden")
			#expect(directory.pi(own)?.id == .local(name: "dev"), "the account's own is This Mac's")
			let found = try #require(directory.pi(shared))
			#expect(found.id == shared, "the shared Pi opens itself, not This Mac's")
			#expect(found.routes == [shared.presumedRoute()])
			// Before Radius lists it (a window restored on it first), the local Pi's own Radius identity is no Pi of
			// This Mac's yet, and the shared one none either.
			account.listing = .loading
			#expect(directory.pi(own) == nil)
			#expect(directory.pi(shared) == nil)
		}

		@Test func aMergedPiIsInTheStateTheSourcesKnowBest() {
			let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
			let id = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
			// This Mac's state, Radius's (online running, offline stopped), the merged Pi's.
			let table: [(Pi.State, Pi.State, Pi.State)] = [
				(.running, .stopped, .running),
				(.unknown, .running, .running),
				(.notAnswering, .running, .running),
				(.stopped, .running, .stopped),
				(.unknown, .stopped, .unknown),
				(.notAnswering, .stopped, .notAnswering),
				(.starting, .running, .starting),
			]
			for (here, radius, merged) in table {
				var dev = Pi.standIn("dev", here)
				dev.radiusServer = server
				let directory = PiDirectory(sources: [
					StandInSource(.loaded([dev])),
					StandInSource(.loaded([Pi(id: id, name: "dev", state: radius, routes: [id.presumedRoute()])])),
				])
				#expect(directory.pi(.local(name: "dev"))?.state == merged, "This Mac \(here), Radius \(radius)")
			}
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

		@Test func theEndOfEachOfItsOwnStartsRefreshesEverySource() async throws {
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let localPis = fixture.localPis()
			let source = StandInSource()
			let directory = PiDirectory(sources: [source], localPis: localPis)
			directory.launched()
			try await until("the first refresh ended") { directory.machine.phase == .ready }
			localPis.defaultPi.startAsked()
			try await until("the start ended") { localPis.defaultPi.state == .started }
			try await until("its end refreshed") { source.ended == 2 }
			// A named Pi's start, made after the directory began following.
			let dev = try #require(localPis.start(of: .local(name: "dev")))
			dev.startAsked()
			try await until("dev's start ended") { dev.state == .started }
			try await until("its end refreshed") { source.ended == 3 }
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
