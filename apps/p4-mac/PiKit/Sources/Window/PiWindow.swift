// A window of the app: its value, the window and its Pi, which SwiftUI keeps for state restoration and gives back at
// relaunch ("SwiftUI persists the value of the binding for the purposes of state restoration, and reapplies the same
// value when restoring the window", WindowGroup's documentation), so each window comes back on its Pi; the page of that
// Pi (PiPage.swift), made anew for each Pi the window switches to and each link to it (`.id`), the page before dropped;
// the transparent bar with Back and Forward at its leading edge, after the window buttons (PageHistory.swift), then
// Home (PageHistory.swift) and the Pi switcher (PiSwitcher.swift), and at its trailing edge the Downloads button once
// the app has a download (DownloadsList.swift); its title, the Pi's name (the Window menu, Mission Control, the Dock's
// window list), hidden in the bar. The bar holds a flexible space after the switcher, which makes it 52 points tall, as
// it will be with the native controls to come (Share), so the page's top bar fits in it; the space lets left clicks
// through to the page but takes right-clicks across the middle of the bar (measured in the spike).
//
// The window's own UUID is in its value because SwiftUI brings forward a window that already has the value `openWindow`
// is given (same page: "If a window with a binding to the same value … already appears … the system brings the existing
// window to the front"), and a Pi may have several windows. Switching the window's Pi changes `pi` only. The window
// remembers, in memory, the last route it showed of each Pi: switching back loads it. A window whose Pi the directory
// finds under another identity takes that one: an own Pi of the account that This Mac's Pi registered as
// (PiDirectory.swift) is the local Pi, its value rewritten to the local identity, which restoration then stores, its
// page made anew at the route the one before showed. It tells the app's open windows (OpenWindows.swift) its value
// while it is open, and its Pi, its page and how the app's downloads stand for it to the menu bar's commands while it
// is in front (`windowPi`, `windowPage`, `windowDownloads`).
//
// A link's page (LinkOpener.swift) reaches it through the app's open windows, never its value: the Pi it is for and its
// route, which the window takes only while it shows that Pi (or the local identity it resolves to), dropping one for
// another Pi (the window switched before taking it). A page not made yet loads the route first; a page there is made
// anew at it (`linked`, part of the page's identity), as for a switch to another Pi, the route handed to the new page
// as it is made (owner: the page reloads, its unsaved state lost, rather than a page moved in place). The page before
// tells its route as it goes (PiPage.swift), which the new page never reads.

import SwiftUI

/// A window of the app: the page of its Pi under the bar.
public struct PiWindow: View {
	/// A window and the Pi it shows.
	///
	/// A stored format (SwiftUI's state restoration keeps it): a field renamed is a window restored on the default Pi.
	public struct Value: Codable, Hashable, Sendable {
		/// The window, apart from every other window, also of the same Pi.
		public let window: UUID
		/// The Pi it shows.
		public var pi: Pi.ID

		/// A new window on the Pi `pi` names.
		public init(pi: Pi.ID) {
			window = UUID()
			self.pi = pi
		}
	}

	@Binding private var value: Value
	/// The route the window last showed of each Pi.
	@State private var routes: [Pi.ID: String] = [:]
	/// The link's page the window's page was made anew for, if any: part of the page's identity, its route handed to
	/// the page as it is made.
	@State private var linked: Linked?
	/// The page the window shows, for Back and Forward.
	@State private var windowPage = WindowPage()
	/// The app's open windows (the app gives them), if any.
	@Environment(OpenWindows.self) private var windows: OpenWindows?
	/// The app's directory of Pis (the app gives it), if any.
	@Environment(PiDirectory.self) private var directory: PiDirectory?
	/// The app's downloads (the app gives them), if any.
	@Environment(Downloads.self) private var downloads: Downloads?
	@Environment(\.openWindow) private var openWindow

	/// The window whose value is `value`.
	public init(value: Binding<Value>) {
		_value = value
	}

	/// The page of the window's Pi under the bar.
	public var body: some View {
		// A page of the window's Pi, made anew for each Pi it switches to and each link's page of that Pi. The link's
		// page only for the Pi it was taken on: else a switch to another Pi would first build that Pi's page at the
		// link's route, then the `onChange` clearing `linked` a second page.
		let link = linked?.pi == value.pi ? linked : nil
		PiPage(pi: value.pi, route: $routes[value.pi], linkedRoute: link?.route, windowPage: windowPage)
			.id(PageIdentity(pi: value.pi, link: link?.id))
			.toolbar { WindowToolbar(windowPage: windowPage, value: $value, downloads: downloads) }
			.toolbar(removing: .title)
			.toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
			// A Pi of this Mac is named by its identity, a Radius Pi by its listing while the directory has it.
			.navigationTitle(Text(verbatim: directory?.pi(value.pi)?.name ?? value.pi.name))
			.focusedSceneValue(\.windowPi, value.pi)
			.focusedSceneValue(\.windowPage, windowPage)
			.historyMoves(of: windowPage)
			.pageReload(of: windowPage)
			.windowDownloads(downloads, window: value.window)
			.environment(\.openPi, windows.map { OpenPiAction(openWindow: openWindow, windows: $0) })
			// An own Pi of the account that This Mac's Pi registered as is This Mac's: a window on its Radius identity
			// (restored, say) takes the local one, so its switcher, its start, its cover and its routes are those of a
			// window opened on it.
			.onChange(of: directory?.pi(value.pi)?.id, initial: true) { _, found in
				guard let found, found != value.pi else { return }
				// The same Pi: its page made anew at the route this one shows (a link's until it shows another). Only a
				// page of this Pi tells it: after a switch the model may still be the Pi before's (SwiftUI has not
				// made the new page yet). Else the route remembered for this identity, else for the local one.
				routes[found] = windowPage.shownRoute(of: value.pi) ?? routes[value.pi] ?? routes[found]
				value.pi = found
			}
			// A link's page (LinkOpener.swift) for the Pi the window shows: a page not made yet loads its route first,
			// one there is made anew at it. One for another Pi (the window switched before taking it) is dropped.
			.onChange(of: windows?.link(of: value.window).waiting, initial: true) {
				guard let page = windows?.link(of: value.window).take(showing: value.pi, in: directory) else { return }
				if windowPage.model == nil {
					routes[value.pi] = page.route
				} else {
					linked = Linked(pi: value.pi, route: page.route)
				}
			}
			.onAppear { windows?.show(value) }
			.onChange(of: value) {
				windows?.show(value)
				// Another Pi: the link's page is no more the one to make again on coming back.
				if let link = linked, link.pi != value.pi { linked = nil }
			}
			.onDisappear { windows?.close(value) }
	}
}

/// A link's page a window made its page anew for: the window's Pi and the link's route, a page of its own each time.
private struct Linked {
	/// This link's page, apart from an earlier one at the same route.
	let id = UUID()
	/// The window's Pi as the window took the link.
	let pi: Pi.ID
	/// The link's route.
	let route: String
}

/// The identity of a window's page: its Pi, and the link's page it was made for, if any.
private struct PageIdentity: Hashable {
	/// The window's Pi.
	let pi: Pi.ID
	/// The link's page it was made for (`Linked.id`), if any.
	let link: UUID?
}

/// The page a window shows, for its bar and the History menu.
///
/// It holds the page's model weakly: a page switched away from goes with its own view, once its requests end, as one
/// in a closed window does; the view graph keeps a strong one past both (measured).
@MainActor
@Observable
final class WindowPage {
	/// The model of the page, while it is the window's.
	private(set) weak var model: PiWindowModel?
	/// The Pi the page shows, as its window named it when the page was made.
	@ObservationIgnored private var pi: Pi.ID?

	/// The page of `model`, showing the Pi `pi`, is the window's.
	func show(_ model: PiWindowModel, of pi: Pi.ID) {
		self.model = model
		self.pi = pi
	}

	/// The page of `model` went: the window has none, unless the page of the Pi switched to told its own already.
	func went(_ model: PiWindowModel?) {
		if self.model === model { self.model = nil }
	}

	/// The route the window's page shows if it is a page of the Pi `pi`; none for another Pi's (a switch under way).
	func shownRoute(of pi: Pi.ID) -> String? {
		self.pi == pi ? model?.pageModel.shownRoute : nil
	}
}

/// The window's bar, from its leading edge: Back and Forward, Home, the Pi switcher, then the flexible space; at its
/// trailing edge, Downloads once the app has a download.
struct WindowToolbar: ToolbarContent {
	/// The page the window shows.
	let windowPage: WindowPage
	/// The window and its Pi.
	@Binding var value: PiWindow.Value
	/// The app's downloads, if any.
	let downloads: Downloads?

	var body: some ToolbarContent {
		ToolbarItem(placement: .navigation) { BackForwardControl(windowPage: windowPage) }
		ToolbarItem(placement: .navigation) { HomeControl(windowPage: windowPage) }
		ToolbarItem(placement: .navigation) { PiSwitcher(value: $value) }
		ToolbarSpacer(.flexible)
		if let downloads, !downloads.items.isEmpty {
			ToolbarItem(placement: .primaryAction) { DownloadsControl(downloads: downloads, window: value.window) }
		}
	}
}

extension FocusedValues {
	/// The Pi of the window in front, for the menu bar's commands.
	@Entry public var windowPi: Pi.ID?
	/// The page of the window in front, for the History menu and View › Reload.
	@Entry var windowPage: WindowPage?
}
