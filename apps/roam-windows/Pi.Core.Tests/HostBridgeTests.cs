// The app's side of the host bridge (HostBridge.cs), beyond the shared conformance cases (ConformanceTests): the page's
// messages are taken from the Pi's origin only (no `about:` page, other site, port or scheme, nothing while signed in
// to no Pi), and read as JavaScript reads them (a number written as `3.0` or `1e2` is an integer, a version `1.0` the
// bridge's, a hello's other version any safe integer, negative too, and none past 2^53 - 1; a text's length in code
// points, as the page's reader counts it, a lone surrogate one and a character beyond the BMP one; a pointer's box
// closed and bounded; a drag's files and a download's address read as the page wrote them, a text the app keeps with
// a lone surrogate reported); what is no object, no JSON or of an unknown kind is ignored, a message nested however
// deep read as any other, a known kind that does not fit reported; the app's hello, values and pointer go, with their
// numbers, only to a document on the Pi's origin, dispatched as `pi-host`, with the bridge's fields in its order, its
// capabilities without `fileDrag`, and nothing set on `window`.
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
	public void ReadsTheLengthOfATextInCodePointsAsThePagesReaderDoes()
	{
		string Route(string key, string title) =>
			$$"""{"kind":"route","version":1,"key":"{{key}}","title":"{{title}}","entry":"replace"}""";
		string Times(string text, int count) => string.Concat(Enumerable.Repeat(text, count));
		var route = Take(new PageMessage.Route());
		// A character beyond the BMP is one, written as it is or escaped (Astra, review of the migration, round 1: the
		// page's reader takes 128 of them and one more, which UTF-16 units refused).
		Assert.AreEqual(route, PageReading.Parse(Route("/", Times("😀", 128) + "x")));
		Assert.AreEqual(route, PageReading.Parse(Route("/", Times("😀", 256))));
		Assert.IsInstanceOfType<PageReading.Report>(PageReading.Parse(Route("/", Times("😀", 257))));
		Assert.AreEqual(route, PageReading.Parse(Route("/", Times("\\ud83d\\ude00", 256))));
		Assert.IsInstanceOfType<PageReading.Report>(PageReading.Parse(Route("/", Times("\\ud83d\\ude00", 257))));
		// A lone surrogate, which .NET refuses to decode, is one, as in the page's reader.
		Assert.AreEqual(route, PageReading.Parse(Route("/", Times("\\ud800", 256))));
		Assert.IsInstanceOfType<PageReading.Report>(PageReading.Parse(Route("/", Times("\\ud800", 257))));
		// Other escapes are one each.
		Assert.AreEqual(route, PageReading.Parse(Route("/", Times("\\\"\\n", 128))));
		Assert.IsInstanceOfType<PageReading.Report>(PageReading.Parse(Route("/", Times("\\\"\\n", 128) + "x")));
		Assert.AreEqual(route, PageReading.Parse(Route("/" + new string('x', 2_047), "")));
		Assert.AreEqual(route, PageReading.Parse(Route("/" + Times("😀", 2_047), "")));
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
		// A field's name with one is a field the bridge does not name, at either level (Astra, review of the migration,
		// round 1: .NET threw for it).
		foreach (var json in new[]
		{
			"""{"kind":"ready","version":1,"sequence":1,"\ud800":true}""",
			"""{"\ud800":1,"kind":"bye","version":1}""",
			"""{"kind":"pointer","version":1,"sequence":1,"ask":1,"control":{"x":1,"y":1,"width":1,"height":1,""" +
				"\"\\ud800\":1}}",
		})
			Assert.IsInstanceOfType<PageReading.Report>(PageReading.Parse(json), json);
		Assert.AreEqual(new PageReading.Foreign(2), PageReading.Parse("""{"\ud800":1,"kind":"hello","version":2}"""));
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
	public void ReadsADragsFilesAndADownloadsAddressAsThePageWroteThem()
	{
		var drag = PageReading.Parse(
			"""{"kind":"drag","version":1,"files":[{"name":"a\\b.md","file":"1.1"},{"file":"1.2","name":"e\u0301 😀"}]}""");
		var files = ((PageMessage.Drag)((PageReading.Take)drag).Message).Files;
		CollectionAssert.AreEqual(
			new[] { new DraggedFile("1.1", "a\\b.md"), new DraggedFile("1.2", "e\u0301 😀") }, files.ToArray());
		Assert.AreEqual(
			Take(new PageMessage.Download(2, "http://127.0.0.1:8789/a?s=1")),
			PageReading.Parse("""{"kind":"download","version":1,"ask":2,"url":"http://127.0.0.1:8789/a?s=1"}"""));
		Assert.AreEqual(
			Take(new PageMessage.Download(3, null)),
			PageReading.Parse("""{"kind":"download","version":1,"ask":3,"url":null}"""));
		// A file id, a name or an address with a lone surrogate, which JavaScript keeps and .NET cannot decode: the app
		// could not hold it as the page wrote it. Nor are files that are no array of closed objects, or a download's
		// number 0 or its address past 8,192 code points.
		foreach (var json in new[]
		{
			"""{"kind":"drag","version":1,"files":[{"file":"1.1","name":"a\ud800"}]}""",
			"""{"kind":"drag","version":1,"files":[{"file":"\ud800","name":"a"}]}""",
			"""{"kind":"download","version":1,"ask":2,"url":"http://x/\ud800"}""",
			"""{"kind":"drag","version":1,"files":[{"file":"1.1","name":"a"},"b"]}""",
			"""{"kind":"drag","version":1,"files":{"file":"1.1","name":"a"}}""",
			"""{"kind":"download","version":1,"ask":0,"url":null}""",
			$$"""{"kind":"download","version":1,"ask":2,"url":"{{new string('u', 8_193)}}"}""",
		})
			Assert.IsInstanceOfType<PageReading.Report>(PageReading.Parse(json), json);
		Assert.AreEqual(
			Take(new PageMessage.Download(2, new string('u', 8_192))),
			PageReading.Parse($$"""{"kind":"download","version":1,"ask":2,"url":"{{new string('u', 8_192)}}"}"""));
	}

	[TestMethod]
	public void IgnoresWhatIsNoMessageOfThisVersion()
	{
		string deep = new string('[', 100) + new string(']', 100);
		foreach (var json in new[]
		{
			"", "not json", "\"ready\"", "null", "[]", deep, """{"kind":"bye"}""", """{"kind":1,"version":1}""",
			"""{"version":1}""", """{"kind":"\ud800","version":1}""",
		})
			Assert.IsInstanceOfType<PageReading.Ignore>(PageReading.Parse(json), json);
		// However deep a field the bridge does not name, the envelope reads the same (Astra, review of the migration,
		// round 2: past 64 levels both were ignored).
		string deeper = new string('[', 10_000) + new string(']', 10_000);
		Assert.IsInstanceOfType<PageReading.Report>(
			PageReading.Parse($$"""{"kind":"hello","version":1,"appearance":"system","more":{{deeper}}}"""));
		Assert.AreEqual(
			new PageReading.Foreign(2), PageReading.Parse($$"""{"kind":"hello","version":2,"more":{{deeper}}}"""));
	}

	[TestMethod]
	public void TheHelloGoesWithItsNumberValuesAndCapabilitiesToADocumentOnThePisOriginOnly()
	{
		var areas = SafeAreas.Measure(1100, new CaptionBar(48, 0, 138));
		var (guard, detail) = Scripts.Split(HostBridge.Hello(areas, 12, Pi));
		Assert.AreEqual("""if (location.origin === "http://127.0.0.1:8789")""", guard);
		var root = detail.RootElement;
		CollectionAssert.AreEqual(
			new[] { "kind", "version", "sequence", "values", "capabilities" }, Names(root));
		Assert.AreEqual("hello", root.GetProperty("kind").GetString());
		Assert.AreEqual(1, root.GetProperty("version").GetInt32());
		Assert.AreEqual(12, root.GetProperty("sequence").GetInt64());
		Assert.AreEqual(Json(areas), root.GetProperty("values").GetRawText());
		CollectionAssert.AreEqual(new[] { "pointer", "signIn" },
			root.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToArray());
		// location.origin leaves out a default port.
		Assert.AreEqual(
			"""if (location.origin === "https://pi-stand-in.example")""",
			Scripts.Split(HostBridge.Hello(areas, 1, new Uri("https://pi-stand-in.example:443/"))).Guard);
	}

	[TestMethod]
	public void AChangeIsTheValuesWithTheirNumber()
	{
		var areas = SafeAreas.Measure(1100, null);
		var (guard, detail) = Scripts.Split(HostBridge.Values(areas, 13, Pi));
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
		var at = Scripts.Split(HostBridge.Pointer(5, new CssPoint(12.5, 20), Pi)).Detail.RootElement;
		CollectionAssert.AreEqual(new[] { "kind", "version", "ask", "at" }, Names(at));
		Assert.AreEqual("pointer", at.GetProperty("kind").GetString());
		Assert.AreEqual(5, at.GetProperty("ask").GetInt64());
		Assert.AreEqual("""{"x":12.5,"y":20}""", at.GetProperty("at").GetRawText());
		var gone = Scripts.Split(HostBridge.Pointer(6, null, Pi)).Detail.RootElement;
		Assert.AreEqual(JsonValueKind.Null, gone.GetProperty("at").ValueKind);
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
