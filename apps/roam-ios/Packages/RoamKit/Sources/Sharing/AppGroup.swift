import Foundation
import OSLog

/// The app group the app and its share extension are in.
public enum AppGroup {
	/// The group's id from the Info.plist (`RoamAppGroup`).
	public static let id = Bundle.main.object(forInfoDictionaryKey: "RoamAppGroup") as? String ?? ""

	/// The group's folder.
	///
	/// A process without the group, such as a package test, gets a folder of its own.
	public static let folder: URL = {
		if !id.isEmpty, let shared = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id) {
			return shared
		}
		Logger.sharing.error("no shared folder for the app group")
		return URL.applicationSupportDirectory.appending(path: "Group")
	}()

	static func read<Value: Decodable>(_ type: Value.Type, from name: String, in folder: URL = folder) -> Value? {
		guard let data = try? Data(contentsOf: folder.appending(path: name)) else { return nil }
		return try? JSONDecoder().decode(type, from: data)
	}

	static func write(_ value: some Encodable, to name: String, in folder: URL = folder) {
		do {
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
			try JSONEncoder().encode(value).write(to: folder.appending(path: name), options: .atomic)
		} catch {
			Logger.sharing.error("\(name, privacy: .public) was not written: \(error, privacy: .private)")
		}
	}
}

extension Logger {
	static let sharing = Logger(subsystem: Bundle.main.bundleIdentifier ?? "pi-roam", category: "sharing")
}
