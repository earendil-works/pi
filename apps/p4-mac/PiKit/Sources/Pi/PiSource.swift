// A source of Pis: one place the app learns of Pis from, with a title the menus show over its section, its listing,
// which Pis it lists (an answer without one says it is not there) and a refresh. This Mac's Pis are one
// (ThisMacSource.swift), the Radius account's another (RadiusSource.swift); Pis added by a link come as others. The
// app's directory (PiDirectory.swift) holds the sources in order, merges their Pis and decides when each refreshes, one
// run at a time.
//
// A source's listing is one value: it is loading, loaded its Pis, failed with the Pis it had before, or, for a source
// of an account, signed out (with where the person signs in), not offered to the account or unavailable where it asks,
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
	/// Its account is signed out: it lists nothing until the person signs in at `signIn`.
	case signedOut(signIn: PiLocation)
	/// Its account is not offered Pis: it lists nothing, and the menus leave it out.
	case notEnabled
	/// It cannot list here (the default Pi has no Radius commands: an older p4): it lists nothing, and the menus leave
	/// it out.
	case unavailable

	/// Its Pis, as it last knew them: none while loading, signed out, not enabled or unavailable.
	var pis: [Pi] {
		switch self {
		case .loading, .signedOut, .notEnabled, .unavailable: []
		case .loaded(let pis), .failed(_, let pis): pis
		}
	}
}

/// A place on a Pi's page: the Pi, and a route of its page (a path with its query and fragment).
struct PiLocation: Hashable, Sendable {
	let pi: Pi.ID
	let route: String
}

/// A source of Pis.
@MainActor
protocol PiSource: AnyObject, Observable {
	/// Its title, as the menus show it over its section.
	var title: String { get }
	/// What it lists.
	var listing: PiListing { get }
	/// Whether `id` is of the Pis it lists: an answer without it says the Pi is not there (WindowCover.swift).
	func lists(_ id: Pi.ID) -> Bool
	/// Asks for its Pis anew; returns once its listing says the answer. The directory never runs two at once.
	func refresh() async
}

extension PiSource {
	/// The source as an object: which one it is, among the directory's.
	var identity: ObjectIdentifier { ObjectIdentifier(self) }
}
