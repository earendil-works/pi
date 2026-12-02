// The app's side of the host bridge, as far as the skeleton needs it (ERNDL-1085; the whole bridge: ERNDL-1106). The
// wire format is the page's side's, `apps/p3/plugins/host-bridge/bridge.ts`, in the form of `c8eb96f89`: the page
// reports its controls (`controls`). p3's bridge has since moved to the app's pointer and the page's answer for it
// (`pointer`, `bye`); this app speaks the earlier form, with its own stand-in page (`Pi/StandIn/bridge.js`), until its
// switch, a change of its own. What WebView2 runs and receives, without WebView2 (`Pi/WebViewBridge.cs` does the calls
// and numbers the values):
//
// - The app numbers the values it sends (`sequence`): it grows with each, and never starts again for one web view, also
//   not at a sign-in, so a number of the document before never counts for the next.
// - The first safe areas go in as one line of data that runs at the start of every document (WebView2's
//   document-created script, `FirstValues`), numbered 0: the next document gets it too, maybe before the app took its
//   commit, so its number must not count for the document before. WebView2 runs it in every frame, so it sets
//   `window.piHost` only in the top-level document on the Pi's origin, and only where no message set it already:
//   WebView2 promises no order between it and the `show` sent at the commit (its documentation says each runs around
//   the time of `ContentLoading`), and values numbered 0 over the commit's would leave the page's `ready` at 0, which
//   never counts (bridge.ts names this guard for web views that promise no order). It is replaced with every change, so
//   a page loaded or reloaded later starts with the current values.
// - A message sets `window.piHost` in the page to the values and their number, when newer than the values there
//   (WebView2 promises no order between the scripts it runs in a document starting), so page code that starts later
//   (after an apply of the bridge plugin) reads the current values; then it dispatches `pi-host` with the message all
//   the same. A change is `safe-areas` (`Change`), which the page does not answer. After each commit the app asks the
//   new document for `ready` with `show` (`Show`): the current values again with a new number, which only that
//   document can answer with. The page answers a late `show` (values not newer than its own) too, with its own number.
// - Every message says the bridge's version it speaks (`Version`), around its content: the app's in `window.piHost` and
//   each message, the page's in `hello` (once, as its bridge starts), `ready` and controls. The app reads the version
//   first: a `hello` in another version covers the page; its `ready` and controls count for nothing.
// - The page's messages come through `window.chrome.webview.postMessage`, which WebView2 delivers to the app from the
//   top-level document only (a frame's would need the app to listen to that frame: it does not); the app takes them
//   only from the Pi's origin and only as the bridge has them (`PageMessage.Admit`): objects are closed, numbers and
//   lengths bounded.
using System.Text.Json;

namespace Pi.Core;

/// <summary>What the page tells the app.</summary>
public abstract record PageMessage
{
	/// <summary>
	/// The bridge started in this document, in <paramref name="Version"/>: once, before anything else.
	/// </summary>
	public sealed record Hello(long Version) : PageMessage;

	/// <summary>
	/// The values numbered <paramref name="Sequence"/> are applied and a frame with them is on screen (taken in the
	/// app's version only).
	/// </summary>
	public sealed record Ready(long Sequence) : PageMessage;

	/// <summary>
	/// Its controls in the titlebar area, sampled with the values numbered <paramref name="Sequence"/>: the app drags
	/// the window from the rest of it (taken in the app's version only).
	/// </summary>
	public sealed record Controls(long Sequence, IReadOnlyList<CssRect> Rects) : PageMessage;

	/// <summary>The highest number of values the bridge has: JavaScript's <c>Number.MAX_SAFE_INTEGER</c>.</summary>
	public const long MaxSequence = (1L << 53) - 1;

	/// <summary>
	/// Most controls a message may name: the app's own bound (the bridge's <c>MAX_CONTROLS</c> in the form this app
	/// speaks; a page with more sends its whole area).
	/// </summary>
	public const int MaxControls = 200;

	/// <summary>
	/// The longest length a control's rectangle may have, in CSS pixels: far beyond any screen, so a number past it is
	/// no length but a page's mistake.
	/// </summary>
	public const double MaxLength = 100_000;

	/// <summary>
	/// The message a document at <paramref name="source"/> posted as <paramref name="json"/>, if the window takes it:
	/// from the Pi's origin <paramref name="trusted"/> only (none while signed in to no Pi), and only as the bridge has
	/// it. WebView2 delivers the top-level document's messages only (the app listens to no frame); this is the only
	/// guard for a top-level document elsewhere (an <c>about:</c> page, which the window lets load).
	/// </summary>
	public static PageMessage? Admit(string source, string json, Uri? trusted) =>
		PiOrigin.Contains(source, trusted) ? Parse(json) : null;

	/// <summary>
	/// The message <paramref name="json"/> holds, or null for anything else (a trust boundary: what the page posted).
	/// </summary>
	public static PageMessage? Parse(string json)
	{
		try
		{
			using var document = JsonDocument.Parse(json);
			return Read(document.RootElement);
		}
		catch (Exception error) when (error is JsonException or InvalidOperationException)
		{
			// Not JSON, or a string JSON cannot decode (an unpaired surrogate escaped in it).
			return null;
		}
	}

	/// <summary>
	/// The version first: a message in another version is taken only as a <c>hello</c> (whatever else it holds: its
	/// shape is that version's), which covers the page; its <c>ready</c> and controls count for nothing.
	/// </summary>
	static PageMessage? Read(JsonElement message)
	{
		if (message.ValueKind != JsonValueKind.Object || !message.TryGetProperty("kind", out var kind)) return null;
		if (ReadVersion(message) is not { } version) return null;
		string? name = kind.ValueKind == JsonValueKind.String ? kind.GetString() : null;
		if (version != HostBridge.Version) return name == "hello" ? new Hello(version) : null;
		int fields = message.EnumerateObject().Count();
		switch (name)
		{
			case "hello" when fields == 2:
				return new Hello(version);
			case "ready" when fields == 3:
				return ReadSequence(message) is { } readySequence ? new Ready(readySequence) : null;
			case "controls" when fields == 4:
				if (ReadSequence(message) is not { } sequence) return null;
				if (!message.TryGetProperty("controls", out var list) || list.ValueKind != JsonValueKind.Array) return null;
				if (list.GetArrayLength() > MaxControls) return null;
				var rects = new List<CssRect>();
				foreach (var item in list.EnumerateArray())
				{
					if (ReadRect(item) is not { } rect) return null;
					rects.Add(rect);
				}
				return new Controls(sequence, rects);
			default:
				return null;
		}
	}

	/// <summary>
	/// The version a message says: any 64-bit integer, as the macOS app takes it (a hello's goes to the window, which
	/// decides what another version means; anything else in another version is dropped here).
	/// </summary>
	static long? ReadVersion(JsonElement message) =>
		message.TryGetProperty("version", out var version) && version.ValueKind == JsonValueKind.Number &&
		version.TryGetInt64(out long number)
			? number
			: null;

	/// <summary>A number of values as the bridge has it: an integer from 0 to <see cref="MaxSequence"/>.</summary>
	static long? ReadSequence(JsonElement message) =>
		message.TryGetProperty("sequence", out var sequence) && sequence.ValueKind == JsonValueKind.Number &&
		sequence.TryGetInt64(out long number) && number is >= 0 and <= MaxSequence
			? number
			: null;

	static CssRect? ReadRect(JsonElement rect)
	{
		if (rect.ValueKind != JsonValueKind.Object || rect.EnumerateObject().Count() != 4) return null;
		if (Length(rect, "x") is not { } x || Length(rect, "y") is not { } y) return null;
		if (Length(rect, "width") is not { } width || Length(rect, "height") is not { } height) return null;
		return new CssRect(x, y, width, height);
	}

	/// <summary>A length as the bridge has it: a number from 0 to <see cref="MaxLength"/>.</summary>
	static double? Length(JsonElement rect, string name)
	{
		if (!rect.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number) return null;
		// A number beyond a double's range (1e400) is no length either.
		if (!value.TryGetDouble(out double length)) return null;
		return double.IsFinite(length) && length >= 0 && length <= MaxLength ? length : null;
	}
}

/// <summary>The bridge's version and scripts.</summary>
public static class HostBridge
{
	/// <summary>
	/// The bridge's version the app speaks: on each of its messages, and the one a page's messages must say to count
	/// (the bridge's <c>VERSION</c>).
	/// </summary>
	public const int Version = 1;

	/// <summary>
	/// The event the app dispatches in the page with each message, a change or <c>show</c> (the bridge's
	/// <c>HOST_EVENT</c>).
	/// </summary>
	public const string Event = "pi-host";

	/// <summary>
	/// The script that runs at the start of every document: <c>window.piHost</c> with <paramref name="areas"/>,
	/// numbered 0 (a number that never counts), in the top-level document on <paramref name="origin"/> only, unless a
	/// message set it already.
	/// </summary>
	public static string FirstValues(SafeAreas areas, Uri origin) =>
		$"if (window === window.top && location.origin === {Quoted(PiOrigin.Text(origin))} && " +
			"window.piHost === undefined) " +
			$"window.piHost = {{ version: {Version}, sequence: 0, safeAreas: {areas.ToJson()} }};";

	/// <summary>
	/// The script that gives the top-level document on <paramref name="origin"/> a change numbered
	/// <paramref name="sequence"/> (from 1): the bridge's <c>safe-areas</c>, which the page does not answer.
	/// </summary>
	public static string Change(SafeAreas areas, long sequence, Uri origin) =>
		Message("safe-areas", areas, sequence, origin);

	/// <summary>
	/// The script that asks the top-level document on <paramref name="origin"/>, committed just now, for <c>ready</c>:
	/// the bridge's <c>show</c>, the current values numbered <paramref name="sequence"/>.
	/// </summary>
	public static string Show(SafeAreas areas, long sequence, Uri origin) => Message("show", areas, sequence, origin);

	/// <summary>
	/// A message of <paramref name="kind"/>: <c>window.piHost</c> set to the values unless the document has these or
	/// newer ones, then the message all the same (the page ignores older values but answers a late <c>show</c>).
	/// </summary>
	static string Message(string kind, SafeAreas areas, long sequence, Uri origin) => $$"""
		(() => {
			if (location.origin !== {{Quoted(PiOrigin.Text(origin))}}) return;
			const kind = {{Quoted(kind)}};
			const version = {{Version}};
			const sequence = {{sequence}};
			const safeAreas = {{areas.ToJson()}};
			const newer = !(window.piHost && window.piHost.sequence >= sequence);
			if (newer) window.piHost = { version, sequence, safeAreas };
			dispatchEvent(new CustomEvent("{{Event}}", { detail: { kind, version, sequence, safeAreas } }));
		})();
		""";

	/// <summary>
	/// <paramref name="text"/> as a JavaScript string literal (JSON's escapes, which also escape <c>&lt;</c>).
	/// </summary>
	static string Quoted(string text) => $"\"{JsonEncodedText.Encode(text)}\"";
}
