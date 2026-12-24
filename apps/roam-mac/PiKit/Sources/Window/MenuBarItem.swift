// The menu bar item (ERNDL-1220): AppKit's status item and its menu, the app's one place that knows them. SwiftUI's
// `MenuBarExtra` cannot draw the menu's switches (PiMenuRow.swift, measured), so the item is AppKit's, kept to this
// file: it holds no state of its own, reads the app's models (the directory of Pis, the starts of this Mac's Pis, the
// Radius account, the updater, the background) and passes the person's picks on to them. Its menu, laid out as the
// Wi-Fi menu (owner, 2026-12-18):
//
//   This Mac                                    (each source of Pis a section, its title the header)
//   default                          [switch]   (each Pi a SwiftUI row, PiMenuRow.swift)
//   dev                              [switch]
//   ─────
//   Radius                                      (the default Pi's Radius account)
//   Signed in to Radius · <organization>        (signed out: Sign In to Radius… alone, in the browser)
//   <the account's Pis>                         (other machines': This Mac's are under This Mac)
//   Shared with you                             (while others share Pis with the account)
//   <the Pis shared with the account>           (each "<name> · <its organization>")
//   Sign Out of Radius
//   ─────
//   Check for Updates…, Restart to Update (while an update waits), Restart Pi to Update (while a Pi runs an older build
//     than the app's), Allow Pi Roam to Open at Login… (while macOS waits for the person's approval)
//   ─────
//   Quit Pi Roam ⌘Q
//
// The Pis are rows: SwiftUI views hosted as items' views (`NSMenuItem.view`), which AppKit highlights by the pointer
// and the arrow keys as it does any item and tells the menu's delegate (`menu(_:willHighlight:)`), here passed on to
// the row to draw (`MenuRowHighlight`). A click on a row opens its Pi (the row's own), and so does Return on a
// highlighted row: AppKit sends no action for it (measured), but makes the row's view the first responder of the menu's
// window and passes it the keys (`RowView`); the item's action is VoiceOver's press. ⌥ opens a new window. The other
// items are plain AppKit items: SwiftUI's menu (`NSHostingMenu`) rebuilds its items on every change of what it shows,
// dropping any item it did not make (measured), so its items and the rows cannot share one menu.
//
// The menu is built as it opens (`menuNeedsUpdate`), and again while it is open whenever what it read changes
// (Observation's tracking): the rows are kept by Pi, so a row stays the same view while the menu changes around it. Its
// opening refreshes the directory and reads the Radius account, as any menu's does (PiDirectory.swift: a status item's
// menu posts `NSMenu.didBeginTrackingNotification` as it begins tracking).
//
// The person decides whether the item is there: a ⌘-drag out of the menu bar removes it (`behavior = .removalAllowed`,
// AppKit then sets `isVisible` to false), Show in Menu Bar in the app menu brings it back (AppCommands.swift). Both go
// through the user default `showsMenuBarItem`, which the item follows; `autosaveName` keeps its place in the menu bar.
// Every item is also elsewhere (HIG: the system may hide the item, and people may remove it): the Pis in the switcher
// and the Dock's menu; the Radius sign-in in the default Pi's Settings → Radius; the updates and Quit in the app menu.
// A click in the menu bar does not activate the app: what opens a window brings it forward (and back into the Dock from
// the background, Background.swift).

import AppKit
import Observation
import SwiftUI

/// The menu bar item: AppKit's status item and its menu of the app's models.
@MainActor
final class MenuBarItem: NSObject, NSMenuDelegate {
	/// The models the menu shows and drives.
	struct Models {
		let directory: PiDirectory
		let localPis: LocalPis
		let background: Background
		/// The default Pi's Radius account.
		let radius: RadiusAccountSignIn
		/// The source of the default Pi's Radius account, whose section has the sign-in.
		let account: any PiSource
		/// The app's updater, if its build has one.
		let updater: Updater?
	}

	private let models: Models
	/// Opens a Pi in a window: the window showing it brought forward, else a new one (`existingOrNew`), or a new one.
	private let open: @MainActor (Pi.ID, OpenPiAction.Placement) -> Void
	/// Starts a Radius sign-in in the person's browser (BrowserSignIn.swift).
	private let signIn: @MainActor (RadiusSignIn) -> Void
	private let statusItem: NSStatusItem
	/// The item's menu.
	let menu = NSMenu()
	/// The row AppKit highlights, which it draws.
	let highlight = MenuRowHighlight()
	/// The rows made so far, by Pi: kept while the menu is built anew.
	private var rows: [Pi.ID: NSMenuItem] = [:]
	/// Whether the menu is open: what it read changing builds it again.
	private var isOpen = false
	/// The user default of the item's visibility and AppKit's, followed for the item's life.
	private var observations: [NSKeyValueObservation] = []

	/// The user default of whether the item is there.
	nonisolated static let showsKey = "showsMenuBarItem"

	/// The item in the menu bar, its menu of `models`, opening Pis with `open` and starting sign-ins with `signIn`.
	init(
		models: Models, open: @escaping @MainActor (Pi.ID, OpenPiAction.Placement) -> Void,
		signIn: @escaping @MainActor (RadiusSignIn) -> Void
	) {
		self.models = models
		self.open = open
		self.signIn = signIn
		statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
		super.init()
		statusItem.autosaveName = "Pi"
		statusItem.behavior = .removalAllowed
		let logo = NSImage(resource: .piLogo)
		logo.isTemplate = true
		statusItem.button?.image = logo
		statusItem.button?.setAccessibilityLabel(AppName.display)
		menu.delegate = self
		menu.autoenablesItems = false
		statusItem.menu = menu

		let defaults = UserDefaults.standard
		statusItem.isVisible = defaults.showsMenuBarItem
		observations = [
			defaults.observe(\.showsMenuBarItem) { [weak self] _, _ in
				Task { @MainActor in self?.statusItem.isVisible = UserDefaults.standard.showsMenuBarItem }
			},
			statusItem.observe(\.isVisible) { [weak self] _, _ in Task { @MainActor in self?.visibilityChanged() } },
		]
	}

	/// The item's visibility changed: the person's ⌘-drag out of the menu bar, which the user default keeps.
	private func visibilityChanged() {
		let defaults = UserDefaults.standard
		guard defaults.showsMenuBarItem != statusItem.isVisible else { return }
		defaults.set(statusItem.isVisible, forKey: Self.showsKey)
	}

	func menuNeedsUpdate(_ menu: NSMenu) {
		build()
	}

	func menuWillOpen(_ menu: NSMenu) {
		isOpen = true
	}

	func menuDidClose(_ menu: NSMenu) {
		isOpen = false
		highlight.pi = nil
	}

	func menu(_ menu: NSMenu, willHighlight item: NSMenuItem?) {
		// A disabled row is highlighted by no one, as a disabled item is not (AppKit's arrow keys skip it).
		highlight.pi = rows.first { $0.value === item && item?.isEnabled == true }?.key
	}

	/// Builds the menu anew from the models, and again once what it read changed while it is open.
	private func build() {
		let items = withObservationTracking(items) { [weak self] in
			Task { @MainActor in
				guard let self, self.isOpen else { return }
				self.build()
			}
		}
		// One by one: a row kept from before is in the menu still, and an item is in one menu at a time.
		menu.removeAllItems()
		for item in items { menu.addItem(item) }
	}

	/// The menu's items, as the models say now.
	private func items() -> [NSMenuItem] {
		let directory = models.directory
		var sections: [[NSMenuItem]] = []
		for source in directory.sources {
			if source === models.account {
				sections.append(accountSection(source))
				continue
			}
			switch source.listing {
			case .notEnabled, .unavailable, .signedOut: continue
			case .loading, .loaded, .failed: break
			}
			sections.append([.sectionHeader(title: source.title)] + listed(source))
		}
		var updates: [NSMenuItem] = []
		if let updater = models.updater {
			updates.append(
				ActionItem(
					String(localized: "Check for Updates…", bundle: .module), enabled: updater.canCheckForUpdates
				) {
					// A click in the menu bar does not activate the app: Sparkle's window would open behind the active
					// app's.
					NSApp.activate()
					updater.checkForUpdates()
				})
			if updater.state == .ready {
				updates.append(
					ActionItem(String(localized: "Restart to Update", bundle: .module)) { updater.restartToUpdate() })
			}
		}
		if !models.localPis.outdated.isEmpty {
			updates.append(
				ActionItem(String(localized: "Restart Pi to Update", bundle: .module)) { [models] in
					models.localPis.restartOutdated()
				})
		}
		if models.background.loginItemNeedsApproval {
			updates.append(
				ActionItem(String(localized: "Allow \(AppName.display) to Open at Login…", bundle: .module)) {
					[models] in
					models.background.openLoginItemsSettings()
				})
		}
		if !updates.isEmpty { sections.append(updates) }
		let quit = ActionItem(String(localized: "Quit \(AppName.display)", bundle: .module)) { [models] in
			models.background.quitChosen()
		}
		quit.keyEquivalent = "q"
		sections.append([quit])
		// A separator of its own between each two: an item is in a menu once.
		return sections.enumerated().flatMap { index, section in index == 0 ? section : [.separator()] + section }
	}

	/// The section of the default Pi's Radius account: who it is signed in as, its Pis and Sign Out, else Sign In.
	private func accountSection(_ source: any PiSource) -> [NSMenuItem] {
		let radius = models.radius
		let header = NSMenuItem.sectionHeader(title: source.title)
		guard case .signedIn(let organization) = radius.account else {
			let signIn = ActionItem(String(localized: "Sign In to Radius…", bundle: .module)) { [signIn] in
				signIn(radius.signIn)
			}
			signIn.isEnabled = radius.account == .signedOut
			return [header, signIn]
		}
		// The organization alone, not the person.
		let account = NSMenuItem(
			title: String(localized: "Signed in to Radius · \(organization)", bundle: .module), action: nil,
			keyEquivalent: "")
		account.isEnabled = false
		let signOut = ActionItem(String(localized: "Sign Out of Radius", bundle: .module)) { radius.signOut() }
		return [header, account] + listed(source) + [signOut]
	}

	/// The line of `source` while it has no answer yet or its last refresh failed, and its Pis as rows: its own, then
	/// those shared with its account under "Shared with you".
	private func listed(_ source: any PiSource) -> [NSMenuItem] {
		var items: [NSMenuItem] = []
		let line: String? =
			switch source.listing {
			case .loading: String(localized: "Looking for Pis…", bundle: .module)
			case .failed: String(localized: "Couldn't list the Pis.", bundle: .module)
			case .loaded, .signedOut, .notEnabled, .unavailable: nil
			}
		if let line {
			let item = NSMenuItem(title: line, action: nil, keyEquivalent: "")
			item.isEnabled = false
			items.append(item)
		}
		let pis = models.directory.pis(of: source)
		items += pis.filter { !$0.shared }.map(row)
		let shared = pis.filter(\.shared)
		if shared.isEmpty { return items }
		return items + [.sectionHeader(title: String(localized: "Shared with you", bundle: .module))] + shared.map(row)
	}

	/// The row of `pi`: the one made before, else a new one.
	private func row(_ pi: Pi) -> NSMenuItem {
		let item = rows[pi.id] ?? makeRow(pi.id)
		// Its title is no line drawn: VoiceOver's name of the item.
		item.title = pi.name
		item.isEnabled = PiMenuRow.opens(pi, switched: models.localPis.start(of: pi.id) != nil)
		return item
	}

	/// A new row of the Pi `id`.
	private func makeRow(_ id: Pi.ID) -> NSMenuItem {
		let item = NSMenuItem(title: id.name, action: #selector(rowChosen(_:)), keyEquivalent: "")
		item.target = self
		let open: @MainActor () -> Void = { [weak self] in self?.pick(id) }
		let view = RowView(
			rootView: PiMenuRow(
				id: id, directory: models.directory, localPis: models.localPis, highlight: highlight, open: open))
		view.returned = open
		view.setFrameSize(NSSize(width: Self.rowWidth, height: PiMenuRow.height))
		view.autoresizingMask = [.width]
		item.view = view
		rows[id] = item
		return item
	}

	/// The width of a row, at least: the menu is as wide as its widest item.
	private static let rowWidth: CGFloat = 280

	/// A row's action: its Pi opens (`performActionForItem`, VoiceOver's press).
	@objc private func rowChosen(_ item: NSMenuItem) {
		guard let id = rows.first(where: { $0.value === item })?.key else { return }
		pick(id)
	}

	/// The person picked the Pi `id`: the menu closes, the Pi opens, and a Pi of this Mac that does not run starts.
	///
	/// ⌥ from the pick's event, else from the keys held now: a row's tap is no menu item's action, and its event may be
	/// another (measured: ⌥-click opened no new window by the event alone).
	private func pick(_ id: Pi.ID) {
		guard let pi = models.directory.pi(id), PiMenuRow.opens(pi, switched: models.localPis.start(of: id) != nil)
		else { return }
		let option = PiMenuContent.asksForNewWindow(NSApp.currentEvent) || NSEvent.modifierFlags.contains(.option)
		let placement: OpenPiAction.Placement = option ? .newWindow : .existingOrNew
		menu.cancelTracking()
		open(id, placement)
		models.localPis.picked(pi)
	}
}

/// A row's view: Return pressed on it opens its Pi.
///
/// AppKit sends no action for Return on a highlighted view item (measured: the menu stays open), but makes the item's
/// view the first responder of the menu's window when the view accepts it, and passes it the keys (measured).
private final class RowView: NSHostingView<PiMenuRow> {
	/// Opens the row's Pi.
	var returned: @MainActor () -> Void = {}

	override var acceptsFirstResponder: Bool { true }

	override func keyDown(with event: NSEvent) {
		switch event.specialKey {
		case .carriageReturn, .enter, .newline: returned()
		default: super.keyDown(with: event)
		}
	}
}

/// A menu item that runs a closure.
@MainActor
private final class ActionItem: NSMenuItem {
	private let handler: @MainActor () -> Void

	init(_ title: String, enabled: Bool = true, action handler: @escaping @MainActor () -> Void) {
		self.handler = handler
		super.init(title: title, action: #selector(run), keyEquivalent: "")
		target = self
		isEnabled = enabled
	}

	required init(coder: NSCoder) {
		fatalError("not decoded")
	}

	@objc private func run() {
		handler()
	}
}

extension UserDefaults {
	/// Whether the menu bar item is there: on unless the person removed it.
	///
	/// Named as its key, for key-value observing.
	@objc dynamic var showsMenuBarItem: Bool {
		object(forKey: MenuBarItem.showsKey) == nil || bool(forKey: MenuBarItem.showsKey)
	}
}
