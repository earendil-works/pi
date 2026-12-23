import Foundation

/// A stand-in Pi, served by the test runner.
///
/// Its page runs the host bridge's own fixture (`apps/roam/plugins/host-bridge/spec/fixture/stand-in.js`), which the
/// project copies into the test bundle. Pi Roam's own pages have no test here.
final class StandInPi: Sendable {
	/// The Pi that most tests use.
	///
	/// Its port stays the same over all runs, so that the app adds no new Pi in each run.
	static let first = Result { try StandInPi(number: 0) }
	static let second = Result { try StandInPi(number: 1) }

	let origin: String
	private let server: Loopback

	var link: String { "\(origin)/_pi-roam/sign-in/link/#stand-in.synthetic-link" }

	private init(number: UInt16) throws {
		guard let script = Bundle(for: StandInPi.self).url(forResource: "stand-in", withExtension: "js") else {
			throw Loopback.Failure(description: "the bridge's fixture is not in the test bundle")
		}
		let bridge = try Data(contentsOf: script)
		let port = Self.ports + number
		server = try Loopback(port: port) { Self.answer($0, bridge: bridge) }
		origin = "http://127.0.0.1:\(port)"
	}

	/// The first of the two ports of this simulator.
	///
	/// Simulators share the Mac's 127.0.0.1, and several may run tests at once.
	private static var ports: UInt16 {
		let simulator = ProcessInfo.processInfo.environment["SIMULATOR_UDID"] ?? ""
		let number = simulator.utf8.reduce(UInt32(7)) { ($0 &* 31 &+ UInt32($1)) % 10_000 }
		return 20_000 + UInt16(number) * 2
	}

	private static let signIn = "stand-in-sign-in"

	private static func answer(_ request: Loopback.Request, bridge: Data) -> Loopback.Answer {
		if request.method == "POST" {
			return Loopback.Answer(
				type: "application/json", body: Data(#"{"token":"\#(signIn)","open":"/"}"#.utf8))
		}
		switch request.path {
		case "/_pi-roam/signed-in":
			let isSignedIn = request.headers["authorization"] == "Bearer \(signIn)"
			return Loopback.Answer(status: isSignedIn ? "200 OK" : "401 Unauthorized")
		case "/stand-in.js": return Loopback.Answer(type: "text/javascript; charset=utf-8", body: bridge)
		case "/file.txt":
			return Loopback.Answer(
				type: "text/plain", headers: ["Content-Disposition": #"attachment; filename="notes.txt""#],
				body: Data("notes of the stand-in\n".utf8))
		case "/report.pdf": return Loopback.Answer(type: "application/pdf", body: Data(pdf.utf8))
		case "/silent":
			return Loopback.Answer(
				body: Data("<!doctype html><title>Silent</title><p>A page without a bridge".utf8))
		default: return Loopback.Answer(body: Data(page.utf8))
		}
	}

	private static let pdf = """
		%PDF-1.1
		1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
		2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
		3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>endobj
		4 0 obj<</Length 41>>stream
		BT /F 24 Tf 40 100 Td (Stand-in PDF) Tj ET
		endstream endobj
		5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
		trailer<</Root 1 0 R>>
		"""

	/// The page, laid out by the bridge's values, as Pi Roam's is.
	///
	/// Each line that it writes ends with a `;`, so that a test can wait for the whole line.
	private static let page = #"""
		<!doctype html>
		<html lang="en">
		<meta charset="utf-8">
		<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
		<title>Stand-in Pi</title>
		<style>
		:root { color-scheme: light dark; font: 15px system-ui; }
		html, body { margin: 0; height: 100%; overflow: hidden; }
		body { display: flex; flex-direction: column; box-sizing: border-box; padding-top: var(--safe-area-inset-top, 0px); }
		.bar {
			position: fixed; top: var(--titlebar-area-y, 0px); left: var(--titlebar-area-x, 0px);
			width: var(--titlebar-area-width, 100%); height: var(--titlebar-area-height, 44px);
			display: flex; align-items: center; gap: 8px; box-sizing: border-box; padding-left: 8px;
		}
		#page { flex: 1; overflow: auto; padding: 0 12px; }
		#acts { display: flex; flex-wrap: wrap; gap: 8px; }
		button, a { font: inherit; padding: 6px 8px; }
		pre { white-space: pre-wrap; font-size: 11px; }
		footer { padding: 8px 12px calc(8px + var(--safe-area-inset-bottom, 0px)); }
		textarea { box-sizing: border-box; width: 100%; font: 16px system-ui; }
		#env { padding-top: env(safe-area-inset-top); }
		</style>
		<div id="page">
			<div id="acts"></div>
			<p>
				<a href="/file.txt" download>Download</a><a href="/report.pdf">PDF</a>
				<a href="https://example.com/">Elsewhere</a>
			</p>
			<p><input type="file" id="file" multiple aria-label="Choose"></p>
			<pre id="told"></pre>
			<div id="env"></div>
			<div id="root"></div>
		</div>
		<footer><textarea id="field" rows="1" aria-label="Composer"></textarea></footer>
		<script src="/stand-in.js"></script>
		<script>
		// What the page was told, a line each.
		const told = {};
		function tell(name, text) {
			told[name] = text;
			document.getElementById("told").textContent =
				Object.entries(told).map(([name, text]) => `${name}: ${text};`).join("\n");
		}
		const tellRoute = () => tell("route", location.pathname + location.search);
		const tellSize = () => tell(
			"size",
			`env ${getComputedStyle(document.getElementById("env")).paddingTop} scroll ${scrollY}`,
		);
		tell("pi", location.origin);
		// How often this window loaded the page.
		sessionStorage.loads = Number(sessionStorage.loads ?? 0) + 1;
		tell("load", sessionStorage.loads);
		tellRoute();
		tellSize();
		navigation.addEventListener("currententrychange", tellRoute);
		addEventListener("popstate", tellRoute);
		visualViewport.addEventListener("resize", tellSize);
		addEventListener("scroll", tellSize);
		addEventListener("pi-host", ({ detail }) => {
			if (detail.kind === "hello") tell("capabilities", detail.capabilities.join(" "));
		});

		// The device is the bridge's, as a plugin has it; a page in a browser has none.
		const device = window.__device;
		const acts = {
			Alert: () => alert("An alert of the page"),
			Confirm: () => tell("answer", confirm("Go on?")),
			Prompt: () => tell("answer", prompt("Your name?", "Ada")),
			Push: () => history.pushState(null, "", `/deep/${history.length}`),
			Blob: () => {
				const link = document.createElement("a");
				link.href = URL.createObjectURL(new Blob(["made in the page"], { type: "text/plain" }));
				link.download = "made.txt";
				link.click();
			},
			Share: () => device?.share({ title: "A session", url: "https://pi.example/at/w/1" }),
			"Share text": () => device?.share({ text: "Shared words" }),
			Leave: () => { location.href = "https://example.com/"; },
			Silent: () => { location.href = "/silent"; },
		};
		for (const [name, act] of Object.entries(acts)) {
			const button = document.createElement("button");
			button.textContent = name;
			button.onclick = act;
			document.getElementById("acts").append(button);
		}

		// The row's keys and the keyboard's letters, in the order they came.
		const order = [];
		function came(what) {
			order.push(what);
			tell("order", order.join(" "));
		}
		document.getElementById("field").onbeforeinput = ({ data }) => came(data?.toLowerCase());
		device?.keyRow({
			within: document.querySelector("footer"),
			keys: [
				{ id: "esc", label: "Esc" },
				{ id: "ctrl", label: "Ctrl", pressed: true },
				{ id: "left", label: "Left", symbol: "arrow.left", repeats: true },
				{ id: "slow", label: "Slow", repeats: true },
			],
			onKey: (id) => {
				came(id);
				// Busy, as a page that draws a long answer: held, the key repeats faster than this.
				if (id === "slow") for (const end = performance.now() + 250; performance.now() < end; );
			},
		});

		// What the app hands over, for a composer.
		device?.subscribe(() => {
			const shared = device.shared();
			if (shared === undefined) return;
			tell("shared", [shared.text, ...shared.files.map(({ name }) => name)].join(" "));
			shared.taken();
		});
		</script>
		"""#
}
