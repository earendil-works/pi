#if os(iOS)
	import SwiftUI

	/// The Radius account, as a sheet.
	public struct AccountView: View {
		private let pis: RemotePis
		@Environment(\.dismiss) private var dismiss
		@State private var asksToSignOut = false

		/// Shows the account of `pis`.
		public init(pis: RemotePis) {
			self.pis = pis
		}

		/// The account.
		public var body: some View {
			NavigationStack {
				List {
					switch pis.accountState {
					case .signedOut: signIn
					case .signedIn(let account): signedIn(account)
					case .ended(let account):
						person(account)
						signIn
						signOut
					}
				}
				.pageList()
				.navigationTitle(Text("Radius account", bundle: .module))
				.navigationBarTitleDisplayMode(.inline)
				.toolbar {
					ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() } }
				}
			}
			.tint(.link)
		}

		private var signIn: some View {
			Section {
				VStack(alignment: .leading, spacing: 16) {
					if case .ended = pis.accountState {
						Note(.signInEnded)
					} else {
						Text(
							"Radius finds the Pis you turned Remote access on for, and those others share with you, and opens them from anywhere.",
							bundle: .module
						)
						.foregroundStyle(Color.quiet)
					}
					RadiusSignInView(pis: pis)
				}
			}
			.listRowBackground(Color.clear)
			.listRowInsets(EdgeInsets())
		}

		@ViewBuilder private func signedIn(_ account: RadiusAccount) -> some View {
			person(account)
			Section {
				Link(destination: pis.configuration.shell.appending(path: "account")) {
					Label {
						Text("Manage account", bundle: .module)
					} icon: {
						Image(systemName: "arrow.up.forward.app")
					}
				}
			}
			.listRowBackground(Color.fill)
			Section {
				RadiusSignInView(
					pis: pis, title: LocalizedStringResource("Switch organization or account", bundle: #bundle),
					kind: .secondary)
			} footer: {
				Text(
					"Signing in to another organization or account replaces this sign-in.",
					bundle: .module
				)
				.padding(.top, 8)
			}
			.listRowBackground(Color.clear)
			.listRowInsets(EdgeInsets())
			signOut
		}

		private func person(_ account: RadiusAccount) -> some View {
			Section {
				HStack(spacing: 14) {
					Image(systemName: "person.crop.circle.fill")
						.font(.largeTitle)
						.symbolRenderingMode(.hierarchical)
						.foregroundStyle(Color.link)
						.accessibilityHidden(true)
					VStack(alignment: .leading, spacing: 2) {
						Text(verbatim: account.organizationName).font(.headline)
						if let user = account.user {
							Text(verbatim: user).font(.subheadline).foregroundStyle(Color.quiet)
						}
					}
				}
				.accessibilityElement(children: .combine)
			}
			.listRowBackground(Color.fill)
		}

		private var signOut: some View {
			Section {
				Button(role: .destructive) {
					asksToSignOut = true
				} label: {
					Text("Sign out", bundle: .module)
				}
				.confirmationDialog(
					Text("Sign out of Radius?", bundle: .module), isPresented: $asksToSignOut, titleVisibility: .visible
				) {
					Button(role: .destructive) {
						Task {
							await pis.signOut()
							dismiss()
						}
					} label: {
						Text("Sign out", bundle: .module)
					}
				} message: {
					Text(
						"Its Pis leave this device with everything their pages kept here. The Pis themselves keep running, and Pis added by link stay.",
						bundle: .module)
				}
			} footer: {
				Text("Only this device is signed out.", bundle: .module)
			}
			.listRowBackground(Color.fill)
		}
	}
#endif
