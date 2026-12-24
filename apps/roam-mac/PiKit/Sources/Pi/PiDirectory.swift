// The app's one directory of Pis: its sources in order, their Pis merged by identity (one Pi, its routes best first,
// whatever lists it, shown in the section of the source that lists it first), an own Pi of the Radius account merged
// into the Pi of an earlier source that registered as it (This Mac's, by its Radius server id, among the account's
// own Pis: the same Pi, reached on this Mac first), and when each source refreshes. The delegate owns it for the
// app's life; the windows and menus read it from the environment and update by themselves as it changes
// (`@Observable`): no view runs a refresh. Anything that knows the Pis may have changed asks through the environment's
// `refreshPis` (RefreshPisAction.swift).
//
// It runs its table (PiDirectoryState.swift): the launch's end (`launched`, once the app runs where it stays), then the
// triggers it follows itself: the app becoming active, any menu beginning to track (one app-wide observer: AppKit tells
// no more; the Dock's menu as it opens, `dockMenuOpened`), and the end of any of its own starts or stops of this Mac's
// Pis (LocalPis.swift). The menu bar item's menu is a menu like any other: it posts the same notification as it begins
// tracking (measured, 2026-12-17: `NSMenu.didBeginTrackingNotification` with the status item's own menu as its
// object). Each effect is a source's refresh, run in a task whose end tells the table, and this Mac's starts what it
// listed (LocalPis.swift's `seen`): so an update of the app finds every Pi it left on an older build.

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
			case .idle, .checking, .attached, .outdated, .copying, .warming, .starting, .failed, .unavailable,
				.stopping:
				break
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

	/// Every source's Pis, merged by identity, in the sources' order (`merged`).
	var pis: [Pi] {
		merged.map(\.pi)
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

	/// The Pis the menus show of `source`: the merged Pis it lists first, so a Pi listed by several sources shows once,
	/// in the section of its first.
	func pis(of source: any PiSource) -> [Pi] {
		merged.filter { $0.source == source.identity }.map(\.pi)
	}

	/// The Pi `id` names, if a source lists it; for an own Pi of the Radius account a Pi of another source registered
	/// as, that Pi (`merged`), so a window restored on its Radius identity finds it.
	func pi(_ id: Pi.ID) -> Pi? {
		let found = links[id] ?? id
		return merged.first { $0.pi.id == found }?.pi
	}

	/// Every source's Pis, merged by identity, in the sources' order, each with the source that lists it first.
	///
	/// A Pi listed by several sources is one, named as its first source says, in the state the sources know best
	/// (`state(_:_:)`), its routes those of each source in turn. An own Pi of the Radius account a Pi of an earlier
	/// source registered as (`links`: This Mac's, the same Pi reached on this Mac) is that Pi, its Radius route after
	/// that Pi's own; the app's sources list This Mac first.
	private var merged: [(pi: Pi, source: ObjectIdentifier)] {
		let links = self.links
		var merged: [(pi: Pi, source: ObjectIdentifier)] = []
		var index: [Pi.ID: Int] = [:]
		for source in sources {
			for pi in source.listing.pis {
				let id = links[pi.id] ?? pi.id
				guard let at = index[id] else {
					index[id] = merged.count
					merged.append((pi, source.identity))
					continue
				}
				let first = merged[at].pi
				merged[at].pi = Pi(
					id: first.id, name: first.name, state: Self.state(first.state, pi.state),
					routes: first.routes + pi.routes.filter { !first.routes.contains($0) },
					radiusServer: first.radiusServer ?? pi.radiusServer, showable: first.showable)
			}
		}
		return merged
	}

	/// The state of a Pi as the sources know it best, from `first`, its first source's, and `later`, another's: the
	/// first's, unless it could not tell (unknown, not answering) and the other saw it run.
	///
	/// A Pi this Mac lists stopped and Radius online stays stopped: one Pi can't be both, so the link is stale (Radius
	/// still names a server id this Pi no longer connects as), and this Mac's word, read here, holds. Radius offline
	/// tells no state: a Pi runs offline while its remote access is off.
	private static func state(_ first: Pi.State, _ later: Pi.State) -> Pi.State {
		switch (first, later) {
		case (.unknown, .running), (.notAnswering, .running): .running
		default: first
		}
	}

	/// The Radius identities of the sources' Pis linked to another of their Pis, each with that Pi's identity: an own
	/// Pi of the Radius account (in its organization, not shared with it) to the first Pi that registered as its
	/// server id.
	///
	/// The same server id is not enough: Radius keeps a server id unique only within an organization, so a Pi shared
	/// with the account from another organization may have the id This Mac's Pi registered as. A Pi makes a new server
	/// id for any other gateway, organization or account (the Radius plugin's `remote.ts`, `serverOf`), so the
	/// account's own Pi with that id is This Mac's registration; a Pi shared with the account is never This Mac's own.
	private var links: [Pi.ID: Pi.ID] {
		let pis = sources.flatMap(\.listing.pis)
		var registered: [String: Pi.ID] = [:]
		for pi in pis {
			if let server = pi.radiusServer, registered[server] == nil { registered[server] = pi.id }
		}
		var links: [Pi.ID: Pi.ID] = [:]
		for pi in pis where !pi.shared {
			if case .radius(_, _, let server) = pi.id, let local = registered[server] { links[pi.id] = local }
		}
		return links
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
					if case .loaded(let pis) = source.listing { localPis?.seen(pis) }
					apply(.refreshed(source: index))
				}
			}
		}
	}
}
