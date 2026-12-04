// The stand-in Pi's page as the UI tests read it: the host bridge's shared stand-in (`stand-in.html` with
// `stand-in.js`, ERNDL-1474, section 8), which shows the values it applied as JSON in `[data-stand-in-values]` and has
// a top bar marked for dragging with a control `[data-stand-in-control]`. What the page does not show, the tests watch
// through DevTools (DevTools.cs) with a recorder put in place in the current document and at the start of every later
// one: the app's messages as the page got them (`pi-host`), and the clicks and presses on the control. The page's owner
// link names its sign-in (`?sign-in=`, StandInChannel.cs).
using System.Globalization;
using System.Text.Json.Nodes;
using Pi.Core;

namespace Pi.UITests;

/// <summary>The values the stand-in shows, in CSS pixels.</summary>
/// <param name="Insets">The insets: top, right, bottom, left.</param>
/// <param name="TitlebarArea">The titlebar area.</param>
sealed record StandInValues(Insets Insets, CssRect TitlebarArea);

/// <summary>The stand-in's page in the app, through a DevTools session with it.</summary>
sealed class StandIn
{
	readonly DevTools devTools;

	StandIn(DevTools devTools) => this.devTools = devTools;

	/// <summary>
	/// The recorder: the app's messages as the page got them, and the presses and clicks on the control, in
	/// <c>window.piTest</c>; once per document.
	/// </summary>
	const string Recorder = """
		(() => {
			if (window !== window.top || window.piTest !== undefined) return;
			const record = { host: [], clicks: 0, presses: 0 };
			window.piTest = record;
			addEventListener("pi-host", (event) => record.host.push(event.detail));
			const onControl = (event) =>
				event.target instanceof Element && event.target.closest("[data-stand-in-control]") !== null;
			addEventListener("click", (event) => { if (onControl(event)) record.clicks++; }, true);
			addEventListener("pointerdown", (event) => { if (onControl(event)) record.presses++; }, true);
		})();
		""";

	/// <summary>The page through <paramref name="devTools"/>, watched from now on, in every document.</summary>
	public static StandIn Watch(DevTools devTools)
	{
		devTools.OnEveryDocument(Recorder);
		devTools.Evaluate(Recorder);
		return new(devTools);
	}

	/// <summary>The DevTools session with the page.</summary>
	public DevTools DevTools => devTools;

	/// <summary>The values the page applied, as it shows them; none before it applied any.</summary>
	public StandInValues? Values()
	{
		var shown = JsonNode.Parse(devTools.Evaluate(
			"JSON.parse(document.querySelector('[data-stand-in-values]')?.textContent || '{}')"))!;
		if (shown["titlebarHeight"] is null || (string?)shown["titlebarHeight"] == "") return null;
		double Px(string name) =>
			double.Parse(((string)shown[name]!).Replace("px", "", StringComparison.Ordinal), CultureInfo.InvariantCulture);
		return new(
			new Insets(Px("insetTop"), Px("insetRight"), Px("insetBottom"), Px("insetLeft")),
			new CssRect(Px("titlebarX"), Px("titlebarY"), Px("titlebarWidth"), Px("titlebarHeight")));
	}

	/// <summary>Waits until the page shows values <paramref name="done"/> accepts; returns them.</summary>
	public StandInValues ValuesUntil(Func<StandInValues, bool> done)
	{
		StandInValues? values = null;
		PiApp.Until(
			() => $"the page's values as expected (last: {values})", () => (values = Values()) is { } now && done(now));
		return values!;
	}

	/// <summary>The latest message of the app's the page got since it was watched, of <paramref name="kind"/>.</summary>
	public JsonNode? Latest(string kind) =>
		JsonNode.Parse(devTools.Evaluate($"window.piTest?.host.filter((m) => m.kind === '{kind}').at(-1) ?? null"));

	/// <summary>The number of the latest <c>hello</c> the page got since it was watched; 0 for none.</summary>
	public long Asked => (long?)Latest("hello")?["sequence"] ?? 0;

	/// <summary>
	/// The regions of the latest values the page got (in a <c>hello</c> or a change), as <c>id x y w h</c>.
	/// </summary>
	public string[] Regions()
	{
		var latest = JsonNode.Parse(devTools.Evaluate(
			"window.piTest?.host.filter((m) => m.kind === 'hello' || m.kind === 'values').at(-1)?.values ?? null"));
		return latest?["regions"]?.AsArray()
			.Select(region => $"{region!["id"]} {region["x"]} {region["y"]} {region["width"]} {region["height"]}")
			.ToArray() ?? [];
	}

	/// <summary>
	/// A new handshake, as the page's bridge starts one: its <c>hello</c> posted, the app's answered (which the page's
	/// own bridge answers with <c>ready</c>); the number of the app's <c>hello</c>.
	/// </summary>
	public long Handshake()
	{
		long before = Asked;
		Post($"{{ kind: 'hello', version: {HostBridge.Version}, appearance: 'system' }}");
		PiApp.Until(() => "the app's hello", () => Asked > before);
		return Asked;
	}

	/// <summary>Posts <paramref name="message"/> (a JavaScript object) to the app as the page would.</summary>
	public void Post(string message) => devTools.Evaluate(
		$"(window.piTest?.post ?? window.chrome.webview.postMessage.bind(window.chrome.webview))({message})");

	/// <summary>The clicks on the control in this document since it was watched.</summary>
	public long Clicks => long.Parse(devTools.Evaluate("window.piTest?.clicks ?? -1"), CultureInfo.InvariantCulture);

	/// <summary>The presses on the control in this document since it was watched.</summary>
	public long Presses => long.Parse(devTools.Evaluate("window.piTest?.presses ?? -1"), CultureInfo.InvariantCulture);

	/// <summary>Waits until the control was clicked <paramref name="count"/> times in this document.</summary>
	public void ClicksUntil(long count) => PiApp.Until(() => $"{count} clicks (last: {Clicks})", () => Clicks == count);

	/// <summary>The sign-in whose owner link loaded the document there.</summary>
	public string SignIn => devTools.Evaluate("new URLSearchParams(location.search).get('sign-in')");

	/// <summary>The page's layout viewport's width in CSS pixels.</summary>
	public double ViewportWidth => double.Parse(devTools.Evaluate("innerWidth"), CultureInfo.InvariantCulture);
}
