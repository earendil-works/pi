import PiCore
import SwiftUI
import UIKit

struct PageContainer: UIViewControllerRepresentable {
	let page: RoamPage

	func makeUIViewController(context: Context) -> PageController { PageController(page: page) }

	func updateUIViewController(_ controller: PageController, context: Context) {}
}

@MainActor
final class PageController: UIViewController {
	private let page: RoamPage
	private var edge: EdgeBack?

	init(page: RoamPage) {
		self.page = page
		super.init(nibName: nil, bundle: nil)
	}

	@available(*, unavailable)
	required init?(coder: NSCoder) { fatalError("made in code only") }

	override func viewDidLoad() {
		super.viewDidLoad()
		view.backgroundColor = .piPage
		let web = page.web
		web.translatesAutoresizingMaskIntoConstraints = false
		view.addSubview(web)
		view.keyboardLayoutGuide.usesBottomSafeArea = false
		NSLayoutConstraint.activate([
			web.topAnchor.constraint(equalTo: view.topAnchor),
			web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
			web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
			web.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
		])
		edge = EdgeBack(in: view, page: page)
	}

	override func viewWillAppear(_ animated: Bool) {
		super.viewWillAppear(animated)
		page.dialogs.presenter = self
	}

	override func viewDidLayoutSubviews() {
		super.viewDidLayoutSubviews()
		guard let window = view.window else { return }
		let safe = window.safeAreaInsets
		page.laidOut(
			PageLayout(
				viewport: page.web.frame.size, top: safe.top, left: safe.left, bottom: safe.bottom, right: safe.right,
				keyboard: page.web.frame.maxY < view.bounds.maxY - 1,
				rightToLeft: view.effectiveUserInterfaceLayoutDirection == .rightToLeft,
				bar: BarMetrics(
					isShort: traitCollection.verticalSizeClass == .compact,
					isPad: traitCollection.userInterfaceIdiom == .pad)))
	}

	override func viewSafeAreaInsetsDidChange() {
		super.viewSafeAreaInsetsDidChange()
		view.setNeedsLayout()
	}
}
