import Foundation
import PiCore
import RemotePis
import RoamShell
import Sharing

final class ShareDelivery {
	private struct Delivery {
		let share: PendingShare
		weak var window: WindowModel?
		var step: Step
	}

	private enum Step {
		/// The app asks the account for a Pi that is not in the list.
		///
		/// Ends when the look-up answers. The Pi is then shown, or the person is asked.
		case finding
		/// Waits until the Pi's page is on screen and the share's files are read.
		///
		/// Ends when the page gets the share, or when it cannot and the person is asked.
		case opening
		/// Waits for the page's `composed`.
		///
		/// Ends with it, or after `patience` seconds, when the person is asked. A new visit of the page gets the share again.
		case sent
		/// Waits for the person to discard the share or put it off.
		///
		/// Also ends when a composer has the share after all, or when a change of the sign-ins calls for a new try.
		case asked(ShareOffer.Trouble)
	}

	private struct Holder {
		weak var page: RoamPage?
		let visit: UUID
		var waited = 0
	}

	/// How many seconds in front a page may take to say `composed`.
	///
	/// An older Pi ignores `compose` without an answer, so the app asks the person after that.
	private static let patience = 8

	private unowned let app: AppModel
	private var delivery: Delivery?
	private var work: Task<Void, Never>?
	private var holders: [UUID: Holder] = [:]
	private var linked: UUID?
	private var isHeldUp = false
	private var putOff: Set<UUID> = []
	private var done: Set<UUID> = []

	init(app: AppModel) { self.app = app }

	// MARK: - What happens

	func open(_ id: UUID, in window: WindowModel) {
		guard waiting.contains(where: { $0.id == id }) else { return }
		linked = id
		if window.isActive { takeUp(in: window) }
	}

	func cameToFront(in window: WindowModel) {
		putOff = []
		takeUp(in: window)
	}

	func signInEnded() {
		if !putOff.isEmpty { isHeldUp = true }
		putOff = []
	}

	func sheetClosed(in window: WindowModel) {
		if isHeldUp { takeUp(in: window) }
	}

	func signInsChanged() {
		guard let delivery, case .asked(let trouble) = delivery.step, let window = delivery.window else { return }
		let isKnown = pi(of: delivery.share) != nil
		switch trouble {
		case .unanswered, .unreadable: if isKnown { return }
		case .gone: if !isKnown { return }
		case .signedOut, .failed: break
		}
		stop()
		begin(delivery.share, in: window)
	}

	func ready(in window: WindowModel) {
		if delivery?.window === window { send() }
		goOn()
	}

	func goOn() {
		guard delivery == nil || isBlocked else { return }
		for window in app.activeWindows where window.page?.isShown == true {
			if let address = window.address, let share = oldest(for: address) { return begin(share, in: window) }
		}
	}

	func composed(_ id: String, by address: ShareAddress) {
		guard let share = waiting.first(where: { $0.id.uuidString == id && $0.address == address }) else { return }
		finish(share)
		guard let delivery, delivery.share.id == share.id else { return }
		stop()
		goOn()
	}

	func answered(_ share: PendingShare, discard: Bool, in window: WindowModel) {
		if discard {
			// At the end of a visit the page itself drops what no composer took.
			if isHeld(share) { holders[share.id]?.page?.discard(share.id.uuidString) }
			finish(share)
		} else {
			putOff.insert(share.id)
		}
		if delivery?.share.id == share.id { stop() }
		goOn()
		if delivery == nil { takeUp(in: window) }
	}

	// MARK: - Which share

	private var waiting: [PendingShare] { ShareInbox.pending().filter { !done.contains($0.id) } }

	private func oldest(for address: ShareAddress) -> PendingShare? {
		waiting.first { $0.address == address && !putOff.contains($0.id) }
	}

	private func takeUp(in window: WindowModel) {
		let link = waiting.first { $0.id == linked }
		linked = nil
		if let link {
			link.take()
			putOff.remove(link.id)
		}
		guard let latest = link ?? waiting.last(where: { !putOff.contains($0.id) }),
			let share = oldest(for: latest.address)
		else { return }
		begin(share, in: window)
	}

	private var isBlocked: Bool {
		guard let delivery else { return false }
		switch delivery.step {
		case .finding, .asked: return false
		case .opening, .sent:
			guard !isHeld(delivery.share) else { return false }
			guard let window = delivery.window, window.address == delivery.share.address else { return true }
			return window.page?.isStuck != false
		}
	}

	private func isHeld(_ share: PendingShare) -> Bool {
		guard let holder = holders[share.id], let page = holder.page else { return false }
		return page.visit == holder.visit
	}

	// MARK: - One share

	private func begin(_ share: PendingShare, in window: WindowModel) {
		if let delivery, case .asked = delivery.step, delivery.window === window { return }
		guard !window.isBusy else {
			isHeldUp = true
			return
		}
		isHeldUp = false
		stop()
		delivery = Delivery(share: share, window: window, step: .opening)
		if isHeld(share) {
			awaitAnswer(share)
		} else if let pi = pi(of: share) {
			open(pi)
		} else {
			find(share)
		}
	}

	/// The Pi of `share`, only while the app still has the sign-in that the share was made with.
	///
	/// Another person may be signed in at the same Pi now.
	private func pi(of share: PendingShare) -> RemotePiID? {
		app.pis.sections.lazy.flatMap(\.pis).first { [app] in app.destination($0)?.address == share.address }?.id
	}

	private func find(_ share: PendingShare) {
		delivery?.step = .finding
		work = Task { [self] in
			let found = await app.pis.lookUp(share.address.pi)
			guard !Task.isCancelled else { return }
			if let pi = pi(of: share) { return open(pi) }
			switch found {
			// `.pi` is the same Pi with another sign-in, which must not get the share.
			case .pi, .unknown: ask(.gone)
			case .signedOut: ask(.signedOut)
			case .failed(let failure): ask(.failed(failure))
			}
		}
	}

	private func open(_ pi: RemotePiID) {
		guard let delivery, let window = delivery.window else { return }
		self.delivery?.step = .opening
		if window.address != delivery.share.address { window.show(pi) }
		send()
	}

	private func send() {
		guard let delivery, !isHeld(delivery.share), let window = delivery.window,
			window.address == delivery.share.address, let page = window.page, page.isShown
		else { return }
		switch delivery.step {
		case .finding, .asked: return
		case .opening, .sent: break
		}
		guard let visit = page.visit else { return ask(.unanswered) }
		let share = delivery.share
		self.delivery?.step = .opening
		work?.cancel()
		work = Task { [weak self, weak window, weak page] in
			do throws(PendingShare.Unreadable) {
				let message = try await Self.message(share)
				// The window, its Pi, or the sign-in may have changed while the files were read.
				guard let self, !Task.isCancelled, let page, window?.page === page, pi(of: share) != nil,
					page.compose(message, in: visit)
				else { return }
				holders[share.id] = Holder(page: page, visit: visit)
				awaitAnswer(share)
			} catch {
				if !Task.isCancelled { self?.ask(.unreadable(error.name)) }
			}
		}
	}

	@concurrent private nonisolated static func message(
		_ share: PendingShare
	) async throws(PendingShare.Unreadable) -> ComposeMessage {
		let contents = try await share.contents()
		return ComposeMessage(
			id: share.id.uuidString, text: share.text,
			files: zip(share.files, contents).map { ComposeFile(name: $0.name, type: $0.type, data: $1) })
	}

	private func awaitAnswer(_ share: PendingShare) {
		delivery?.step = .sent
		work = Task { [self] in
			// iOS suspends the page together with the app, so only the seconds in front count.
			while isHeld(share), let holder = holders[share.id] {
				guard holder.waited < Self.patience else { return ask(.unanswered) }
				guard (try? await Task.sleep(for: .seconds(1))) != nil else { return }
				if !app.activeWindows.isEmpty { holders[share.id]?.waited += 1 }
			}
		}
	}

	private func ask(_ trouble: ShareOffer.Trouble) {
		guard let delivery, let window = app.activeWindows.first ?? delivery.window else { return }
		self.delivery?.step = .asked(trouble)
		self.delivery?.window = window
		window.ask(about: ShareOffer(share: delivery.share, trouble: trouble))
	}

	private func stop() {
		work?.cancel()
		work = nil
		if let delivery, case .asked = delivery.step { delivery.window?.withdrawOffer() }
		delivery = nil
	}

	private func finish(_ share: PendingShare) {
		done.insert(share.id)
		holders[share.id] = nil
		share.remove()
	}
}
