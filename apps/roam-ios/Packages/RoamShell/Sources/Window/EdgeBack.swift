import PiCore
import UIKit

/// The swipe from the leading edge that goes Back.
///
/// WebKit's own swipe (`allowsBackForwardNavigationGestures`) follows the finger and goes nowhere for a history entry
/// that the page made inside its document (iOS 27.3). It would also show the sign-in document behind the first page.
@MainActor
final class EdgeBack: NSObject, UIGestureRecognizerDelegate {
	private weak var page: RoamPage?
	private let glass = UIVisualEffectView(effect: nil)
	private let symbol = UIImageView(
		image: UIImage(
			systemName: "chevron.backward",
			withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .medium)))
	private let ticks = UIImpactFeedbackGenerator(style: .light)
	private var goes = false

	private static let reach: CGFloat = 72
	private static let side: CGFloat = 44

	init(in view: UIView, page: RoamPage) {
		self.page = page
		super.init()
		let swipe = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swiped))
		swipe.edges = view.effectiveUserInterfaceLayoutDirection == .rightToLeft ? .right : .left
		swipe.delegate = self
		view.addGestureRecognizer(swipe)
		glass.bounds = CGRect(x: 0, y: 0, width: Self.side, height: Self.side)
		glass.cornerConfiguration = .capsule()
		glass.isUserInteractionEnabled = false
		symbol.tintColor = .label
		symbol.center = CGPoint(x: Self.side / 2, y: Self.side / 2)
		glass.contentView.addSubview(symbol)
	}

	func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool { page?.canGoBack == true }

	func gestureRecognizer(
		_ recognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer
	) -> Bool { true }

	@objc private func swiped(_ swipe: UIScreenEdgePanGestureRecognizer) {
		guard let view = swipe.view else { return }
		let fromRight = swipe.edges == .right
		let distance = max(0, swipe.translation(in: view).x * (fromRight ? -1 : 1))
		switch swipe.state {
		case .began:
			ticks.prepare()
			goes = false
			view.addSubview(glass)
			glass.effect = UIGlassEffect(style: .regular)
			follow(distance, at: swipe.location(in: view).y, in: view, fromRight: fromRight)
		case .changed:
			follow(distance, at: swipe.location(in: view).y, in: view, fromRight: fromRight)
			guard (distance >= Self.reach) != goes else { return }
			goes.toggle()
			if goes { ticks.impactOccurred() }
			UIView.animate(withDuration: 0.18) { [self] in
				let effect = UIGlassEffect(style: .regular)
				effect.tintColor = goes ? UIColor(red: 0x2A / 255, green: 0x65 / 255, blue: 0x81 / 255, alpha: 1) : nil
				glass.effect = effect
				symbol.tintColor = goes ? .white : .label
			}
		case .ended:
			if goes { page?.goBack() }
			leave(view, fromRight: fromRight)
		default:
			leave(view, fromRight: fromRight)
		}
	}

	private func follow(_ distance: CGFloat, at y: CGFloat, in view: UIView, fromRight: Bool) {
		let out = Self.side * 1.5 * (1 - exp(-distance / Self.reach)) - Self.side / 2
		glass.center = CGPoint(x: fromRight ? view.bounds.width - out : out, y: y)
		symbol.alpha = min(1, distance / Self.reach)
	}

	private func leave(_ view: UIView, fromRight: Bool) {
		UIView.animate(withDuration: 0.2, delay: 0, options: .curveEaseIn) { [self] in
			glass.center.x = fromRight ? view.bounds.width + Self.side : -Self.side
		} completion: { [self] _ in
			glass.removeFromSuperview()
			glass.effect = nil
			symbol.tintColor = .label
		}
	}
}
