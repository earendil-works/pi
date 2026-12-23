import PiCore
import QuickLook
import SwiftUI

/// A window's page of one Pi.
public struct RoamPageView<PiMenu: View>: View {
	private let page: RoamPage
	private let badge: PiBadge
	private let remedy: (PiTrouble.Remedy) -> Void
	private let menu: PiMenu
	@Environment(\.scenePhase) private var phase

	/// The view of `page` with its Pi as `badge`, whose control opens `menu`.
	///
	/// After a failure, `remedy` runs the step that the person picks.
	public init(
		_ page: RoamPage, badge: PiBadge, remedy: @escaping (PiTrouble.Remedy) -> Void, @ViewBuilder menu: () -> PiMenu
	) {
		self.page = page
		self.badge = badge
		self.remedy = remedy
		self.menu = menu()
	}

	/// The page, its cover, and the native controls.
	public var body: some View {
		@Bindable var page = page
		ZStack(alignment: .topLeading) {
			PageContainer(page: page)
				.ignoresSafeArea()
				.accessibilityHidden(!page.isShown)
			if !page.isShown {
				Cover(page: page, name: badge.name, remedy: remedy).transition(.opacity)
			}
			RoamBar(page: page, badge: badge) { menu }
				.ignoresSafeArea(.keyboard)
		}
		.background(Color(uiColor: .piPage).ignoresSafeArea())
		.animation(.easeOut(duration: 0.18), value: page.isShown)
		.preferredColorScheme(page.scheme)
		.quickLookPreview($page.preview)
		.task { await page.run() }
		.onChange(of: phase, initial: true) { page.follow(seen: phase != .background) }
	}
}

extension RoamPage {
	var scheme: ColorScheme? {
		switch appearance {
		case .system: nil
		case .light: .light
		case .dark: .dark
		}
	}
}
