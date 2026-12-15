// The menus of Pis' content (PiMenuContent.swift), drawn by AppKit from SwiftUI as the Dock's is (`NSHostingMenu`): a
// section per source in the directory's order, its header the source's title, then a line while it has no answer yet
// or its last refresh failed and its Pis by name, a separator only between sources; in the switcher the window's Pi
// checked, in File's and the Dock's menus none. A pick with ⌥ held, by its own event, opens a new window, without it
// where the menu opens Pis.

import AppKit
import SwiftUI
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1)), .app) @MainActor struct PiMenuContentTests {
	/// A source titled `title` listing `listing`.
	private static func source(_ title: String, _ listing: PiListing) -> StandInSource {
		let source = StandInSource(listing)
		source.title = title
		return source
	}

	/// The directory of three sources: one loaded, one loading, one failed with the Pis it had.
	private static func directory() -> PiDirectory {
		PiDirectory(sources: [
			source("This Mac", .loaded([.standIn("default"), .standIn("dev", .stopped)])),
			source("Loading", .loading),
			source("Failed", .failed(why: "gone", [.standIn("old")])),
		])
	}

	/// The items of the menu AppKit draws of `content`, once SwiftUI filled it: each a title, and whether it is a
	/// section's header or checked.
	private static func items(of content: PiMenuContent) async throws -> [String] {
		let menu = NSHostingMenu(rootView: content)
		menu.update()
		try await until("the menu filled") { menu.items.contains { $0.title == "dev" } }
		return menu.items.flatMap { item in
			let own = item.isSeparatorItem ? [] : [item.title + (item.state == .on ? " ✓" : "")]
			return own + (item.submenu?.items.map(\.title) ?? [])
		}
	}

	@Test func aSectionPerSourceInOrderWithALineWhileItHasNoAnswerOrFailedItsPisByName() async throws {
		let items = try await Self.items(of: PiMenuContent(directory: Self.directory(), pick: .open(nil, .newWindow)))
		#expect(
			items.filter { !$0.isEmpty } == [
				"This Mac", "default", "dev", "Loading", "Looking for Pis…", "Failed", "Couldn't list the Pis.", "old",
			])
	}

	@Test func theSwitchersPickerChecksTheWindowsPiFilesAndTheDocksButtonsNone() async throws {
		let picker = try await Self.items(
			of: PiMenuContent(directory: Self.directory(), pick: .window(.constant(.local(name: "dev")))))
		#expect(picker.filter { $0.hasSuffix(" ✓") } == ["dev ✓"])
		let buttons = try await Self.items(of: PiMenuContent(directory: Self.directory(), pick: .open(nil, .newWindow)))
		#expect(buttons.allSatisfy { !$0.hasSuffix(" ✓") })
	}

	@Test func eachSourceIsItsHeaderThenItsPisALineOnlyBetweenSourcesInEveryMenu() async throws {
		let expected = [
			"This Mac", "default", "dev", "—", "Loading", "Looking for Pis…", "—", "Failed", "Couldn't list the Pis.",
			"old",
		]
		for pick in [PiMenuContent.Pick.window(.constant(.local(name: "none"))), .open(nil, .newWindow)] {
			let menu = NSHostingMenu(rootView: PiMenuContent(directory: Self.directory(), pick: pick))
			menu.update()
			try await until("the menu filled") { menu.items.contains { $0.title == "old" } }
			#expect(Self.drawn(menu.items) == expected, "\(pick)")
			let headers = menu.items.filter(\.isSectionHeader).map(\.title)
			#expect(headers == ["This Mac", "Loading", "Failed"], "\(pick)")
		}
	}

	/// The titles of `items` as AppKit draws the menu, a separator as a dash: none first, last or doubled.
	private static func drawn(_ items: [NSMenuItem]) -> [String] {
		var drawn: [String] = []
		for item in items {
			if !item.isSeparatorItem {
				drawn.append(item.title)
			} else if drawn.last.map({ $0 != "—" }) == true {
				drawn.append("—")
			}
		}
		return drawn.last == "—" ? drawn.dropLast() : drawn
	}

	@Test func aStartingPiIsToldFromARunningOneByItsDotsWords() async throws {
		// Green both: the words tell them apart.
		let directory = PiDirectory(sources: [
			Self.source("This Mac", .loaded([.standIn("default"), .standIn("dev", .starting)]))
		])
		let menu = NSHostingMenu(rootView: PiMenuContent(directory: directory, pick: .open(nil, .newWindow)))
		menu.update()
		try await until("the menu filled") { menu.items.contains { $0.title == "dev" } }
		/// What accessibility says of the dot of the item `title`.
		func words(_ title: String) -> String? {
			let item = menu.items.first { $0.title == title }
			return item?.image?.accessibilityDescription
		}
		#expect(words("default") == "Running")
		#expect(words("dev") == "Starting")
	}

	/// A click's event, with `flags` held.
	private static func click(_ flags: NSEvent.ModifierFlags) -> NSEvent? {
		NSEvent.mouseEvent(
			with: .leftMouseUp, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: 0, context: nil,
			eventNumber: 0, clickCount: 1, pressure: 0)
	}

	@Test func aPickWithOptionOpensANewWindowWithoutItWhereTheMenuOpensPis() {
		#expect(PiMenuContent.placement(.existingOrNew, for: Self.click(.option)) == .newWindow)
		#expect(PiMenuContent.placement(.existingOrNew, for: Self.click([.option, .shift])) == .newWindow)
		#expect(PiMenuContent.placement(.existingOrNew, for: Self.click([])) == .existingOrNew)
		#expect(PiMenuContent.placement(.existingOrNew, for: Self.click(.command)) == .existingOrNew)
		#expect(PiMenuContent.placement(.existingOrNew, for: nil) == .existingOrNew)
		#expect(PiMenuContent.placement(.newWindow, for: Self.click([])) == .newWindow)
	}
}
