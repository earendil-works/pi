import Foundation
import OSLog
import Observation
import PiCore
import RemotePis
import RoamShell
import Sharing
import UIKit

@MainActor
@Observable
final class AppModel {
	static let shared = AppModel()

	let pis = RemotePis()
	@ObservationIgnored private var downloadsByStore: [UUID: Downloads] = [:]

	/// One list for each sign-in, so that a person never sees the downloads of another one.
	func downloads(for store: UUID) -> Downloads {
		if let list = downloadsByStore[store] { return list }
		let folder = URL.documentsDirectory.appending(path: "Downloads/\(store)", directoryHint: .isDirectory)
		let list = Downloads(folder: folder)
		downloadsByStore[store] = list
		return list
	}

	@ObservationIgnored private(set) lazy var shares = ShareDelivery(app: self)
	@ObservationIgnored private var windows: [Weak] = []
	@ObservationIgnored private var waitingLink: URL?
	static let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "pi-roam", category: "app")

	private struct Weak { weak var model: WindowModel? }

	func launched() {
		pis.willRemove = { [weak self] ids in await self?.removed(ids) }
		pis.didReplaceSignIn = { [weak self] id in await self?.signInReplaced(at: id) }
		#if DEBUG
			openLaunchLink()
		#endif
	}

	func activated() {
		Task { await pis.refresh() }
	}

	// MARK: - The Pi shown last

	private struct Shown: Codable {
		var window: UUID
		var pi: RemotePiID
		var signIn: UUID?
		var route: String?
	}

	/// Stored at each change. iOS saves a scene's own state only when the app enters the background, so a crash or an
	/// update would lose it.
	private var shown: [Shown] {
		get {
			UserDefaults.standard.data(forKey: "shown").flatMap { try? JSONDecoder().decode([Shown].self, from: $0) }
				?? []
		}
		set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue.suffix(12)), forKey: "shown") }
	}

	#if DEBUG
		private let launchArguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
		var startsWithALink: Bool { launchArguments["RoamOpenLink"] != nil }
	#else
		let startsWithALink = false
	#endif

	var lastPi: RemotePiID? {
		startsWithALink ? nil : shown.reversed().lazy.compactMap { [pis] in pis.pi($0.pi)?.id }.first
	}

	func lastRoute(of pi: RemotePiID, in window: UUID) -> String? {
		guard !startsWithALink else { return nil }
		let signIn = pis.pi(pi)?.signIn
		let ofPi = shown.filter { $0.pi == pi && $0.signIn == signIn }
		return (ofPi.last { $0.window == window } ?? ofPi.last)?.route
	}

	func shows(_ pi: RemotePiID, at route: String?, in window: UUID) {
		let current = Shown(window: window, pi: pi, signIn: pis.pi(pi)?.signIn, route: route)
		shown = shown.filter { $0.window != window } + [current]
	}

	func sharePis(selected: RemotePiID?) {
		let destinations = pis.sections.flatMap(\.pis).filter(\.showable).compactMap { destination($0) }
		SharedPis.save(destinations, selected: (selected ?? lastPi)?.deepLinkID)
	}

	/// The share extension and the window that receives a share must agree on both the Pi and the signed-in person.
	func destination(_ pi: RemotePi) -> SharedPi? {
		switch pi.id {
		case .linked: return SharedPi(id: pi.id.deepLinkID, name: pi.name, signIn: pi.signIn)
		case .radius:
			guard let account = pis.accountState.account else { return nil }
			return SharedPi(
				id: pi.id.deepLinkID, name: pi.name,
				account: (pi.id.dataStoreID, account.organization, account.principal))
		}
	}

	var addresses: Set<ShareAddress> {
		Set(pis.sections.lazy.flatMap(\.pis).compactMap { [self] in destination($0)?.address })
	}

	// MARK: - The windows

	var activeWindows: [WindowModel] { windows.reversed().compactMap(\.model).filter(\.isActive) }

	func front(_ window: WindowModel) {
		windows.removeAll { $0.model == nil || $0.model === window }
		windows.append(Weak(model: window))
		if let link = waitingLink {
			waitingLink = nil
			open(link)
		}
	}

	private func removed(_ ids: [RemotePiID]) async {
		sharePis(selected: nil)
		for window in windows.compactMap(\.model) where window.pi.map(ids.contains) == true { window.show(nil) }
		await letWebViewsGo()
	}

	private func signInReplaced(at pi: RemotePiID) async {
		shown = shown.filter { $0.pi != pi }
		for window in windows.compactMap(\.model) { window.signInReplaced(at: pi) }
		await letWebViewsGo()
	}

	/// Gives SwiftUI a turn to release the web views of closed pages, which it need not use.
	///
	/// WebKit keeps the data store of a web view that is still there, but `WebData.erase` empties it all the same.
	private func letWebViewsGo() async { await Task.yield() }

	// MARK: - Links

	func open(_ url: URL, in window: WindowModel? = nil) {
		let open = windows.compactMap(\.model)
		guard let front = window ?? open.last else {
			waitingLink = url
			return
		}
		if let share = ShareInbox.share(in: url, scheme: pis.configuration.scheme) {
			return shares.open(share, in: front)
		}
		if pis.handle(url) { return }
		guard let link = PageLink(url, scheme: pis.configuration.scheme) else { return }
		Task {
			switch await pis.lookUp(link.pi) {
			case .pi(let id):
				let target = front.pi == id ? front : open.last { $0.pi == id } ?? front
				target.show(id, route: link.route)
			case .unknown:
				front.notice = Notice(
					title: String(localized: "This Pi isn't on this device"),
					message: String(localized: "Add it, or sign in to the account it belongs to."))
			case .signedOut: front.sheet = .account
			case .failed(let failure): front.notice = Notice(title: failure.title, message: failure.message)
			}
		}
	}

	#if DEBUG
		private func openLaunchLink() {
			guard let link = launchArguments["RoamOpenLink"] as? String else { return }
			Task {
				do {
					let id = try await pis.add(link: link)
					let url = URL(string: "\(pis.configuration.scheme)://open/\(id.deepLinkID)")
					if let url { open(url) }
				} catch {
					Self.log.error("launch link: \(error.code, privacy: .public) \(error, privacy: .private)")
				}
			}
		}
	#endif
}

struct Notice: Equatable {
	var title: String
	var message: String
}

extension RemotePi {
	var badge: PiBadge {
		let presence: PiBadge.Presence =
			switch state {
			case .online: .online
			case .unknown: .unknown
			case .offline, .notAnswering, .signedOut: .offline
			}
		return PiBadge(name: name, presence: presence)
	}
}
