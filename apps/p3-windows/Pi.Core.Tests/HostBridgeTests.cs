// The app's side of the host bridge (HostBridge.cs), beyond the shared conformance cases (ConformanceTests): the page's
// messages are taken from the Pi's origin only (no `about:` page, other site, port or scheme, nothing while signed in
// to no Pi), and read as JavaScript reads them (a number written as `3.0` or `1e2` is an integer, a version `1.0` the
// bridge's, a hello's other version any safe integer, negative too, and none past 2^53 - 1; a text's length in UTF-16
// units, a lone surrogate one unit and a character beyond the BMP two; a pointer's box closed and bounded); what is no
// object, no JSON, nested past the reader's depth or of an unknown kind is ignored, a known kind that does not fit
// reported; the app's hello, values and pointer go, with their numbers, only to a document on the Pi's origin,
// dispatched as `pi-host`, with the bridge's fields in its order and nothing set on `window`.
using System.Text.Json;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class HostBridgeTests
{
	static readonly Uri Pi = new("http://127.0.0.1:8789");

	static PageReading Take(PageMessage message) => new PageReading.Take(message);

	[TestMethod]
	public void TakesMessagesFromThePisOriginOnly()
	{
		const string ready = """{"kind":"ready","version":1,"sequence":4}""";
		var taken = Take(new PageMessage.Ready(4));
		Assert.AreEqual(taken, PageReading.Admit("http://127.0.0.1:8789/stand-in.html", ready, Pi));
		Assert.AreEqual(taken, PageReading.Admit("HTTP://127.0.0.1:8789", ready, Pi));
		// An `about:` page the window let load, another site, another port, another scheme: nothing (Opus, review round
		// 1: removing the check survived every test).
		foreach (var source in new[]
		{
			"about:blank", "http://127.0.0.2:8789/", "http://127.0.0.1:8790/", "https://127.0.0.1:8789/", "",
			"not an address",
		})
			Assert.IsInstanceOfType<PageReading.Ignore>(PageReading.Admit(source, ready, Pi), source);
		Assert.IsInstanceOfType<PageReading.Ignore>(
			PageReading.Admit("http://127.0.0.1:8789/", ready, null), "signed in to no Pi");
		// Also a hello in another version, which would cover the page.
		Assert.IsInstanceOfType<PageReading.Ignore>(
			PageReading.Admit("about:blank", """{"kind":"hello","version":2}""", Pi));
	}

	[TestMethod]
	public void ReadsNumbersAsJavaScriptDoes()
	{
		Assert.AreEqual(
			Take(new PageMessage.Ready(3)), PageReading.Parse("""{"kind":"ready","version":1,"sequence":3.0}"""));
		Assert.AreEqual(
			Take(new PageMessage.Ready(100)), PageReading.Parse("""{"kind":"ready","version":1,"sequence":1e2}"""));
		Assert.AreEqual(Take(new PageMessage.Bye()), PageReading.Parse("""{"kind":"bye","version":1.0}"""));
		Assert.AreEqual(new PageReading.Foreign(-3), PageReading.Parse("""{"kind":"hello","version":-3}"""));
		Assert.AreEqual(
			new PageReading.Foreign(PageReading.MaxSequence),
			PageReading.Parse("""{"kind":"hello","version":9007199254740991}"""));
		foreach (var json in new[]
		{
			"""{"kind":"hello","version":9007199254740992}""",
			"""{"kind":"hello","version":1.5}""",
			"""{"kind":"hello","version":1e400}""",
			"""{"kind":"ready","version":1e400,"sequence":1}""",
		})
			Assert.IsInstanceOfType<PageReading.Ignore>(PageReading.Parse(json), json);
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse("""{"kind":"ready","version":1,"sequence":1e400}"""), "past a double: no number");
	}

	[TestMethod]
	public void ReadsTheLengthOfATextInUtf16Units()
	{
		string Route(string key, string title) =>
			$$"""{"kind":"route","version":1,"key":"{{key}}","title":"{{title}}","entry":"replace"}""";
		var route = Take(new PageMessage.Route());
		// A lone surrogate, which .NET refuses to decode, is one unit, as in JavaScript.
		Assert.AreEqual(route, PageReading.Parse(Route("/", string.Concat(Enumerable.Repeat("\\ud800", 256)))));
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse(Route("/", string.Concat(Enumerable.Repeat("\\ud800", 257)))));
		// A character beyond the BMP is two, written as it is or escaped.
		Assert.AreEqual(route, PageReading.Parse(Route("/", string.Concat(Enumerable.Repeat("😀", 128)))));
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse(Route("/", string.Concat(Enumerable.Repeat("😀", 128)) + "x")));
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse(Route("/", string.Concat(Enumerable.Repeat("\\ud83d\\ude00", 128)) + "x")));
		// Other escapes are one unit each.
		Assert.AreEqual(route, PageReading.Parse(Route("/", string.Concat(Enumerable.Repeat("\\\"\\n", 128)))));
		Assert.AreEqual(route, PageReading.Parse(Route("/" + new string('x', 2_047), "")));
		Assert.IsInstanceOfType<PageReading.Report>(PageReading.Parse(Route("/" + new string('x', 2_048), "")));
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse("""{"kind":"route","version":1,"key":1,"title":"","entry":"push"}"""));
	}

	[TestMethod]
	public void ATextWithALoneSurrogateIsNoneOfTheBridgesWords()
	{
		// .NET refuses to decode it, where JavaScript keeps it: no kind the spec names, no appearance, no entry.
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse("""{"kind":"hello","version":1,"appearance":"\ud800"}"""));
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse("""{"kind":"route","version":1,"key":"/","title":"","entry":"\ud800"}"""));
		Assert.IsInstanceOfType<PageReading.Ignore>(PageReading.Parse("""{"kind":"\ud800","version":1}"""));
		// Escaped as JavaScript may write them, the words are the bridge's.
		Assert.AreEqual(
			Take(new PageMessage.Hello(Appearance.Dark)),
			PageReading.Parse("""{"kind":"hell\u006f","version":1,"appearance":"d\u0061rk"}"""));
	}

	[TestMethod]
	public void ReadsThePointersAnswer()
	{
		const string box = """{"x":80,"y":4,"width":32.5,"height":32}""";
		Assert.AreEqual(
			Take(new PageMessage.Pointer(2, 9, new CssRect(80, 4, 32.5, 32))),
			PageReading.Parse($$"""{"kind":"pointer","version":1,"sequence":2,"ask":9,"control":{{box}}}"""));
		foreach (var control in new[]
		{
			"""{"x":80,"y":4,"width":32,"height":32,"z":1}""",
			"""{"x":80,"y":4,"width":32}""",
			"""{"x":80,"y":4,"width":100001,"height":32}""",
			"""{"x":"80","y":4,"width":32,"height":32}""",
			"[]",
			"true",
		})
			Assert.IsInstanceOfType<PageReading.Report>(
				PageReading.Parse($$"""{"kind":"pointer","version":1,"sequence":2,"ask":9,"control":{{control}}}"""),
				control);
	}

	[TestMethod]
	public void IgnoresWhatIsNoMessageOfThisVersion()
	{
		string deep = new string('[', 100) + new string(']', 100);
		foreach (var json in new[]
		{
			"", "not json", "\"ready\"", "null", "[]", deep, """{"kind":"bye"}""", """{"kind":1,"version":1}""",
			"""{"version":1}""", """{"kind":"\ud800","version":1}""",
			$$"""{"kind":"hello","version":1,"appearance":"system","more":{{deep}}}""",
		})
			Assert.IsInstanceOfType<PageReading.Ignore>(PageReading.Parse(json), json);
	}

	[TestMethod]
	public void TheHelloGoesWithItsNumberValuesAndCapabilityToADocumentOnThePisOriginOnly()
	{
		var areas = SafeAreas.Measure(1100, new CaptionBar(48, 0, 138));
		var (guard, detail) = Split(HostBridge.Hello(areas, 12, Pi));
		Assert.AreEqual("""if (location.origin === "http://127.0.0.1:8789")""", guard);
		var root = detail.RootElement;
		CollectionAssert.AreEqual(
			new[] { "kind", "version", "sequence", "values", "capabilities" }, Names(root));
		Assert.AreEqual("hello", root.GetProperty("kind").GetString());
		Assert.AreEqual(1, root.GetProperty("version").GetInt32());
		Assert.AreEqual(12, root.GetProperty("sequence").GetInt64());
		Assert.AreEqual(Json(areas), root.GetProperty("values").GetRawText());
		CollectionAssert.AreEqual(
			new[] { "pointer" }, root.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToArray());
		// location.origin leaves out a default port.
		Assert.AreEqual(
			"""if (location.origin === "https://pi-stand-in.example")""",
			Split(HostBridge.Hello(areas, 1, new Uri("https://pi-stand-in.example:443/"))).Guard);
	}

	[TestMethod]
	public void AChangeIsTheValuesWithTheirNumber()
	{
		var areas = SafeAreas.Measure(1100, null);
		var (guard, detail) = Split(HostBridge.Values(areas, 13, Pi));
		Assert.AreEqual("""if (location.origin === "http://127.0.0.1:8789")""", guard);
		var root = detail.RootElement;
		CollectionAssert.AreEqual(new[] { "kind", "version", "sequence", "values" }, Names(root));
		Assert.AreEqual("values", root.GetProperty("kind").GetString());
		Assert.AreEqual(13, root.GetProperty("sequence").GetInt64());
		Assert.AreEqual(Json(areas), root.GetProperty("values").GetRawText());
	}

	[TestMethod]
	public void ThePointerGoesWithItsNumberAtAPointOrNone()
	{
		var at = Split(HostBridge.Pointer(5, new CssPoint(12.5, 20), Pi)).Detail.RootElement;
		CollectionAssert.AreEqual(new[] { "kind", "version", "ask", "at" }, Names(at));
		Assert.AreEqual("pointer", at.GetProperty("kind").GetString());
		Assert.AreEqual(5, at.GetProperty("ask").GetInt64());
		Assert.AreEqual("""{"x":12.5,"y":20}""", at.GetProperty("at").GetRawText());
		var gone = Split(HostBridge.Pointer(6, null, Pi)).Detail.RootElement;
		Assert.AreEqual(JsonValueKind.Null, gone.GetProperty("at").ValueKind);
	}

	/// <summary>
	/// The script's guard and its message: the script is the guard, then the dispatch of <c>pi-host</c> with the
	/// message as its detail, and nothing else.
	/// </summary>
	static (string Guard, JsonDocument Detail) Split(string script)
	{
		const string dispatch = " dispatchEvent(new CustomEvent(\"pi-host\", { detail: ";
		int at = script.IndexOf(dispatch, StringComparison.Ordinal);
		Assert.IsTrue(at > 0 && script.EndsWith(" }));", StringComparison.Ordinal), script);
		StringAssert.DoesNotMatch(script, new System.Text.RegularExpressions.Regex("piHost"), "nothing set on window");
		string detail = script[(at + dispatch.Length)..^" }));".Length];
		return (script[..at], JsonDocument.Parse(detail));
	}

	/// <summary>The values as the bridge writes them.</summary>
	static string Json(SafeAreas areas)
	{
		var buffer = new MemoryStream();
		using (var json = new Utf8JsonWriter(buffer)) areas.WriteTo(json);
		return System.Text.Encoding.UTF8.GetString(buffer.ToArray());
	}

	static string[] Names(JsonElement element) => element.EnumerateObject().Select(property => property.Name).ToArray();
}
