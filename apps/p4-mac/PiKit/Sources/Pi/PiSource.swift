// A source of Pis (ERNDL-1693, "Sources"): one place the app learns of Pis from, with a title the menus show over its
// section, its listing and a refresh. This Mac's Pis are one (ThisMacSource.swift); Pis added by a link and a relay
// account's Pis come as others. The app's directory (PiDirectory.swift) holds the sources in order, merges their Pis
// and decides when each refreshes, one run at a time.
//
// A source's listing is one value (decision D2b): it is loading, loaded its Pis, or failed with the Pis it had before,
// so its state and its Pis never disagree.

import Observation

/// What a source lists.
enum PiListing: Hashable, Sendable {
	/// Its first refresh has not answered yet.
	case loading
	/// Its last refresh answered with these Pis, in the order it shows them.
	case loaded([Pi])
	/// Its last refresh failed, for the reason `why` (for the log, not the person); the Pis are the last it had.
	case failed(why: String, [Pi])

	/// Its Pis, as it last knew them: none while loading.
	var pis: [Pi] {
		switch self {
		case .loading: []
		case .loaded(let pis), .failed(_, let pis): pis
		}
	}
}

/// A source of Pis.
@MainActor
protocol PiSource: AnyObject, Observable {
	/// Its title, as the menus show it over its section.
	var title: String { get }
	/// What it lists.
	var listing: PiListing { get }
	/// Asks for its Pis anew; returns once its listing says the answer. The directory never runs two at once.
	func refresh() async
}

extension PiSource {
	/// The source as an object: which one it is, among the directory's.
	var identity: ObjectIdentifier { ObjectIdentifier(self) }
}
