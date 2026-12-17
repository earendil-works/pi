// The app's one directory of Pis: its sources in order, their Pis merged by identity (one Pi, its routes best first,
// whatever lists it), a Pi of the Radius account left out of the lists where a Pi of another source registered as it
// (This Mac's, by its Radius server id: the same Pi, reached on this Mac) and found as that Pi, and when each source
// refreshes. The delegate
// owns it for the app's life; the windows and menus read it from the environment and update by themselves as it changes
// (`@Observable`): no view runs a refresh. Anything that knows the Pis may have changed asks through the environment's
// `refreshPis` (RefreshPisAction.swift).
//
// It runs its table (PiDirectoryState.swift): the launch's end (`launched`, once the app runs where it stays), then the
// triggers it follows itself: the app becoming active, any menu beginning to track (one app-wide observer: AppKit tells
// no more; the Dock's menu as it opens, `dockMenuOpened`), and the end of any of its own starts or stops of this Mac's
// Pis (LocalPis.swift). The menu bar item's menu is a menu like any other: it posts the same notification as it begins
// tracking (measured, 2026-12-17: `NSMenu.didBeginTrackingNotification` with the status item's own menu as its
// object). Each effect is a source's refresh, run in a task whose end tells the table.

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

	/// The starts it follows, if any.
	@ObservationIgnored let localPis: LocalPis?
	@ObservationIgnored private var localFollower: UUID?
	/// The app's activation and the menus' tracking, followed for the directory's life.
	@ObservationIgnored private var observers: Observers<PiDirectory>?

	/// The directory of `sources`; every source refreshes once a start of `localPis` ended.
	init(sources: [any PiSource], localPis: LocalPis? = nil) {
		self.sources = sources
		self.localPis = localPis
		machine = PiDirectoryMachine(sources: sources.count)
		localFollower = localPis?.follow { [weak self] _, state in
			switch state {
			case .started, .stopped: self?.apply(.settled)
			case .idle, .checking, .attached, .copying, .warming, .starting, .failed, .unavailable, .stopping: break
			}
		}
		let observers = Observers(self)
		observers.observe(.didBecomeActive) { $0.apply(.activated) }
		observers.observe(.menuDidBeginTracking) { $0.apply(.menuOpened) }
		self.observers = observers
	}

	isolated deinit {
		if let localFollower { localPis?.unfollow(localFollower) }
	}

	/// Every source's Pis, merged by identity, in the sources' order, without the Radius Pis another source lists as its
	/// own (`isElsewhere`): a Pi listed by several sources is one, named and in the state its first source says, its
	/// routes those of each source in turn.
	var pis: [Pi] {
		let servers = radiusServers
		return merged.filter { !Self.isElsewhere($0, servers) }
	}

	/// The Pis of this Mac that something runs (`Pi.State.isOn`): the ones the question whether to keep the Pis running
	/// is about.
	var onHere: [Pi] {
		pis.filter { pi in
			switch pi.id {
			case .local: pi.state.isOn
			case .radius: false
			}
		}
	}

	/// The Pis the menus show of `source`: its own, without the Radius Pis another source lists as its own.
	func pis(of source: any PiSource) -> [Pi] {
		let servers = radiusServers
		return source.listing.pis.filter { !Self.isElsewhere($0, servers) }
	}

	/// The Radius server ids the sources' Pis registered as.
	private var radiusServers: Set<String> {
		Set(sources.flatMap { $0.listing.pis.compactMap(\.radiusServer) })
	}

	/// Whether `pi` is a Radius Pi that a Pi of `servers` registered as: listed there, not here.
	private static func isElsewhere(_ pi: Pi, _ servers: Set<String>) -> Bool {
		switch pi.id {
		case .radius(_, _, let server): servers.contains(server)
		case .local: false
		}
	}

	/// Every source's Pis, merged by identity, in the sources' order, none left out.
	private var merged: [Pi] {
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
					radiusServer: first.radiusServer ?? pi.radiusServer, showable: first.showable)
			}
		}
		return merged
	}

	/// The Pi `id` names, if a source lists it; for a Radius Pi another source's Pi registered as, that Pi (a Pi known on
	/// this Mac and to Radius is this Mac's, reached through its socket), so a window restored on its Radius identity
	/// finds it.
	func pi(_ id: Pi.ID) -> Pi? {
		let pis = merged
		if case .radius(_, _, let server) = id, let local = pis.first(where: { $0.radiusServer == server }) {
			return local
		}
		return pis.first { $0.id == id }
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
