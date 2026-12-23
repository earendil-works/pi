import Foundation
import OSLog
import Observation
import RemotePis
import RoamShell
import Sharing

@MainActor
@Observable
final class WindowModel {
	enum Sheet: String, Identifiable {
		case pis, add, account, downloads, share

		var id: String { rawValue }
	}

	private(set) var pi: RemotePiID?
	private(set) var page: RoamPage?
	@ObservationIgnored private(set) var address: ShareAddress?
	var sheet: Sheet? {
		didSet { if let sheet { openSheet = sheet } }
	}
	private(set) var offered: ShareOffer?
	var notice: Notice?

	@ObservationIgnored private let app: AppModel
	@ObservationIgnored private let window: UUID
	@ObservationIgnored private var routes: [RemotePiID: String] = [:]
	@ObservationIgnored private(set) var isActive = false
	/// The sheet over the window, also while it closes.
	///
	/// SwiftUI cannot present the next one before that.
	@ObservationIgnored private var openSheet: Sheet?
	@ObservationIgnored private var nextOffer: ShareOffer?
	@ObservationIgnored private var answer = Answer.later

	private enum Answer {
		case later
		case discard
		case taken
	}

	init(app: AppModel, window: UUID) {
		self.app = app
		self.window = window
	}

	func show(_ id: RemotePiID?, route: String? = nil) {
		sheet = nil
		let address = id.flatMap(app.pis.pi).flatMap(app.destination)?.address
		if id == pi, address == self.address, let page {
			if let route { page.show(route: route) }
			return
		}
		if let pi { routes[pi] = page?.route }
		pi = id
		openPage(route: route)
	}

	/// The remembered route may name a session of another person, so it goes even when the window shows another Pi.
	func signInReplaced(at id: RemotePiID) {
		routes[id] = nil
		if pi == id {
			if sheet == .downloads { sheet = nil }
			openPage(route: nil)
		}
	}

	private func openPage(route: String?) {
		let id = pi
		address = id.flatMap(app.pis.pi).flatMap(app.destination)?.address
		page = nil
		app.sharePis(selected: id)
		guard let id else { return }
		app.shows(id, at: route ?? routes[id], in: window)
		let access = RemoteAccess(id: id, pis: app.pis)
		let page = RoamPage(access, route: route ?? routes[id], downloads: app.downloads(for: access.dataStoreID))
		wire(page, of: id)
		self.page = page
	}

	func follow(isActive: Bool) {
		self.isActive = isActive
		guard isActive else { return }
		// SwiftUI reports no end of a sheet that it never presented.
		if sheet == nil {
			openSheet = nil
			if nextOffer != nil { present() }
		}
		app.front(self)
		app.shares.cameToFront(in: self)
	}

	func retry() { page?.retry() }

	private func wire(_ page: RoamPage, of id: RemotePiID) {
		page.actions.composed = { [weak self, address] id in
			if let address { self?.app.shares.composed(id, by: address) }
		}
		page.actions.shared = { [weak self] isDone in
			guard let self else { return }
			if isDone { app.shares.cameToFront(in: self) } else { app.shares.sheetClosed(in: self) }
		}
		page.actions.moved = { [weak self, weak page] route in
			guard let self, let page, self.page === page else { return }
			app.shows(id, at: route, in: window)
		}
		page.actions.ready = { [weak self] in self.map { $0.app.shares.ready(in: $0) } }
		page.actions.stuck = { [weak self] in self?.app.shares.goOn() }
	}

	// MARK: - The sheets

	var isSigningIn: Bool { app.pis.incoming != nil || app.pis.signInStep.isRunning }

	var isBusy: Bool {
		sheet == .pis || sheet == .add || sheet == .account || isSigningIn || page?.isSharing == true
	}

	func signInEnded() {
		app.shares.signInEnded()
		if openSheet == nil { app.shares.sheetClosed(in: self) }
	}

	func sheetClosed() {
		retry()
		let closed = openSheet
		openSheet = nil
		if closed == .share, let offered {
			self.offered = nil
			offered.share.removeCopies()
			if answer != .taken { app.shares.answered(offered.share, discard: answer == .discard, in: self) }
		}
		if nextOffer != nil {
			if openSheet == nil { present() }
		} else if closed != .share {
			app.shares.sheetClosed(in: self)
		}
	}

	func ask(about offer: ShareOffer) {
		nextOffer = offer
		if openSheet == nil { present() }
	}

	func withdrawOffer() {
		nextOffer = nil
		guard sheet == .share else { return }
		answer = .taken
		sheet = nil
	}

	func discardOffer() {
		answer = .discard
		sheet = nil
	}

	private func present() {
		offered = nextOffer
		nextOffer = nil
		answer = .later
		sheet = .share
	}
}
