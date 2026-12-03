// The app's side of the host bridge (ERNDL-1474, the one spec every host implements; the page's side and the wire
// format: `apps/p3/plugins/host-bridge/bridge.ts`): what the app reads of the page's messages and the scripts that
// give the page the app's, without WebView2 (WebViewBridge.cs runs them and numbers the values).
//
// - The page says `hello` as its bridge starts, with its light or dark preference; the app answers with its own
//   (`Hello`): the values, numbered, and the capability it speaks (`pointer`). A change of the values is `values`
//   (`Values`), which the page does not answer. The pointer in the titlebar area goes to the page as `pointer`
//   (`Pointer`), numbered on its own (`ask`); the page answers with the control at that point, or none.
// - Each script dispatches `pi-host` on `window` with the message, in the top-level document (where WebView2 runs it)
//   and only on the Pi's origin: it runs in whatever document the web view holds then. Nothing is put in the page
//   before its own scripts run: it renders under the cover until the app's `hello` comes.
// - The page's messages come through `window.chrome.webview.postMessage`, which WebView2 delivers to the app from the
//   top-level document only (a frame's would need the app to listen to that frame: it does not); the app takes them
//   only from the Pi's origin (`PageReading.Admit`) and reads them as the spec has it (`PageReading.Parse`, section 8):
//   `version` first, and in another version only a `hello` counts (`Foreign`: the page speaks a bridge the app does
//   not), anything else is ignored quietly, as is a kind the spec does not name (the earlier form's `show` and
//   `controls`); a kind the spec names is read by its shape, also `route`, which the app does not speak (then dropped),
//   and one that does not fit is reported. Objects are closed. Numbers are read as JavaScript has them: doubles, a
//   sequence an integer from 0 to 2^53 - 1, a length from 0 to 100,000; a text's length in UTF-16 units.
using System.Text;
using System.Text.Json;

namespace Pi.Core;

/// <summary>The page's light or dark preference: the system's scheme, or one forced.</summary>
public enum Appearance
{
	/// <summary>The system's scheme.</summary>
	System,

	/// <summary>Light, whatever the system's.</summary>
	Light,

	/// <summary>Dark, whatever the system's.</summary>
	Dark,
}

/// <summary>What the page tells the app, in the app's version.</summary>
public abstract record PageMessage
{
	/// <summary>The bridge started in this document, with the page's <paramref name="Appearance"/>.</summary>
	public sealed record Hello(Appearance Appearance) : PageMessage;

	/// <summary>The values numbered <paramref name="Sequence"/> (or newer) are applied and a frame with them is on
	/// screen.</summary>
	public sealed record Ready(long Sequence) : PageMessage;

	/// <summary>The page's preference changed to <paramref name="Preference"/>.</summary>
	public sealed record AppearanceChanged(Appearance Preference) : PageMessage;

	/// <summary>This document's bridge ends: the document is going away, or the bridge stopped.</summary>
	public sealed record Bye : PageMessage;

	/// <summary>
	/// At the point of the app's pointer numbered <paramref name="Ask"/>, the page has the control whose box is
	/// <paramref name="Control"/>, or none (the window may drag there); with the values numbered
	/// <paramref name="Sequence"/>.
	/// </summary>
	public sealed record Pointer(long Sequence, long Ask, CssRect? Control) : PageMessage;

	/// <summary>
	/// The page's route (the capability <c>route</c>, which the app does not speak): read, then dropped.
	/// </summary>
	public sealed record Route : PageMessage;
}

/// <summary>
/// How the app takes what the page posted (ERNDL-1474, section 8): a message it takes, one it ignores quietly, one it
/// reports (a kind the spec names that does not fit), or a <c>hello</c> in another version.
/// </summary>
public abstract record PageReading
{
	/// <summary>A message in the app's version, as the spec has it.</summary>
	public sealed record Take(PageMessage Message) : PageReading;

	/// <summary>
	/// Another version's message (but <c>hello</c>), a kind the spec does not name, or another origin's.
	/// </summary>
	public sealed record Ignore : PageReading;

	/// <summary>A kind the spec names that does not fit, and <paramref name="Why"/>.</summary>
	public sealed record Report(string Why) : PageReading;

	/// <summary>A <c>hello</c> in <paramref name="Version"/>, not the app's: the page speaks no bridge the app
	/// does.</summary>
	public sealed record Foreign(long Version) : PageReading;

	/// <summary>The highest number the bridge has: JavaScript's <c>Number.MAX_SAFE_INTEGER</c>.</summary>
	public const long MaxSequence = (1L << 53) - 1;

	/// <summary>
	/// The longest length or position, in CSS pixels: a number past it is no length but a page's mistake.
	/// </summary>
	public const double MaxLength = 100_000;

	/// <summary>The longest route key and title, in code points (as JSON Schema counts a text's length).</summary>
	const int MaxKey = 2_048, MaxTitle = 256;

	/// <summary>
	/// How the window takes the message a document at <paramref name="source"/> posted as <paramref name="json"/>: from
	/// the Pi's origin <paramref name="trusted"/> only (none while signed in to no Pi), anything else ignored. WebView2
	/// delivers the top-level document's messages only (the app listens to no frame); this is the only guard for a
	/// top-level document elsewhere (an <c>about:</c> page, which the window lets load).
	/// </summary>
	public static PageReading Admit(string source, string json, Uri? trusted) =>
		PiOrigin.Contains(source, trusted) ? Parse(json) : Ignored;

	/// <summary>How the app takes <paramref name="json"/> (a trust boundary: what the page posted).</summary>
	public static PageReading Parse(string json)
	{
		try
		{
			using var document = JsonDocument.Parse(json);
			return Read(document.RootElement);
		}
		catch (JsonException)
		{
			// Not JSON (WebView2 gives none such), or nested past the reader's 64 levels.
			return Ignored;
		}
	}

	static readonly Ignore Ignored = new();

	/// <summary>
	/// The version first, then the kind, then the shape; the kind is read before the version is checked, as a
	/// <c>hello</c> in another version is foreign, any other message there ignored.
	/// </summary>
	static PageReading Read(JsonElement message)
	{
		if (message.ValueKind != JsonValueKind.Object) return Ignored;
		string? kind = message.TryGetProperty("kind", out var named)
			? Kinds.FirstOrDefault(known => Is(named, known))
			: null;
		bool hello = kind == "hello";
		if (!message.TryGetProperty("version", out var version) || Number(version) is not { } number) return Ignored;
		if (number != HostBridge.Version)
			return hello && Math.Floor(number) == number && Math.Abs(number) <= MaxSequence
				? new Foreign((long)number)
				: Ignored;
		return kind switch
		{
			"hello" => Closed(message, "appearance") && ReadAppearance(message, "appearance") is { } appearance
				? new Take(new PageMessage.Hello(appearance))
				: Malformed(kind),
			"ready" => Closed(message, "sequence") && Sequence(message, "sequence") is { } sequence
				? new Take(new PageMessage.Ready(sequence))
				: Malformed(kind),
			"appearance" => Closed(message, "preference") && ReadAppearance(message, "preference") is { } preference
				? new Take(new PageMessage.AppearanceChanged(preference))
				: Malformed(kind),
			"bye" => Closed(message) ? new Take(new PageMessage.Bye()) : Malformed(kind),
			"pointer" => ReadPointer(message) is { } pointer ? new Take(pointer) : Malformed(kind),
			"route" => IsRoute(message) ? new Take(new PageMessage.Route()) : Malformed(kind),
			_ => Ignored,
		};
	}

	/// <summary>The kinds of the page's messages the spec names.</summary>
	static readonly string[] Kinds = ["hello", "ready", "appearance", "bye", "pointer", "route"];

	static Report Malformed(string kind) => new($"a {kind} that does not fit the bridge");

	/// <summary>
	/// Whether <paramref name="message"/> has its kind, its version and <paramref name="fields"/>, and nothing else.
	/// </summary>
	static bool Closed(JsonElement message, params string[] fields) =>
		fields.All(field => message.TryGetProperty(field, out _)) &&
		message.EnumerateObject().All(property =>
			property.Name is "kind" or "version" || fields.Contains(property.Name));

	static PageMessage.Pointer? ReadPointer(JsonElement message)
	{
		if (!Closed(message, "sequence", "ask", "control")) return null;
		if (Sequence(message, "sequence") is not { } sequence || Sequence(message, "ask") is not { } ask) return null;
		var control = message.GetProperty("control");
		if (control.ValueKind == JsonValueKind.Null) return new PageMessage.Pointer(sequence, ask, null);
		return ReadRect(control) is { } box ? new PageMessage.Pointer(sequence, ask, box) : null;
	}

	/// <summary>
	/// Whether <paramref name="message"/> is a <c>route</c> as the spec has it: a key of 1 to 2,048 code points, a title
	/// of at most 256, and its entry. The rule for a key of the page's own (<c>isRouteKey</c>) the app never needs: it
	/// drops the route.
	/// </summary>
	static bool IsRoute(JsonElement message) =>
		Closed(message, "key", "title", "entry") &&
		TextLength(message.GetProperty("key")) is >= 1 and <= MaxKey &&
		TextLength(message.GetProperty("title")) is >= 0 and <= MaxTitle &&
		message.GetProperty("entry") is { ValueKind: JsonValueKind.String } entry &&
		(Is(entry, "push") || Is(entry, "replace"));

	/// <summary>
	/// A text's length in code points, as the page's reader counts it (JSON Schema's <c>maxLength</c>), a lone surrogate
	/// one, or -1 for no text. Read from the JSON as written: .NET refuses to decode a lone surrogate, which JavaScript
	/// keeps in a text.
	/// </summary>
	static int TextLength(JsonElement text)
	{
		if (text.ValueKind != JsonValueKind.String) return -1;
		string raw = text.GetRawText();
		var units = new StringBuilder(raw.Length);
		// Between the quotes: `\uXXXX` is that unit, any other escape one unit, anything else as it is.
		for (int i = 1; i < raw.Length - 1; i++)
		{
			if (raw[i] != '\\') units.Append(raw[i]);
			else if (raw[++i] != 'u') units.Append('?');
			else
			{
				units.Append((char)Convert.ToUInt16(raw.Substring(i + 1, 4), 16));
				i += 4;
			}
		}
		// A pair of surrogates is one rune, a lone one a replacement rune: one each.
		return units.ToString().EnumerateRunes().Count();
	}

	static Appearance? ReadAppearance(JsonElement message, string field)
	{
		var value = message.GetProperty(field);
		if (Is(value, "system")) return Appearance.System;
		if (Is(value, "light")) return Appearance.Light;
		return Is(value, "dark") ? Appearance.Dark : null;
	}

	/// <summary>
	/// Whether <paramref name="value"/> is the text <paramref name="literal"/>, its escapes read: a text with a lone
	/// surrogate, which .NET refuses to decode (JavaScript keeps it), is none of the bridge's words.
	/// </summary>
	static bool Is(JsonElement value, string literal)
	{
		if (value.ValueKind != JsonValueKind.String) return false;
		try
		{
			return value.ValueEquals(literal);
		}
		catch (InvalidOperationException)
		{
			return false;
		}
	}

	/// <summary>A number as JavaScript has it; none for anything else, or past a double's range.</summary>
	static double? Number(JsonElement value) =>
		value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out double number) && double.IsFinite(number)
			? number
			: null;

	/// <summary>A number the app gave (a sequence, an ask): an integer from 0 to <see cref="MaxSequence"/>.</summary>
	static long? Sequence(JsonElement message, string field) =>
		Number(message.GetProperty(field)) is { } number && number is >= 0 and <= MaxSequence &&
		Math.Floor(number) == number
			? (long)number
			: null;

	static CssRect? ReadRect(JsonElement rect)
	{
		if (rect.ValueKind != JsonValueKind.Object) return null;
		if (rect.EnumerateObject().Any(property => property.Name is not ("x" or "y" or "width" or "height"))) return null;
		if (Length(rect, "x") is not { } x || Length(rect, "y") is not { } y) return null;
		if (Length(rect, "width") is not { } width || Length(rect, "height") is not { } height) return null;
		return new CssRect(x, y, width, height);
	}

	/// <summary>A length as the bridge has it: a number from 0 to <see cref="MaxLength"/>.</summary>
	static double? Length(JsonElement rect, string name) =>
		rect.TryGetProperty(name, out var value) && Number(value) is { } length && length is >= 0 and <= MaxLength
			? length
			: null;
}

/// <summary>The bridge's version and the scripts that give the page the app's messages.</summary>
public static class HostBridge
{
	/// <summary>The bridge's version the app speaks: on each of its messages, and the one a page's must say.</summary>
	public const int Version = 1;

	/// <summary>The event the app dispatches in the page with each message (the bridge's <c>HOST_EVENT</c>).</summary>
	public const string Event = "pi-host";

	/// <summary>The capability the app speaks: the page answers its pointer in the titlebar area.</summary>
	public const string Capability = "pointer";

	/// <summary>
	/// The script that gives the top-level document on <paramref name="origin"/> the app's <c>hello</c>:
	/// <paramref name="values"/> numbered <paramref name="sequence"/> and the app's capability. The page answers it
	/// with <c>ready</c>.
	/// </summary>
	public static string Hello(SafeAreas values, long sequence, Uri origin) => Script(origin, "hello", json =>
	{
		json.WriteNumber("sequence", sequence);
		json.WritePropertyName("values");
		values.WriteTo(json);
		json.WriteStartArray("capabilities");
		json.WriteStringValue(Capability);
		json.WriteEndArray();
	});

	/// <summary>
	/// The script that gives the top-level document on <paramref name="origin"/> a change of the values:
	/// <paramref name="values"/> numbered <paramref name="sequence"/>, not answered.
	/// </summary>
	public static string Values(SafeAreas values, long sequence, Uri origin) => Script(origin, "values", json =>
	{
		json.WriteNumber("sequence", sequence);
		json.WritePropertyName("values");
		values.WriteTo(json);
	});

	/// <summary>
	/// The script that gives the top-level document on <paramref name="origin"/> the pointer numbered
	/// <paramref name="ask"/>: at <paramref name="at"/> in the titlebar area, or none (it left the area).
	/// </summary>
	public static string Pointer(long ask, CssPoint? at, Uri origin) => Script(origin, "pointer", json =>
	{
		json.WriteNumber("ask", ask);
		if (at is { } point)
		{
			json.WriteStartObject("at");
			json.WriteNumber("x", point.X);
			json.WriteNumber("y", point.Y);
			json.WriteEndObject();
		}
		else
		{
			json.WriteNull("at");
		}
	});

	/// <summary>
	/// A script that dispatches the message of <paramref name="kind"/> (its other fields from
	/// <paramref name="fields"/>) as <c>pi-host</c>, in a document on <paramref name="origin"/> only.
	/// </summary>
	static string Script(Uri origin, string kind, Action<Utf8JsonWriter> fields)
	{
		var buffer = new MemoryStream();
		using (var json = new Utf8JsonWriter(buffer))
		{
			json.WriteStartObject();
			json.WriteString("kind", kind);
			json.WriteNumber("version", Version);
			fields(json);
			json.WriteEndObject();
		}
		// JSON is a JavaScript expression; the writer escapes `<` and every character beyond ASCII.
		return $"if (location.origin === {Quoted(PiOrigin.Text(origin))}) " +
			$"dispatchEvent(new CustomEvent(\"{Event}\", {{ detail: {Encoding.UTF8.GetString(buffer.ToArray())} }}));";
	}

	/// <summary>
	/// <paramref name="text"/> as a JavaScript string literal (JSON's escapes, which also escape <c>&lt;</c>).
	/// </summary>
	static string Quoted(string text) => $"\"{JsonEncodedText.Encode(text)}\"";
}
