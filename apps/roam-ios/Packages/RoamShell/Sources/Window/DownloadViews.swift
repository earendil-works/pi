import PiCore
import QuickLook
import SwiftUI

/// The list of a sign-in's downloads.
public struct DownloadsList: View {
	private let downloads: Downloads
	@State private var preview: URL?
	@Environment(\.dismiss) private var dismiss

	/// The list of `downloads`.
	public init(_ downloads: Downloads) { self.downloads = downloads }

	/// The list in a navigation stack of its own.
	public var body: some View {
		NavigationStack {
			List {
				ForEach(downloads.items) { download in
					if case .finished(let size) = download.state, let file = download.file {
						FileRow(file: file, size: size, open: { preview = file }, remove: { downloads.remove(file) })
					} else {
						RunningRow(download: download)
							.swipeActions {
								if !download.isRunning {
									Button(role: .destructive) {
										downloads.remove(download)
									} label: {
										Label {
											Text("Remove", bundle: .module)
										} icon: {
											Image(systemName: "trash")
										}
									}
								}
							}
					}
				}
				ForEach(downloads.earlier, id: \.self) { file in
					FileRow(file: file, size: nil, open: { preview = file }, remove: { downloads.remove(file) })
				}
			}
			.overlay {
				if downloads.isEmpty {
					ContentUnavailableView {
						Label {
							Text("No Downloads", bundle: .module)
						} icon: {
							Image(systemName: "arrow.down.circle")
						}
					} description: {
						Text("Files you download from a Pi are kept here and in the Files app.", bundle: .module)
					}
				}
			}
			.navigationTitle(Text("Downloads", bundle: .module))
			.navigationBarTitleDisplayMode(.inline)
			.toolbar { ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() } } }
			.quickLookPreview($preview)
		}
	}
}

private struct FileRow: View {
	let file: URL
	let size: Int64?
	let open: () -> Void
	let remove: () -> Void

	var body: some View {
		Button(action: open) {
			HStack(spacing: 12) {
				Image(systemName: "doc").foregroundStyle(.secondary).frame(width: 28)
				VStack(alignment: .leading, spacing: 2) {
					Text(verbatim: file.lastPathComponent).lineLimit(1).truncationMode(.middle)
					if let size = size ?? Self.size(of: file) {
						Text(size, format: .byteCount(style: .file)).font(.caption).foregroundStyle(.secondary)
					}
				}
			}
			.contentShape(.rect)
		}
		.buttonStyle(.plain)
		.contextMenu {
			ShareLink(item: file)
			Button(role: .destructive, action: remove) {
				Label {
					Text("Delete", bundle: .module)
				} icon: {
					Image(systemName: "trash")
				}
			}
		}
		.swipeActions {
			Button(role: .destructive, action: remove) {
				Label {
					Text("Delete", bundle: .module)
				} icon: {
					Image(systemName: "trash")
				}
			}
			ShareLink(item: file)
		}
	}

	private static func size(of file: URL) -> Int64? {
		(try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize).flatMap { $0 }.map(Int64.init)
	}
}

private struct RunningRow: View {
	let download: Download

	var body: some View {
		HStack(spacing: 12) {
			Image(systemName: "arrow.down.circle").foregroundStyle(.secondary).frame(width: 28)
			VStack(alignment: .leading, spacing: 4) {
				Text(verbatim: download.name).lineLimit(1).truncationMode(.middle)
				switch download.state {
				case .running(let received, let expected?):
					ProgressView(value: Double(min(received, expected)), total: Double(max(expected, 1)))
				case .running(let received, nil):
					Text(received, format: .byteCount(style: .file)).font(.caption).foregroundStyle(.secondary)
				case .failed: Text("Failed", bundle: .module).font(.caption).foregroundStyle(.red)
				case .stopped: Text("Stopped", bundle: .module).font(.caption).foregroundStyle(.secondary)
				case .finished: EmptyView()
				}
			}
			if download.isRunning {
				Button {
					download.stop()
				} label: {
					Label {
						Text("Stop", bundle: .module)
					} icon: {
						Image(systemName: "xmark.circle.fill")
					}
					.labelStyle(.iconOnly)
				}
				.buttonStyle(.plain)
				.foregroundStyle(.secondary)
			}
		}
	}
}
