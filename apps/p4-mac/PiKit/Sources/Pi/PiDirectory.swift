// The app's one directory of Pis (ERNDL-1693, structure v2): its sources in order, their Pis merged by identity (one
// Pi, its routes best first, whatever lists it), and when each source refreshes (decision D2). The delegate owns it for
// the app's life; the windows and menus read it from the environment and update by themselves as it changes
// (`@Observable`): no view runs a refresh. Anything that knows the Pis may have changed asks through the environment's
// `refreshPis` (RefreshPisAction.swift).
//
// It runs its table (PiDirectoryState.swift): the launch's end (`launched`, once the app runs where it stays), then the
// triggers it follows itself: the app becoming active, any menu beginning to track (one app-wide observer: AppKit
// tells no more, the menu spike; the Dock's menu as it opens, `dockMenuOpened`), and the end of its own start of the
// default Pi (LocalPi.swift). Each effect is a source's refresh, run in a task whose end tells the table.

import Foundation
import Observation

/// The app's directory of Pis.
@MainActor
@Observable
public final class PiDirectory {
	/// Its sources, in the order the menus show them.
	let sources: [any PiSource]
	/// When the sources refresh.
	private(set) var machine: PiDirectoryMachine

	/// The start it follows, if any.
	@ObservationIgnored private let localPi: LocalPi?
	@ObservationIgnored private var localFollower: UUID?
	/// The app's activation and the menus' tracking, followed for the directory's life.
	@ObservationIgnored private var observers: Observers<PiDirectory>?

	/// The directory of `sources`; every source refreshes once the start of the default Pi by `localPi` ended.
	init(sources: [any PiSource], localPi: LocalPi? = nil) {
		self.sources = sources
		self.localPi = localPi
		machine = PiDirectoryMachine(sources: sources.count)
		localFollower = localPi?.follow { [weak self] state in
			if case .started = state { self?.apply(.started) }
		}
		let observers = Observers(self)
		observers.observe(.didBecomeActive) { $0.apply(.activated) }
		observers.observe(.menuDidBeginTracking) { $0.apply(.menuOpened) }
		self.observers = observers
	}

	isolated deinit {
		if let localFollower { localPi?.unfollow(localFollower) }
	}

	/// Every source's Pis, merged by identity, in the sources' order: a Pi listed by several sources is one, named and
	/// in the state its first source says, its routes those of each source in turn.
	var pis: [Pi] {
		var merged: [Pi] = []
		var index: [Pi.ID: Int] = [:]
		for source in sources {
			for pi in source.listing.pis {
				guard let at = index[pi.id] else {
					index[pi.id] = merged.count
					merged.append(pi)
					continue
				}
				let first = merged[at]
				merged[at] = Pi(
					id: first.id, name: first.name, state: first.state,
					routes: first.routes + pi.routes.filter { !first.routes.contains($0) },
					startable: first.startable || pi.startable)
			}
		}
		return merged
	}

	/// The Pi `id` names, if a source lists it.
	func pi(_ id: Pi.ID) -> Pi? {
		pis.first { $0.id == id }
	}

	/// The launch's steps ended (the app runs where it stays): every source refreshes.
	public func launched() {
		apply(.launched)
	}

	/// Asks every source anew (`RefreshPisAction`): now, or once more after a refresh under way.
	func refresh() {
		apply(.asked)
	}

	/// The Dock's menu is opening: AppKit may tell no menu's tracking for it.
	public func dockMenuOpened() {
		apply(.menuOpened)
	}

	/// Moves the table with `event` and runs what it asks for.
	private func apply(_ event: PiDirectoryMachine.Event) {
		var next = machine
		let effects = next.take(event)
		machine = next
		for effect in effects {
			switch effect {
			case .refresh(let index):
				let source = sources[index]
				Task {
					await source.refresh()
					apply(.refreshed(source: index))
				}
			}
		}
	}
}
