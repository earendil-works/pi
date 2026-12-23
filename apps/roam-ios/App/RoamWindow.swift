import PiCore
import RemotePis
import RoamShell
import Sharing
import SwiftUI

struct RoamWindow: View {
	@Binding var value: WindowValue
	let app: AppModel
	@State private var window: WindowModel
	@Environment(\.scenePhase) private var phase
	@Environment(\.horizontalSizeClass) private var width
	@Environment(\.verticalSizeClass) private var height

	init(value: Binding<WindowValue>, app: AppModel) {
		_value = value
		self.app = app
		_window = State(initialValue: WindowModel(app: app, window: value.wrappedValue.window))
	}

	var body: some View {
		content
			.sheet(item: $window.sheet) {
				window.sheetClosed()
			} content: {
				sheet($0)
			}
			.alert(
				window.notice?.title ?? "",
				isPresented: Binding {
					window.notice != nil
				} set: {
					if !$0 { window.notice = nil }
				}
			) {
				Button("OK") {}
			} message: {
				Text(verbatim: window.notice?.message ?? "")
			}
			.addsRemotePis(app.pis) { window.show($0, route: $1) }
			.focusedSceneValue(\.roamWindow, window)
			.onOpenURL { app.open($0, in: window) }
			.onAppear {
				if window.pi == nil {
					// iOS saves a scene's value only when the app enters the background, so an app that was killed
					// restores its window without the Pi.
					let pi = app.startsWithALink ? nil : value.pi.flatMap { app.pis.pi($0)?.id } ?? app.lastPi
					window.show(pi, route: pi.flatMap { app.lastRoute(of: $0, in: value.window) })
				}
				app.front(window)
			}
			.onChange(of: window.pi) { _, pi in value.pi = pi }
			.onChange(of: phase, initial: true) { _, phase in
				if phase == .active { app.activated() }
				window.follow(isActive: phase == .active)
			}
			.onChange(of: window.isSigningIn) { _, isSigningIn in
				if !isSigningIn, window.isActive { window.signInEnded() }
			}
			.onChange(of: app.addresses) { app.shares.signInsChanged() }
			.onChange(of: app.pis.sections) { app.sharePis(selected: window.pi) }
	}

	@ViewBuilder private var content: some View {
		if let page = window.page, let id = window.pi {
			let pi = app.pis.pi(id)
			RoamPageView(
				page, badge: pi?.badge ?? PiBadge(name: "Pi", presence: .unknown),
				remedy: { remedy in
					switch remedy {
					case .signIn: window.sheet = .account
					case .newLink: window.sheet = .add
					case .none: window.retry()
					}
				}
			) {
				PiMenu(window: window, app: app, isCompact: width == .compact || height == .compact)
			}
			.id(ObjectIdentifier(page))
		} else {
			RemotePisHome(pis: app.pis) { window.show($0, route: $1) }
		}
	}

	@ViewBuilder private func sheet(_ sheet: WindowModel.Sheet) -> some View {
		switch sheet {
		case .pis:
			PiListView(pis: app.pis, selected: window.pi) { window.show($0, route: $1) }
				.presentationDetents([.medium, .large])
		case .add: AddPiView(pis: app.pis) { window.show($0, route: $1) }
		case .account: AccountView(pis: app.pis)
		case .downloads:
			if let page = window.page {
				DownloadsList(page.downloads).id(ObjectIdentifier(page)).presentationDetents([.medium, .large])
			}
		case .share:
			if let offer = window.offered {
				// Read at each drawing, because the sign-in may end while the sheet is open.
				ShareOfferView(offer: offer, showsContent: app.addresses.contains(offer.share.address)) {
					window.discardOffer()
				}
				.presentationDetents([.medium, .large])
			}
		}
	}
}

private struct PiMenu: View {
	let window: WindowModel
	let app: AppModel
	let isCompact: Bool
	@Environment(\.supportsMultipleWindows) private var hasWindows
	@Environment(\.openWindow) private var openWindow

	var body: some View {
		Section {
			if isCompact {
				Button("Home", systemImage: "house") { window.page?.goHome() }.disabled(window.page?.isShown != true)
				if window.page?.canGoForward == true {
					Button("Forward", systemImage: "chevron.forward") { window.page?.goForward() }
				}
			}
			Button("Reload", systemImage: "arrow.clockwise") { window.page?.reload() }
				.disabled(window.page?.canReload != true)
		}
		ForEach(app.pis.sections) { section in
			Section(section.title) {
				ForEach(section.pis) { item($0) }
			}
		}
		Section {
			Button("Manage Pis…", systemImage: "list.bullet") { window.sheet = .pis }
			Button("Downloads", systemImage: "arrow.down.circle") { window.sheet = .downloads }
			if hasWindows {
				Button("New Window", systemImage: "macwindow.badge.plus") {
					openWindow(value: WindowValue(pi: window.pi))
				}
			}
		}
	}

	private func item(_ pi: RemotePi) -> some View {
		let isShown = Binding<Bool>(get: { window.pi == pi.id }, set: { _ in window.show(pi.id) })
		return Toggle(isOn: isShown) {
			Text(verbatim: pi.name)
			if pi.state != .online { Text(verbatim: pi.state.words) }
		}
		.disabled(!pi.showable)
	}
}
