// WebKit's real downloads for the tests of the app's downloads (Downloads.swift): started by a web view of the test's
// own (`startDownload`) and given to the list as the app's taker gives them (`Downloads.Taker`).

import Foundation
import WebKit

@testable import PiKit

extension Downloads {
	/// Starts WebKit's download of `url` in `view` and takes it as the app's taker does: in WebKit's call, before WebKit
	/// asks where it goes.
	func started(_ url: URL, in view: WKWebView) async {
		await withCheckedContinuation { (started: CheckedContinuation<Void, Never>) in
			view.startDownload(using: URLRequest(url: url)) { download in
				self.take(download)
				started.resume()
			}
		}
	}
}
