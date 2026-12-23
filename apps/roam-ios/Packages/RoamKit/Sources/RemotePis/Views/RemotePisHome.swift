#if os(iOS)
	import SwiftUI

	/// What the app shows while no Pi is open.
	public struct RemotePisHome: View {
		private let pis: RemotePis
		private let open: (RemotePiID, String?) -> Void
		/// The sheet belongs to this view, because the welcome goes away once there is a Pi.
		@State private var adds = false
		@State private var added: (RemotePiID, String?)?

		/// Shows `pis`, and calls `open` for a Pi that the person picks or adds.
		///
		/// A link may name a `route` of its page.
		public init(pis: RemotePis, open: @escaping (_ pi: RemotePiID, _ route: String?) -> Void) {
			self.pis = pis
			self.open = open
		}

		/// The welcome or the list.
		public var body: some View {
			ZStack {
				if pis.isEmpty {
					WelcomeView(pis: pis) { adds = true }.transition(.opacity)
				} else {
					PiListView(pis: pis, open: open).transition(.opacity)
				}
			}
			.animation(.default, value: pis.isEmpty)
			.sheet(isPresented: $adds) {
				if let (pi, route) = added {
					added = nil
					open(pi, route)
				}
			} content: {
				AddPiView(pis: pis) { added = ($0, $1) }
			}
		}
	}

	struct WelcomeView: View {
		let pis: RemotePis
		let add: () -> Void
		@ScaledMetric(relativeTo: .largeTitle) private var logo: CGFloat = 52

		var body: some View {
			GeometryReader { space in
				ScrollView {
					VStack(alignment: .leading, spacing: 0) {
						Spacer(minLength: 40)
						Image("pi.logo.color", bundle: .module)
							.resizable()
							.frame(width: min(logo, 88), height: min(logo, 88))
							.accessibilityHidden(true)
						Text("Reach your Pi", bundle: .module)
							.font(.heading(38, relativeTo: .largeTitle))
							.accessibilityAddTraits(.isHeader)
							.padding(.top, 24)
						Text(
							"Pi runs on your computer or a server. This app opens it here, with your sessions as you left them.",
							bundle: .module
						)
						.foregroundStyle(Color.quiet)
						.padding(.top, 10)
						Spacer(minLength: 40)
						RadiusSignInView(pis: pis)
						Button(action: add) {
							Text("Add a Pi with a link", bundle: .module)
						}
						.buttonStyle(PageButton(.secondary))
						.accessibilityIdentifier("add-by-link")
						.padding(.top, 8)
						Text(
							"Without Radius, open Sign in another device on your Pi and use its link or QR code.",
							bundle: .module
						)
						.font(.footnote)
						.foregroundStyle(Color.quiet)
						.padding(.top, 14)
					}
					.padding(.horizontal, 28)
					.padding(.bottom, 20)
					.frame(maxWidth: 480, minHeight: space.size.height)
					.frame(maxWidth: .infinity)
				}
				.scrollBounceBehavior(.basedOnSize)
			}
			.background(Color.canvas)
			.tint(.link)
		}
	}

	extension View {
		/// Shows the sheet for a link that the app was given (`RemotePis.handle`).
		///
		/// Apply it to the window's root. A Pi that the person adds goes to `open`.
		public func addsRemotePis(
			_ pis: RemotePis, open: @escaping (_ pi: RemotePiID, _ route: String?) -> Void
		) -> some View {
			modifier(IncomingLinks(pis: pis, open: open))
		}
	}

	private struct IncomingLinks: ViewModifier {
		@Bindable var pis: RemotePis
		let open: (RemotePiID, String?) -> Void
		@State private var added: (RemotePiID, String?)?

		func body(content: Content) -> some View {
			content.sheet(item: $pis.incoming, onDismiss: openAdded) { link in
				AddPiView(pis: pis, link: link) { added = ($0, $1) }
			}
		}

		private func openAdded() {
			guard let (pi, route) = added else { return }
			added = nil
			open(pi, route)
		}
	}
#endif
