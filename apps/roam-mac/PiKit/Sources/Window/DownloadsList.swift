// The person's ways to the app's downloads (Downloads.swift), as Safari's: the Downloads button at the trailing end of
// the window's bar, its list in a popover, and View › Show Downloads.
//
// - The button (`DownloadsControl`) is in the bar once the app has a download, and the page keeps clear of it (the
//   region `downloads`, ToolbarControl.swift). It opens the app's one list in a popover under it, in one window at a
//   time: a heading with Clear (the downloads that ended go, their files stay), then a row per download, newest first:
//   its file's icon, its name, and under it its progress (bytes so far, of how many), its size once it finished, or why
//   it ended without a file; Stop at its end while it runs, Show in Finder once it finished. A double click opens a
//   finished file.
// - View › Show Downloads (`DownloadsCommands`, ⌥⌘L) opens the list under the button of the window in front, and says
//   Hide Downloads while the list is open there, which closes it. Disabled while the app has no download, as the button
//   is not in the bar then. A held ⌥⌘L opens or closes the list once. The window in front tells the menu how the list
//   stands for it (`windowDownloads`), a value, as `historyMoves(of:)` (PageHistory.swift) says why.

import AppKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: - The bar

/// The Downloads button for the window `window`, opening the app's list of downloads under it.
struct DownloadsControl: View {
	let downloads: Downloads
	/// The window's value's `window`: the list opens in one window at a time.
	let window: UUID

	var body: some View {
		@Bindable var downloads = downloads
		Button {
			downloads.toggle(in: window)
		} label: {
			Label(LocalizedStringResource("Downloads", bundle: #bundle), systemImage: "arrow.down.circle")
		}
		.popover(isPresented: $downloads[shownIn: window], arrowEdge: .bottom) {
			DownloadsPopover(downloads: downloads)
		}
		.toolbarControl(.downloads)
	}
}

/// The app's downloads, under their heading and Clear.
private struct DownloadsPopover: View {
	let downloads: Downloads

	var body: some View {
		VStack(spacing: 0) {
			ZStack {
				Text(LocalizedStringResource("Downloads", bundle: #bundle))
					.font(.headline)
				HStack {
					Spacer()
					Button(LocalizedStringResource("Clear", bundle: #bundle)) { downloads.clear() }
						.disabled(!downloads.canClear)
				}
			}
			.padding(12)
			ScrollView {
				LazyVStack(spacing: 0) {
					ForEach(downloads.items) { item in
						// A line between rows, as Safari's list has.
						VStack(spacing: 0) {
							if item !== downloads.items.first { Divider().padding(.horizontal, 12) }
							DownloadRow(item: item)
						}
					}
				}
			}
			.frame(maxHeight: 400)
			.fixedSize(horizontal: false, vertical: true)
		}
		.frame(width: 360)
	}
}

/// A download's row: its icon, its name and how it stands, and its button.
private struct DownloadRow: View {
	let item: Download

	var body: some View {
		HStack(spacing: 10) {
			Image(nsImage: Self.icon(of: item))
				.resizable()
				.frame(width: 32, height: 32)
			VStack(alignment: .leading, spacing: 2) {
				Text(item.name)
					.lineLimit(1)
					.truncationMode(.middle)
				DownloadState(state: item.state)
			}
			Spacer(minLength: 0)
			if item.isRunning {
				Button {
					item.stop()
				} label: {
					Label(LocalizedStringResource("Stop", bundle: #bundle), systemImage: "xmark.circle.fill")
				}
				.labelStyle(.iconOnly)
				.buttonStyle(.plain)
				.foregroundStyle(.secondary)
				.help(Text(LocalizedStringResource("Stop", bundle: #bundle)))
			} else if case .finished = item.state, let file = item.file {
				Button {
					NSWorkspace.shared.activateFileViewerSelecting([file])
				} label: {
					Label(
						LocalizedStringResource("Show in Finder", bundle: #bundle),
						systemImage: "magnifyingglass.circle.fill")
				}
				.labelStyle(.iconOnly)
				.buttonStyle(.plain)
				.foregroundStyle(.secondary)
				.help(Text(LocalizedStringResource("Show in Finder", bundle: #bundle)))
			}
		}
		.padding(.horizontal, 12)
		.padding(.vertical, 8)
		.contentShape(.rect)
		.onTapGesture(count: 2) {
			if case .finished = item.state, let file = item.file { NSWorkspace.shared.open(file) }
		}
	}

	/// The icon of the file `item` goes to: its own once it finished, else its type's (by its name's extension).
	private static func icon(of item: Download) -> NSImage {
		if case .finished = item.state, let file = item.file { return NSWorkspace.shared.icon(forFile: file.path) }
		let type = UTType(filenameExtension: (item.name as NSString).pathExtension) ?? .data
		return NSWorkspace.shared.icon(for: type)
	}
}

/// How a download stands, under its name: its progress, its size, or why it ended without a file.
private struct DownloadState: View {
	let state: Download.State

	var body: some View {
		VStack(alignment: .leading, spacing: 4) {
			switch state {
			case .starting:
				ProgressView().progressViewStyle(.linear)
			case .running(let received, let expected):
				ProgressView(value: expected.map { Double(received) / Double(max($0, 1)) })
					.progressViewStyle(.linear)
				Self.progress(received: received, expected: expected)
			case .finished(let size):
				Text(size.formatted(.byteCount(style: .file)))
			case .failed:
				Text(LocalizedStringResource("Failed", bundle: #bundle))
			case .stopped:
				Text(LocalizedStringResource("Download stopped", defaultValue: "Stopped", bundle: #bundle))
			}
		}
		.font(.caption)
		.foregroundStyle(.secondary)
	}

	/// The bytes received so far, of how many when the server said.
	private static func progress(received: Int64, expected: Int64?) -> Text {
		let done = received.formatted(.byteCount(style: .file))
		guard let expected else { return Text(done) }
		let total = expected.formatted(.byteCount(style: .file))
		return Text(LocalizedStringResource("\(done) of \(total)", bundle: #bundle))
	}
}

// MARK: - The View menu

/// View › Show Downloads and Hide Downloads.
public struct DownloadsCommands: Commands {
	private let downloads: Downloads
	/// The window in front (its value's `window`) and how its list stands, if a window of the app is.
	@FocusedValue(\.windowDownloads) private var list

	/// View › Show Downloads for the app's `downloads`.
	public init(downloads: Downloads) {
		self.downloads = downloads
	}

	/// Show Downloads or Hide Downloads, after the View menu's toolbar items.
	public var body: some Commands {
		CommandGroup(after: .toolbar) {
			Button(
				list?.shown == true
					? LocalizedStringResource("Hide Downloads", bundle: #bundle)
					: LocalizedStringResource("Show Downloads", bundle: #bundle)
			) {
				// The action finds the window as it runs: a menu item kept past a switch holds no window before.
				// A held key's repeats would open and close it again.
				guard let list, !NSApp.isHandlingKeyRepeat else { return }
				downloads.toggle(in: list.window)
			}
			.keyboardShortcut("l", modifiers: [.command, .option])
			.disabled(list?.available != true)
		}
	}
}

/// How the app's list of downloads stands for a window.
struct WindowDownloads: Equatable {
	/// The window's value's `window`.
	var window: UUID
	/// Whether the app has a download: the list can open.
	var available: Bool
	/// Whether the list is open in this window.
	var shown: Bool
}

extension FocusedValues {
	/// How the app's list of downloads stands for the window in front, for the View menu.
	@Entry var windowDownloads: WindowDownloads?
}

extension View {
	/// Tells the menu bar how the app's `downloads` stand for the window `window`, while this window is in front.
	///
	/// A value, not what the menu's item would observe of the list, as `historyMoves(of:)` (PageHistory.swift) says.
	func windowDownloads(_ downloads: Downloads?, window: UUID) -> some View {
		modifier(WindowDownloadsModifier(downloads: downloads, window: window))
	}
}

/// Reads the list for the menu bar: only this modifier follows it, not the window's whole view.
private struct WindowDownloadsModifier: ViewModifier {
	let downloads: Downloads?
	let window: UUID

	func body(content: Content) -> some View {
		content.focusedSceneValue(
			\.windowDownloads,
			downloads.map {
				WindowDownloads(window: window, available: !$0.items.isEmpty, shown: $0.shownIn == window)
			})
	}
}
