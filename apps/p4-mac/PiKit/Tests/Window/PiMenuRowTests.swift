// A Pi's row in the menu bar item's menu (PiMenuRow.swift), as tables. What VoiceOver and its help say of the Pi's
// state: "Starting" while the app's start runs, "Stopping" while its stop runs, else the state's words. A row opens its
// Pi but for a stopped Pi with no switch (the Radius account's, offline), which VoiceOver calls offline, and a Pi the
// app cannot show: their rows are disabled. A Pi of This Mac's switch: while the app's start runs it shows on, while
// its stop runs off, and otherwise whether something runs the Pi as the directory saw it (running, starting, not
// answering: on; stopped, unknown: off). In a build that starts no Pi its help is the command that switches it in
// Terminal, `pi-roam [--pi <name>]` to start it and with `stop` to stop it; where the app starts Pis, it has none. And
// what a row and its switch say of its Pi, shown and read as VoiceOver reads them (below).

import AppKit
import Foundation
import SwiftUI
import Testing

@testable import PiKit

@Suite struct PiMenuRowTests {
	private static let copy = RuntimeCopy(
		key: String(repeating: "a", count: 64), directory: URL(filePath: "/tmp/runtime/aaaa"),
		build: try! JSONDecoder.iso8601.decode(
			RuntimeBuild.self,
			from: Data(#"{"commit":"c","committedAt":"2026-12-09T00:00:00Z","node":"v26.13.1"}"#.utf8)))

	/// Every state of the app's start, and where the switch shows it: on, off, or as the directory says (nil).
	private static let starts: [(start: LocalPiState, shows: Bool?)] = [
		(.idle, nil), (.checking, true), (.attached, nil), (.copying, true), (.warming(copy, environment: [:]), true),
		(.starting, true), (.started, nil), (.failed(.timedOut), nil), (.unavailable, nil), (.stopping, false),
		(.stopped, nil),
	]

	/// Every state the directory says, and whether something runs the Pi in it.
	private static let states: [(state: Pi.State, on: Bool)] = [
		(.running, true), (.starting, true), (.notAnswering, true), (.stopped, false), (.unknown, false),
	]

	@Test func aRowOpensItsPiButAStoppedPiWithNoSwitchAndAPiTheAppCannotShowAreDisabled() {
		for state in [Pi.State.running, .starting, .notAnswering, .stopped, .unknown] {
			var pi = Pi(id: .local(name: "dev"), name: "dev", state: state, routes: [])
			#expect(PiMenuRow.opens(pi, switched: true), "switched, \(state)")
			#expect(PiMenuRow.opens(pi, switched: false) == (state != .stopped), "no switch, \(state)")
			pi.showable = false
			#expect(!PiMenuRow.opens(pi, switched: false), "cannot show, \(state)")
		}
	}

	@Test func voiceOverAndTheHelpSayAStartOrStopUnderWayElseTheStateAStoppedPiWithNoSwitchOffline() {
		for (start, shows) in Self.starts {
			for (state, _) in Self.states {
				let expected =
					switch (start, shows) {
					case (.stopping, _): "Stopping"
					case (_, true?): "Starting"
					default: state.words
					}
				#expect(PiMenuRow.value(state, start: start, switched: true) == expected, "\(start) \(state)")
			}
		}
		for (state, _) in Self.states {
			#expect(
				PiMenuRow.value(state, start: nil, switched: false) == (state == .stopped ? "Offline" : state.words),
				"no switch, \(state)")
		}
	}

	@Test func theSwitchShowsWhereTheStartOrStopGoesElseWhetherSomethingRunsThePi() {
		for (start, shows) in Self.starts {
			for (state, on) in Self.states {
				#expect(PiSwitch.isOn(state, start) == (shows ?? on), "\(start) \(state)")
			}
		}
	}

	@Test func inABuildThatStartsNoPiTheHelpIsTheCommandThatSwitchesIt() {
		#expect(PiSwitch.help(.local(name: "dev"), on: false, canStart: false) == "pi-roam --pi dev")
		#expect(PiSwitch.help(.local(name: "dev"), on: true, canStart: false) == "pi-roam --pi dev stop")
		#expect(PiSwitch.help(.defaultPi, on: true, canStart: false) == "pi-roam stop")
		#expect(PiSwitch.help(.defaultPi, on: false, canStart: true) == nil)
	}
}

// What a row says of its Pi, read as VoiceOver reads it: the listed Pi's name (a Radius Pi's as Radius names it, a Pi
// of This Mac's the name its owner gave it at Radius), its id's only while the directory does not list it. In
// `OnScreen`: the rows are shown in windows of their own, and the accessibility tree is the app's.
extension OnScreen {
	@Suite @MainActor struct PiMenuRowNameTests {
		/// What VoiceOver reads of the row of `id`, of `directory`'s Pis, shown in a window of its own: its elements'
		/// labels (the row's, and its switch's), once SwiftUI built `elements` of them.
		private static func read(
			_ id: Pi.ID, in directory: PiDirectory, localPis: LocalPis, elements: Int
		) async throws -> [String] {
			let row = NSHostingView(
				rootView: PiMenuRow(
					id: id, directory: directory, localPis: localPis, highlight: MenuRowHighlight(), open: {}))
			row.setFrameSize(NSSize(width: 280, height: PiMenuRow.height))
			let window = NSWindow(contentRect: row.frame, styleMask: .borderless, backing: .buffered, defer: false)
			window.isReleasedWhenClosed = false
			defer { window.close() }
			window.contentView = row
			window.orderFrontRegardless()
			return try await withAccessibilityTree {
				try await until("the row's elements built") { row.accessibilityLabels.count == elements }
				return row.accessibilityLabels
			}
		}

		@Test func aRowAndItsSwitchSayTheListedPisNameItsIdsOnlyWhileUnlisted() async throws {
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let localPis = fixture.localPis()
			let server = "61b8414f-a900-4521-8c44-6d68aac007c8"
			let radius = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
			// A Pi of This Mac named by the name its owner gave it at Radius (ThisMacSource.swift).
			let studio = Pi(id: .local(name: "dev"), name: "Studio", state: .running, routes: Pi.standIn("dev").routes)
			let directory = PiDirectory(sources: [
				StandInSource(.loaded([studio])),
				StandInSource(.loaded([Pi(id: radius, name: "Christian’s MacBook Air", state: .running, routes: [])])),
			])
			#expect(
				try await Self.read(radius, in: directory, localPis: localPis, elements: 1) == [
					"Christian’s MacBook Air"
				],
				"a Radius Pi's as Radius names it, not its server id's")
			#expect(
				try await Self.read(.local(name: "dev"), in: directory, localPis: localPis, elements: 2)
					== ["Studio", "Studio"], "the row and its switch: the name its owner gave it")
			#expect(
				try await Self.read(.local(name: "gone"), in: directory, localPis: localPis, elements: 2)
					== ["gone", "gone"], "unlisted: its id's")
		}
	}
}
