// A source of Pis whose listing the test gives (PiSource.swift), counting its refreshes: the directory's tests and the
// window's, menus' and covers' read directories made of it.

import Foundation
import Observation

@testable import PiKit

/// A source whose listing the test gives, counting its refreshes, which wait while it is `holding`.
@MainActor
@Observable
final class StandInSource: PiSource {
	var title = "Stand-in"
	var listing: PiListing
	/// Which identities it lists: any by default.
	var listsIDs: @MainActor (Pi.ID) -> Bool = { _ in true }
	/// Whether a refresh waits until `release`.
	var holding = false
	/// How many refreshes started and ended, and the most under way at once.
	private(set) var started = 0
	private(set) var ended = 0
	private(set) var mostAtOnce = 0
	@ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []

	init(_ listing: PiListing = .loading) {
		self.listing = listing
	}

	func lists(_ id: Pi.ID) -> Bool {
		listsIDs(id)
	}

	func refresh() async {
		started += 1
		mostAtOnce = max(mostAtOnce, started - ended)
		if holding { await withCheckedContinuation { waiting.append($0) } }
		ended += 1
	}

	/// Lets the refreshes waiting end, and the next ones run through.
	func release() {
		holding = false
		releaseWaiting()
	}

	/// Lets the refreshes waiting end; the next ones wait while it is `holding`.
	func releaseWaiting() {
		for waiter in waiting { waiter.resume() }
		waiting = []
	}
}

extension Pi {
	/// This Mac's Pi `name` in `state`, its data directory under `/pis`.
	static func standIn(_ name: String, _ state: State = .running) -> Pi {
		Pi(
			id: .local(name: name), name: name, state: state,
			routes: [.socket(dataDirectory: URL(filePath: "/pis/\(name)", directoryHint: .isDirectory))])
	}
}
