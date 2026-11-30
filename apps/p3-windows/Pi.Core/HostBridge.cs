// The app's side of the host bridge, as far as the skeleton needs it (ERNDL-1085; the page's side and the wire format:
// `apps/p3/plugins/host-bridge/bridge.ts`; the whole bridge: ERNDL-1106). What WebView2 runs and receives, without
// WebView2 (`Pi/WebViewBridge.cs` does the calls):
//
// - The first safe areas go in as one line of data that runs at the start of every document (WebView2's
//   document-created script, `FirstValues`). WebView2 runs it in every frame, so it sets `window.piHost` only in the
//   top-level document on the Pi's origin. It is replaced with every change, so a page loaded or reloaded later starts
//   with the current values.
// - A change (`Change`) sets `window.piHost.safeAreas` in the page and dispatches `pi-host` with the message, so page
//   code that starts later (after an apply of the bridge plugin) reads the current values. It is sent again to each new
//   document when it commits, as the bridge asks (for a page restored from the back-forward cache, which kept the
//   values it had when it was left; WebView2 restored none in a check, but the page's side counts on it).
// - Each side says the bridge's version it speaks (`Version`): the app in the safe areas, the page in `hello`, first in
//   each document. The app shows no page whose `hello` says another version, and takes its controls only after a
//   `hello` in its own.
// - The page's messages come through `window.chrome.webview.postMessage`, which WebView2 delivers to the app from the
//   top-level document only (a frame's would need the app to listen to that frame: it does not); the app takes them
//   only from the Pi's origin (`PiOrigin.Contains`) and only as the bridge has them (`PageMessage.Parse`): objects are
//   closed, lengths bounded.
using System.Text.Json;

namespace Pi.Core;

/// <summary>What the page tells the app.</summary>
public abstract record PageMessage
{
	/// <summary>
	/// The bridge started in this document, in <paramref name="Version"/>: first, before anything else.
	/// </summary>
	public sealed record Hello(int Version) : PageMessage;

	/// <summary>A frame of the page is on screen: the app may uncover it from now on.</summary>
	public sealed record Ready : PageMessage;

	/// <summary>Its controls in the titlebar area: the app drags the window from the rest of it.</summary>
	public sealed record Controls(IReadOnlyList<Rect> Rects) : PageMessage;

	/// <summary>
	/// Most controls a message may name: the bridge's <c>MAX_CONTROLS</c> (a page with more sends its whole area).
	/// </summary>
	public const int MaxControls = 200;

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

	static PageMessage? Read(JsonElement message)
	{
		if (message.ValueKind != JsonValueKind.Object || !message.TryGetProperty("kind", out var kind)) return null;
		int fields = message.EnumerateObject().Count();
		switch (kind.ValueKind == JsonValueKind.String ? kind.GetString() : null)
		{
			case "hello" when fields == 2:
				return message.TryGetProperty("version", out var version) && version.ValueKind == JsonValueKind.Number &&
					version.TryGetInt32(out int number)
					? new Hello(number)
					: null;
			case "ready" when fields == 1:
				return new Ready();
			case "controls" when fields == 2:
				if (!message.TryGetProperty("controls", out var list) || list.ValueKind != JsonValueKind.Array) return null;
				if (list.GetArrayLength() > MaxControls) return null;
				var rects = new List<Rect>();
				foreach (var item in list.EnumerateArray())
				{
					if (ReadRect(item) is not { } rect) return null;
					rects.Add(rect);
				}
				return new Controls(rects);
			default:
				return null;
		}
	}

	static Rect? ReadRect(JsonElement rect)
	{
		if (rect.ValueKind != JsonValueKind.Object || rect.EnumerateObject().Count() != 4) return null;
		if (Length(rect, "x") is not { } x || Length(rect, "y") is not { } y) return null;
		if (Length(rect, "width") is not { } width || Length(rect, "height") is not { } height) return null;
		return new Rect(x, y, width, height);
	}

	/// <summary>A length as the bridge has it: a number from 0 to 100,000.</summary>
	static double? Length(JsonElement rect, string name)
	{
		if (!rect.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number) return null;
		// A number beyond a double's range (1e400) is no length either.
		if (!value.TryGetDouble(out double length)) return null;
		return double.IsFinite(length) && length >= 0 && length <= 100_000 ? length : null;
	}
}

/// <summary>The bridge's version and scripts.</summary>
public static class HostBridge
{
	/// <summary>
	/// The bridge's version the app speaks: in its safe areas, and the one a page's <c>hello</c> must say (the bridge's
	/// <c>VERSION</c>).
	/// </summary>
	public const int Version = 1;

	/// <summary>The event the app dispatches in the page with a change (the bridge's <c>HOST_EVENT</c>).</summary>
	public const string Event = "pi-host";

	/// <summary>
	/// The script that runs at the start of every document: <c>window.piHost</c> with <paramref name="areas"/>, in the
	/// top-level document on <paramref name="origin"/> only.
	/// </summary>
	public static string FirstValues(SafeAreas areas, Uri origin) =>
		$"if (window === window.top && location.origin === {Quoted(PiOrigin.Text(origin))}) " +
			$"window.piHost = {{ safeAreas: {areas.ToJson()} }};";

	/// <summary>
	/// The script that gives the top-level document on <paramref name="origin"/> a change: <c>window.piHost</c> kept
	/// current, then the message.
	/// </summary>
	public static string Change(SafeAreas areas, Uri origin) => $$"""
		(() => {
			if (location.origin !== {{Quoted(PiOrigin.Text(origin))}}) return;
			const safeAreas = {{areas.ToJson()}};
			if (typeof window.piHost !== "object" || window.piHost === null) window.piHost = {};
			window.piHost.safeAreas = safeAreas;
			dispatchEvent(new CustomEvent("{{Event}}", { detail: { kind: "safe-areas", safeAreas } }));
		})();
		""";

	/// <summary>
	/// <paramref name="text"/> as a JavaScript string literal (JSON's escapes, which also escape <c>&lt;</c>).
	/// </summary>
	static string Quoted(string text) => $"\"{JsonEncodedText.Encode(text)}\"";
}
