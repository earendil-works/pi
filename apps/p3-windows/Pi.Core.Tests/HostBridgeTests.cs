// The app's side of the host bridge (HostBridge.cs): the page's messages are read as the bridge has them (hello and
// ready with any 64-bit integer version: the window decides what another version means; numbers of values from 0 to
// 2^53 - 1), and anything else (not JSON, a string JSON cannot decode, an unknown kind, a version that is no integer, a
// number of values that is no integer, negative or beyond 2^53 - 1, a length that is no number, negative, unbounded or
// beyond a double, a Bool, too many controls, a field missing or one the bridge does not name) is dropped; the first
// values, numbered 0, go only to the top-level document on the Pi's origin that no change reached first, and a change,
// with its number, only to a document on it that has no newer values.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class HostBridgeTests
{
	static readonly Uri Pi = new("http://127.0.0.1:8789");

	[TestMethod]
	public void ReadsThePagesMessages()
	{
		Assert.AreEqual(new PageMessage.Hello(1), PageMessage.Parse("""{"kind":"hello","version":1}"""));
		Assert.AreEqual(new PageMessage.Hello(2), PageMessage.Parse("""{"version":2,"kind":"hello"}"""));
		// Beyond 32 bits: another version all the same, which covers the page (as the macOS app reads it).
		Assert.AreEqual(
			new PageMessage.Hello(2147483648), PageMessage.Parse("""{"kind":"hello","version":2147483648}"""));
		Assert.AreEqual(new PageMessage.Ready(1, 0), PageMessage.Parse("""{"kind":"ready","version":1,"sequence":0}"""));
		Assert.AreEqual(
			new PageMessage.Ready(2, PageMessage.MaxSequence),
			PageMessage.Parse("""{"sequence":9007199254740991,"kind":"ready","version":2}"""));
		var controls = (PageMessage.Controls)PageMessage.Parse(
			"""{"kind":"controls","sequence":7,"controls":[{"x":1000,"y":4,"width":120.5,"height":24}]}""")!;
		Assert.AreEqual(7, controls.Sequence);
		CollectionAssert.AreEqual(new[] { new Rect(1000, 4, 120.5, 24) }, controls.Rects.ToArray());
		var none = (PageMessage.Controls)PageMessage.Parse("""{"controls":[],"sequence":0,"kind":"controls"}""")!;
		CollectionAssert.AreEqual(Array.Empty<Rect>(), none.Rects.ToArray());
		var most = string.Join(",", Enumerable.Repeat("""{"x":1,"y":2,"width":3,"height":4}""", PageMessage.MaxControls));
		Assert.IsInstanceOfType<PageMessage.Controls>(
			PageMessage.Parse($$"""{"kind":"controls","sequence":1,"controls":[{{most}}]}"""));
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
			"""{"kind":"rendered"}""",
			"null",
			"""{"kind":"navigate"}""",
			"""{"kind":1}""",
			"""{"kind":"\ud800"}""",
			"""{"kind":"hello"}""",
			"""{"kind":"hello","version":"1"}""",
			"""{"kind":"hello","version":1.5}""",
			"""{"kind":"hello","version":1,"extra":true}""",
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
			"""{"kind":"controls","controls":[]}""",
			"""{"kind":"controls","sequence":-1,"controls":[]}""",
			"""{"kind":"controls","sequence":9007199254740992,"controls":[]}""",
			"""{"kind":"controls","sequence":1,"controls":{}}""",
			"""{"kind":"controls","sequence":1,"controls":[{"x":"1","y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","sequence":1,"controls":[{"x":-1,"y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","sequence":1,"controls":[{"x":1,"y":2,"width":1e9,"height":4}]}""",
			"""{"kind":"controls","sequence":1,"controls":[{"x":1e400,"y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","sequence":1,"controls":[{"x":1,"y":2,"width":3,"height":true}]}""",
			"""{"kind":"controls","sequence":1,"controls":[{"x":1,"width":3,"height":4}]}""",
			"""{"kind":"controls","sequence":1,"controls":[null]}""",
			$$"""{"kind":"controls","sequence":1,"controls":[{{tooMany}}]}""",
			// Closed objects, as the bridge's: no field it does not name.
			"""{"kind":"ready","version":1,"sequence":1,"extra":true}""",
			"""{"kind":"controls","sequence":1,"controls":[],"extra":true}""",
			"""{"kind":"controls","sequence":1,"controls":[{"x":1,"y":2,"width":3,"height":4,"z":1}]}""",
		];
		foreach (var json in dropped) Assert.IsNull(PageMessage.Parse(json), json);
	}

	[TestMethod]
	public void TheFirstValuesGoOnlyToTheTopLevelDocumentOnThePisOriginThatNoChangeReachedFirst()
	{
		var areas = SafeAreas.Measure(1100, new CaptionBar(48, 0, 138));
		var expected = $$"""if (window === window.top && location.origin === "http://127.0.0.1:8789" && """ +
			"""window.piHost === undefined) """ +
			$$"""window.piHost = { safeAreas: {{areas.ToJson()}}, sequence: 0 };""";
		Assert.AreEqual(expected, HostBridge.FirstValues(areas, Pi));
		// location.origin leaves out a default port.
		StringAssert.Contains(
			HostBridge.FirstValues(areas, new Uri("https://pi-stand-in.example:443/")),
			"=== \"https://pi-stand-in.example\" &&");
	}

	[TestMethod]
	public void AChangeGoesOnlyToADocumentOnThePisOriginWithoutNewerValuesAndKeepsPiHostCurrent()
	{
		var areas = SafeAreas.Measure(1100, null);
		var change = HostBridge.Change(areas, 12, Pi);
		StringAssert.Contains(change, "if (location.origin !== \"http://127.0.0.1:8789\") return;");
		StringAssert.Contains(change, "const sequence = 12;");
		StringAssert.Contains(change, "if (window.piHost && window.piHost.sequence >= sequence) return;");
		StringAssert.Contains(change, $"const safeAreas = {areas.ToJson()};");
		StringAssert.Contains(change, "window.piHost = { safeAreas, sequence };");
		StringAssert.Contains(
			change,
			"""dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "safe-areas", sequence, safeAreas } }));""");
	}
}
