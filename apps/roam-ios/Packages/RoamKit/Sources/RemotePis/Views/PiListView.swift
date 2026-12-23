#if os(iOS)
	import SwiftUI
	import UIKit

	/// The list of Pis, with a bar that adds a Pi and opens the Radius account.
	public struct PiListView: View {
		private enum Sheet: Identifiable, Hashable {
			case add(scans: Bool)
			case account
			var id: Self { self }
		}

		private let pis: RemotePis
		private let selected: RemotePiID?
		private let open: (RemotePiID, String?) -> Void
		@State private var sheet: Sheet?
		@State private var renaming: RemotePi?
		@State private var name = ""
		@State private var removing: RemotePi?
		@State private var added: (RemotePiID, String?)?

		/// Shows `pis` with a check at `selected`, and calls `open` for the Pi that the person taps.
		///
		/// A link may name a `route` of its page.
		public init(
			pis: RemotePis, selected: RemotePiID? = nil, open: @escaping (_ pi: RemotePiID, _ route: String?) -> Void
		) {
			self.pis = pis
			self.selected = selected
			self.open = open
		}

		/// The list.
		public var body: some View {
			NavigationStack {
				List {
					ForEach(pis.sections) { section($0) }
					if pis.accountState == .signedOut { radius }
				}
				.pageList()
				.refreshable { await pis.refresh() }
				.navigationTitle(Text("Your Pis", bundle: .module))
				.navigationBarTitleDisplayMode(.inline)
				.toolbar {
					ToolbarItem(placement: .topBarLeading) {
						Button {
							sheet = .account
						} label: {
							Label {
								Text("Radius account", bundle: .module)
							} icon: {
								Image(systemName: "person.crop.circle")
							}
						}
						.accessibilityIdentifier("account")
					}
					ToolbarItem(placement: .primaryAction) {
						Menu {
							Button {
								sheet = .add(scans: false)
							} label: {
								Label {
									Text("Paste a link", bundle: .module)
								} icon: {
									Image(systemName: "link")
								}
							}
							Button {
								sheet = .add(scans: true)
							} label: {
								Label {
									Text("Scan a QR code", bundle: .module)
								} icon: {
									Image(systemName: "qrcode.viewfinder")
								}
							}
						} label: {
							Label {
								Text("Add a Pi", bundle: .module)
							} icon: {
								Image(systemName: "plus")
							}
						}
						.accessibilityIdentifier("add")
					}
				}
			}
			.tint(.link)
			.task { await pis.refresh() }
			.sheet(item: $sheet, onDismiss: openAdded) { sheet in
				switch sheet {
				case .add(let scans): AddPiView(pis: pis, scans: scans) { added = ($0, $1) }
				case .account: AccountView(pis: pis)
				}
			}
			.alert(
				Text("Rename Pi", bundle: .module), isPresented: isPresent($renaming), presenting: renaming
			) { pi in
				TextField(String(localized: "Name", bundle: .module), text: $name)
				Button {
					pis.rename(pi.id, to: name)
				} label: {
					Text("Rename", bundle: .module)
				}
				Button(role: .cancel) {}
			} message: { _ in
				Text("Only this device calls it that.", bundle: .module)
			}
			.confirmationDialog(
				Text("Remove \(removing?.name ?? "")?", bundle: .module), isPresented: isPresent($removing),
				titleVisibility: .visible, presenting: removing
			) { pi in
				Button(role: .destructive) {
					Task { await pis.remove(pi.id) }
				} label: {
					Text("Remove", bundle: .module)
				}
			} message: { _ in
				Text(
					"This device is signed out there. The Pi keeps running; to add it again, you need a new link.",
					bundle: .module)
			}
		}

		private func openAdded() {
			guard let (pi, route) = added else { return }
			added = nil
			open(pi, route)
		}

		private func section(_ section: RemotePiSection) -> some View {
			Section {
				switch section.status {
				case .failed(let failure): self.failure(failure)
				case .loading where section.pis.isEmpty:
					HStack(spacing: 12) {
						ProgressView()
						Text("Looking for Pis…", bundle: .module).foregroundStyle(Color.quiet)
					}
				case .ready where section.pis.isEmpty:
					VStack(alignment: .leading, spacing: 4) {
						Text("No Pis here yet", bundle: .module).font(.headline)
						Text(
							"On a Pi, open Settings, then Radius: sign in to this account and turn on Remote access.",
							bundle: .module
						)
						.font(.subheadline)
						.foregroundStyle(Color.quiet)
					}
				case .loading, .ready: EmptyView()
				}
				ForEach(section.pis) { row($0) }
			} header: {
				Text(verbatim: section.title)
			}
			.listRowBackground(Color.fill)
		}

		@ViewBuilder private func failure(_ failure: RemoteFailure) -> some View {
			VStack(alignment: .leading, spacing: 4) {
				Text(verbatim: failure.title).font(.headline)
				Text(verbatim: failure.message).font(.subheadline).foregroundStyle(Color.quiet)
			}
			.accessibilityElement(children: .combine)
			switch failure.remedy {
			case .signIn:
				Button {
					sheet = .account
				} label: {
					Text("Sign in", bundle: .module)
				}
			case .retry:
				Button {
					Task { await pis.refresh() }
				} label: {
					Text("Try again", bundle: .module)
				}
				.disabled(pis.isRefreshing)
			case .newLink, .none: EmptyView()
			}
		}

		private var radius: some View {
			Section {
				Button {
					sheet = .account
				} label: {
					Text("Sign in with Radius", bundle: .module)
				}
			} footer: {
				Text("Finds your Pis with Remote access, and those shared with you.", bundle: .module)
			}
			.listRowBackground(Color.fill)
		}

		@ViewBuilder private func row(_ pi: RemotePi) -> some View {
			Button {
				if pi.state == .signedOut { sheet = .add(scans: false) } else { open(pi.id, nil) }
			} label: {
				PiRow(pi: pi, isSelected: pi.id == selected)
			}
			.disabled(!pi.showable)
			.swipeActions { if case .linked = pi.id { actions(pi) } }
			.contextMenu {
				if case .linked = pi.id {
					actions(pi)
					Button {
						UIPasteboard.general.string = pi.address
					} label: {
						Label {
							Text("Copy address", bundle: .module)
						} icon: {
							Image(systemName: "doc.on.doc")
						}
					}
				}
			}
		}

		@ViewBuilder private func actions(_ pi: RemotePi) -> some View {
			Button(role: .destructive) {
				removing = pi
			} label: {
				Label {
					Text("Remove", bundle: .module)
				} icon: {
					Image(systemName: "trash")
				}
			}
			Button {
				name = pi.name
				renaming = pi
			} label: {
				Label {
					Text("Rename", bundle: .module)
				} icon: {
					Image(systemName: "pencil")
				}
			}
		}

		private func isPresent(_ item: Binding<RemotePi?>) -> Binding<Bool> {
			Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } })
		}
	}

	struct PiRow: View {
		let pi: RemotePi
		let isSelected: Bool
		@Environment(\.isEnabled) private var isEnabled
		@ScaledMetric(relativeTo: .body) private var dot: CGFloat = 9

		var body: some View {
			HStack(spacing: 12) {
				Circle()
					.fill(color)
					.frame(width: dot, height: dot)
					.accessibilityHidden(true)
				VStack(alignment: .leading, spacing: 2) {
					Text(verbatim: pi.name)
						.font(.body)
						.foregroundStyle(isEnabled ? Color.primary : .quiet)
					if let line {
						Text(verbatim: line)
							.font(.subheadline)
							.foregroundStyle(Color.quiet)
					}
				}
				Spacer(minLength: 0)
				if isSelected {
					Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(Color.link)
						.accessibilityHidden(true)
				}
			}
			.contentShape(.rect)
			.frame(minHeight: 32)
			.accessibilityElement(children: .ignore)
			.accessibilityLabel(Text(verbatim: pi.name))
			.accessibilityValue(Text(verbatim: spoken))
			.accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
		}

		private var line: String? {
			guard pi.showable else {
				return String(localized: "This app can't show this Pi.", bundle: .module)
			}
			let state = pi.state == .online || pi.state == .unknown ? nil : pi.state.words
			let parts = [state, pi.organizationName ?? pi.address].compactMap(\.self)
			return parts.isEmpty ? nil : parts.joined(separator: " · ")
		}

		private var spoken: String {
			let parts = [pi.showable ? pi.state.words : line, pi.organizationName ?? pi.address]
			return parts.compactMap(\.self).joined(separator: ", ")
		}

		private var color: Color {
			switch pi.state {
			case .online: .green
			case .notAnswering, .signedOut: .orange
			case .offline, .unknown: .gray
			}
		}
	}
#endif
