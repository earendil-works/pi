// The app's side of the host bridge (HostBridge.cs): the page's messages are taken from the Pi's origin only (no
// `about:` page, other site, port or scheme, nothing while signed in to no Pi), and read as the bridge has them, the
// version first (a hello in any other 64-bit integer version, whatever else it holds: the window decides what
// another version means; ready and controls only in the app's version, where every object is closed; numbers of
// values from 0 to 2^53 - 1), and anything else (not JSON, no version or one that is no integer, a string JSON
// cannot decode, an unknown kind or one that is no string, in either version, a number of values that is no integer,
// negative or beyond 2^53 - 1, a length that is no number, negative, unbounded or beyond a double, a Bool, too many
// controls, a field missing or one the bridge does not name) is dropped; the first values, numbered 0 and with the
// version around them, go only to the top-level document on the Pi's origin that no message reached first; a change
// (`safe-areas`) and the ask after a commit (`show`) go, with their number, only to a document on it, set
// `window.piHost` only when their number is newer than the one there, and are dispatched all the same (a late `show`
// is answered).
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class HostBridgeTests
{
	static readonly Uri Pi = new("http://127.0.0.1:8789");

	[TestMethod]
	public void TakesMessagesFromThePisOriginOnly()
	{
		const string ready = """{"kind":"ready","version":1,"sequence":4}""";
		Assert.AreEqual(new PageMessage.Ready(4), PageMessage.Admit("http://127.0.0.1:8789/index.html", ready, Pi));
		Assert.AreEqual(new PageMessage.Ready(4), PageMessage.Admit("HTTP://127.0.0.1:8789", ready, Pi));
		// An `about:` page the window let load, another site, another port, another scheme: nothing (Opus, review round
		// 1: removing the check survived every test).
		foreach (var source in new[]
		{
			"about:blank", "http://127.0.0.2:8789/", "http://127.0.0.1:8790/", "https://127.0.0.1:8789/", "",
			"not an address",
		})
			Assert.IsNull(PageMessage.Admit(source, ready, Pi), source);
		Assert.IsNull(PageMessage.Admit("http://127.0.0.1:8789/", ready, null), "signed in to no Pi");
		Assert.IsNull(PageMessage.Admit("http://127.0.0.1:8789/", "not json", Pi), "parsed as the bridge has it");
	}

	[TestMethod]
	public void ReadsThePagesMessages()
	{
		Assert.AreEqual(new PageMessage.Hello(1), PageMessage.Parse("""{"kind":"hello","version":1}"""));
		Assert.AreEqual(new PageMessage.Hello(2), PageMessage.Parse("""{"version":2,"kind":"hello"}"""));
		// Beyond 32 bits: another version all the same, which covers the page (as the macOS app reads it).
		Assert.AreEqual(
			new PageMessage.Hello(2147483648), PageMessage.Parse("""{"kind":"hello","version":2147483648}"""));
		Assert.AreEqual(new PageMessage.Ready(0), PageMessage.Parse("""{"kind":"ready","version":1,"sequence":0}"""));
		Assert.AreEqual(
			new PageMessage.Ready(PageMessage.MaxSequence),
			PageMessage.Parse("""{"sequence":9007199254740991,"kind":"ready","version":1}"""));
		// A hello in another version, whatever else it holds (its shape is that version's): it covers the page.
		Assert.AreEqual(
			new PageMessage.Hello(2), PageMessage.Parse("""{"kind":"hello","version":2,"build":"later"}"""));
		var controls = (PageMessage.Controls)PageMessage.Parse(
			"""{"kind":"controls","version":1,"sequence":7,"controls":[{"x":1000,"y":4,"width":120.5,"height":24}]}""")!;
		Assert.AreEqual(7, controls.Sequence);
		CollectionAssert.AreEqual(new[] { new CssRect(1000, 4, 120.5, 24) }, controls.Rects.ToArray());
		var none = (PageMessage.Controls)PageMessage.Parse(
			"""{"controls":[],"sequence":0,"version":1,"kind":"controls"}""")!;
		CollectionAssert.AreEqual(Array.Empty<CssRect>(), none.Rects.ToArray());
		var most = string.Join(",", Enumerable.Repeat("""{"x":1,"y":2,"width":3,"height":4}""", PageMessage.MaxControls));
		Assert.IsInstanceOfType<PageMessage.Controls>(
			PageMessage.Parse($$"""{"kind":"controls","version":1,"sequence":1,"controls":[{{most}}]}"""));
	}

	[TestMethod]
	public void DropsAnythingElse()
	{
		const string rect = """{"x":1,"y":2,"width":3,"height":4}""";
		var tooMany = string.Join(",", Enumerable.Repeat(rect, PageMessage.MaxControls + 1));
		string[] dropped =
		[
			"",
			"not json",
			"\"ready\"",
			"null",
			// No version, or an unknown kind, a kind that is no string or one JSON cannot decode, in either version
			// (Fable, Astra, review of the envelope: these lacked a version and stopped before the kind).
			"""{"kind":"rendered"}""",
			"""{"kind":"rendered","version":1}""",
			"""{"kind":"navigate","version":2}""",
			"""{"kind":1,"version":1}""",
			"""{"kind":1,"version":2}""",
			"""{"kind":"\ud800","version":1}""",
			"""{"kind":"\ud800","version":2}""",
			"""{"kind":"hello"}""",
			"""{"kind":"hello","version":"1"}""",
			"""{"kind":"hello","version":1.5}""",
			"""{"kind":"hello","version":1,"extra":true}""",
			// A ready or controls in another version count for nothing, also in its own shape.
			"""{"kind":"ready","version":2,"sequence":1}""",
			"""{"kind":"ready","version":2,"sequence":"anything"}""",
			"""{"kind":"controls","version":2,"sequence":1,"controls":[]}""",
			// Controls without a version (the shape before the envelope).
			"""{"kind":"controls","sequence":1,"controls":[]}""",
			// A ready without its version or number, or with one that is none.
			"""{"kind":"ready"}""",
			"""{"kind":"ready","version":1}""",
			"""{"kind":"ready","sequence":1}""",
			"""{"kind":"ready","version":"1","sequence":1}""",
			"""{"kind":"ready","version":1,"sequence":"1"}""",
			"""{"kind":"ready","version":1,"sequence":1.5}""",
			"""{"kind":"ready","version":1,"sequence":-1}""",
			"""{"kind":"ready","version":1,"sequence":9007199254740992}""",
			"""{"kind":"ready","version":1,"sequence":1e400}""",
			"""{"kind":"ready","version":1,"sequence":true}""",
			"""{"kind":"ready","version":1,"sequence":null}""",
			"""{"kind":"controls"}""",
			"""{"kind":"controls","version":1,"controls":[]}""",
			"""{"kind":"controls","version":1,"sequence":-1,"controls":[]}""",
			"""{"kind":"controls","version":1,"sequence":9007199254740992,"controls":[]}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":{}}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[{"x":"1","y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[{"x":-1,"y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[{"x":1,"y":2,"width":1e9,"height":4}]}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[{"x":1e400,"y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[{"x":1,"y":2,"width":3,"height":true}]}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[{"x":1,"width":3,"height":4}]}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[null]}""",
			$$"""{"kind":"controls","version":1,"sequence":1,"controls":[{{tooMany}}]}""",
			// Closed objects, as the bridge's: no field it does not name.
			"""{"kind":"ready","version":1,"sequence":1,"extra":true}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[],"extra":true}""",
			"""{"kind":"controls","version":1,"sequence":1,"controls":[{"x":1,"y":2,"width":3,"height":4,"z":1}]}""",
		];
		foreach (var json in dropped) Assert.IsNull(PageMessage.Parse(json), json);
	}

	[TestMethod]
	public void TheFirstValuesGoOnlyToTheTopLevelDocumentOnThePisOriginThatNoMessageReachedFirst()
	{
		var areas = SafeAreas.Measure(1100, new CaptionBar(48, 0, 138));
		var expected = $$"""if (window === window.top && location.origin === "http://127.0.0.1:8789" && """ +
			"""window.piHost === undefined) """ +
			$$"""window.piHost = { version: 1, sequence: 0, safeAreas: {{areas.ToJson()}} };""";
		Assert.AreEqual(expected, HostBridge.FirstValues(areas, Pi));
		// location.origin leaves out a default port.
		StringAssert.Contains(
			HostBridge.FirstValues(areas, new Uri("https://pi-stand-in.example:443/")),
			"=== \"https://pi-stand-in.example\" &&");
	}

	[TestMethod]
	public void AChangeAndAShowGoOnlyToADocumentOnThePisOriginSetPiHostWhenNewerAndAreDispatchedAllTheSame()
	{
		var areas = SafeAreas.Measure(1100, null);
		foreach (var (script, kind) in new[]
		{
			(HostBridge.Change(areas, 12, Pi), "safe-areas"),
			(HostBridge.Show(areas, 12, Pi), "show"),
		})
		{
			// The whole script: the dispatch follows the guarded assignment unconditionally (Astra, review of show).
			var expected = $$"""
				(() => {
					if (location.origin !== "http://127.0.0.1:8789") return;
					const kind = "{{kind}}";
					const version = 1;
					const sequence = 12;
					const safeAreas = {{areas.ToJson()}};
					const newer = !(window.piHost && window.piHost.sequence >= sequence);
					if (newer) window.piHost = { version, sequence, safeAreas };
					dispatchEvent(new CustomEvent("pi-host", { detail: { kind, version, sequence, safeAreas } }));
				})();
				""";
			Assert.AreEqual(expected, script, kind);
		}
	}
}
