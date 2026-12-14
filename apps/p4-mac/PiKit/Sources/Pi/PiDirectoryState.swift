// When the app's directory of Pis (PiDirectory.swift) refreshes its sources (ERNDL-1693, decisions D2 and D2b), as one
// explicit state machine: a pure function from a state and an event to the next state and its effects, as the start's
// (LocalPiState.swift). The directory runs the effects and tells their results as events.
//
// The directory's phase:
// - `waiting`: the app has not decided where it runs yet (the move to Applications, AppMove.swift): nothing refreshes.
//   The launch's end (`launched`) refreshes every source and leads to `loading`.
// - `loading`: every source's first refresh runs. The app becoming active and a menu opening are covered by it; an ask
//   (`RefreshPisAction`) and the end of the app's own start of the default Pi may know of a change it began too early
//   for, and ask each source once more. Once each source's first refresh ended: `ready`.
// - `ready`: the app becoming active, any menu opening (decision B1-b: AppKit tells only that a menu began tracking,
//   not which), an ask and the end of the app's own start refresh every source. Nothing refreshes by a timer.
//
// Each source refreshes one run at a time: `idle`, or `refreshing`, `stale` once a request came during the run, which
// then runs once more as it ends (the request may know of a change the run began too early to see). A burst of
// requests during a run is one more run.

/// The directory's refreshes: its phase and each source's.
struct PiDirectoryMachine: Equatable {
	/// Where the directory is.
	enum Phase: Equatable {
		/// The launch has not ended: nothing refreshes.
		case waiting
		/// The first refreshes run; `pending`, the sources whose first refresh has not ended.
		case loading(pending: Set<Int>)
		/// Every source's first refresh ended.
		case ready
	}

	/// Where a source's refresh is.
	enum Refresh: Equatable {
		/// None runs.
		case idle
		/// One runs; `stale`, a request came meanwhile: one more runs as it ends.
		case refreshing(stale: Bool)
	}

	/// What happened, as the directory tells it.
	enum Event: Equatable {
		/// The launch's steps ended: the app runs where it stays.
		case launched
		/// The app became the active app.
		case activated
		/// A menu began tracking: the menu bar's, a toolbar menu, the Dock's.
		case menuOpened
		/// A refresh was asked for (`RefreshPisAction`).
		case asked
		/// The app's own start of the default Pi ended: the Pi runs.
		case started
		/// The source `source`'s refresh ended.
		case refreshed(source: Int)
	}

	/// What the directory does for a transition; each brings its result back as an event.
	enum Effect: Equatable {
		/// Refresh the source `source`: `refreshed`.
		case refresh(source: Int)
	}

	/// Where the directory is.
	private(set) var phase = Phase.waiting
	/// Where each source's refresh is, in the sources' order.
	private(set) var sources: [Refresh]

	/// The table of a directory of `count` sources.
	init(sources count: Int) {
		sources = Array(repeating: .idle, count: count)
	}

	/// Takes `event`: the state it leads to, and what the directory does for it.
	///
	/// An event the phase does not wait for changes nothing.
	mutating func take(_ event: Event) -> [Effect] {
		switch (phase, event) {
		case (.waiting, .launched):
			phase = sources.isEmpty ? .ready : .loading(pending: Set(sources.indices))
			return sources.indices.flatMap { request($0) }
		case (.loading, .asked), (.loading, .started), (.ready, .activated), (.ready, .menuOpened), (.ready, .asked),
			(.ready, .started):
			return sources.indices.flatMap { request($0) }
		case (.loading(var pending), .refreshed(let source)) where sources.indices.contains(source):
			let effects = ended(source)
			pending.remove(source)
			phase = pending.isEmpty ? .ready : .loading(pending: pending)
			return effects
		case (.ready, .refreshed(let source)) where sources.indices.contains(source):
			return ended(source)
		default:
			return []
		}
	}

	/// A refresh of the source `source` is wanted: one runs now, or one more after the one running.
	private mutating func request(_ source: Int) -> [Effect] {
		switch sources[source] {
		case .idle:
			sources[source] = .refreshing(stale: false)
			return [.refresh(source: source)]
		case .refreshing:
			sources[source] = .refreshing(stale: true)
			return []
		}
	}

	/// A refresh of the source `source` ended: a stale one runs once more.
	private mutating func ended(_ source: Int) -> [Effect] {
		switch sources[source] {
		case .refreshing(stale: true):
			sources[source] = .refreshing(stale: false)
			return [.refresh(source: source)]
		case .refreshing(stale: false), .idle:
			sources[source] = .idle
			return []
		}
	}
}
