import Foundation

/// The Pi the app shows, as p4 names it.
enum PiChoice: Equatable {
	/// The default Pi: `p4` with no `--dir`.
	case defaultPi
	/// The Pi in a chosen data directory: `p4 --dir <path>`.
	case directory(URL)
}
