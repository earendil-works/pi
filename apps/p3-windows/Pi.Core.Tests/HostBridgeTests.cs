// The app's side of the host bridge (HostBridge.cs): the page's messages are read as the bridge has them (hello with
// any integer version: the cover decides what another version means), and anything else (not JSON, a string JSON cannot
// decode, an unknown kind, a version that is no integer, a length that is no number, negative, unbounded or beyond a
// double, a Bool, too many controls, a field the bridge does not name) is dropped; the first values go only to the
// top-level document on the Pi's origin, and a change only to a document on it.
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
		Assert.AreEqual(new PageMessage.Ready(), PageMessage.Parse("""{"kind":"ready"}"""));
		CollectionAssert.AreEqual(
			new[] { new Rect(1000, 4, 120.5, 24) },
			Rects("""{"kind":"controls","controls":[{"x":1000,"y":4,"width":120.5,"height":24}]}"""));
		CollectionAssert.AreEqual(Array.Empty<Rect>(), Rects("""{"controls":[],"kind":"controls"}"""));
		var most = string.Join(",", Enumerable.Repeat("""{"x":1,"y":2,"width":3,"height":4}""", PageMessage.MaxControls));
		Assert.IsInstanceOfType<PageMessage.Controls>(
			PageMessage.Parse($$"""{"kind":"controls","controls":[{{most}}]}"""));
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
			"""{"kind":"controls"}""",
			"""{"kind":"controls","controls":{}}""",
			"""{"kind":"controls","controls":[{"x":"1","y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","controls":[{"x":-1,"y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","controls":[{"x":1,"y":2,"width":1e9,"height":4}]}""",
			"""{"kind":"controls","controls":[{"x":1e400,"y":2,"width":3,"height":4}]}""",
			"""{"kind":"controls","controls":[{"x":1,"y":2,"width":3,"height":true}]}""",
			"""{"kind":"controls","controls":[{"x":1,"width":3,"height":4}]}""",
			"""{"kind":"controls","controls":[null]}""",
			$$"""{"kind":"controls","controls":[{{tooMany}}]}""",
			// Closed objects, as the bridge's: no field it does not name.
			"""{"kind":"ready","extra":true}""",
			"""{"kind":"controls","controls":[],"extra":true}""",
			"""{"kind":"controls","controls":[{"x":1,"y":2,"width":3,"height":4,"z":1}]}""",
		];
		foreach (var json in dropped) Assert.IsNull(PageMessage.Parse(json), json);
	}

	[TestMethod]
	public void TheFirstValuesGoOnlyToTheTopLevelDocumentOnThePisOrigin()
	{
		var areas = SafeAreas.Measure(1100, new CaptionBar(48, 0, 138));
		var expected = $$"""if (window === window.top && location.origin === "http://127.0.0.1:8789") """ +
			$$"""window.piHost = { safeAreas: {{areas.ToJson()}} };""";
		Assert.AreEqual(expected, HostBridge.FirstValues(areas, Pi));
		// location.origin leaves out a default port.
		StringAssert.Contains(
			HostBridge.FirstValues(areas, new Uri("https://pi-stand-in.example:443/")),
			"=== \"https://pi-stand-in.example\")");
	}

	[TestMethod]
	public void AChangeGoesOnlyToADocumentOnThePisOriginAndKeepsPiHostCurrent()
	{
		var areas = SafeAreas.Measure(1100, null);
		var change = HostBridge.Change(areas, Pi);
		StringAssert.Contains(change, "if (location.origin !== \"http://127.0.0.1:8789\") return;");
		StringAssert.Contains(change, $"const safeAreas = {areas.ToJson()};");
		StringAssert.Contains(change, "window.piHost.safeAreas = safeAreas;");
		StringAssert.Contains(
			change, """dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "safe-areas", safeAreas } }));""");
	}

	static Rect[] Rects(string json) => [.. ((PageMessage.Controls)PageMessage.Parse(json)!).Rects];
}
