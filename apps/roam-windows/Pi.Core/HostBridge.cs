// The app's side of the host bridge (ERNDL-1474, the one spec every host implements; the page's side and the wire
// format: `apps/roam/plugins/host-bridge/spec/schemas.ts`): what the app reads of the page's messages and the scripts that
// give the page the app's, without WebView2 (WebViewBridge.cs runs them and numbers the values).
//
// - The page says `hello` as its bridge starts, with its light or dark preference; the app answers with its own
//   (`Hello`): the values, numbered, and the capabilities it speaks (`pointer`, `signIn`). A change of the values is
//   `values` (`Values`), which the page does not answer. The pointer in the titlebar area goes to the page as
//   `pointer` (`Pointer`), numbered on its own (`ask`); the page answers with the control at that point, or none. A
//   page with no sign-in says `signedOut` to a host naming `signIn` (section 6), before its `ready`, numbered as the
//   app's `hello` it answers.
// - Each script dispatches `pi-host` on `window` with the message, in the top-level document (where WebView2 runs it)
//   and only on the Pi's origin: it runs in whatever document the web view holds then. Nothing is put in the page
//   before its own scripts run: it renders under the cover until the app's `hello` comes.
// - The page's messages come through `window.chrome.webview.postMessage`, which WebView2 delivers to the app from the
//   top-level document only (a frame's would need the app to listen to that frame: it does not); the app takes them
//   only from the Pi's origin (`PageReading.Admit`) and reads them as the spec has it (`PageReading.Parse`, section 8):
//   `version` first, and in another version only a `hello` counts (`Foreign`: the page speaks a bridge the app does
//   not), anything else is ignored quietly, as is a kind the spec does not name (the earlier form's `show` and
//   `controls`); a kind the spec names is read by its shape, also those of capabilities the app does not speak (then
//   dropped): `route`, and `drag` and `download` (`fileDrag`: the window carries no drag out of the page yet), and one
//   that does not fit is reported. Objects are closed. Numbers are read as JavaScript has them: doubles, a sequence an
//   integer from 1 to 2^53 - 1, a length from 0 to 100,000; a text's length in code points. A text the app keeps (a
//   file's id and name, a download address) with a lone surrogate, which .NET cannot decode (JavaScript keeps it), is
//   reported: the app could not hold it as the page wrote it.
using System.Globalization;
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
	/// The page holds no sign-in (the capability <c>signIn</c>), in answer to the app's <c>hello</c> numbered
	/// <paramref name="Sequence"/>: the window offers Sign in.
	/// </summary>
	public sealed record SignedOut(long Sequence) : PageMessage;

	/// <summary>
	/// The page's route (the capability <c>route</c>, which the app does not speak): read, then dropped.
	/// </summary>
	public sealed record Route : PageMessage;

	/// <summary>
	/// The drag starting in the document carries <paramref name="Files"/>, 1 to 100 (the capability <c>fileDrag</c>,
	/// which the app does not offer: no page sends it, and one that does is read, then dropped).
	/// </summary>
	public sealed record Drag(IReadOnlyList<DraggedFile> Files) : PageMessage;

	/// <summary>
	/// The page's answer to the app's <c>download</c> numbered <paramref name="Ask"/>: the file's single-use download
	/// address <paramref name="Url"/>, or none (the capability <c>fileDrag</c>, which the app does not offer: read, then
	/// dropped).
	/// </summary>
	public sealed record Download(long Ask, string? Url) : PageMessage;
}

/// <summary>
/// A file a drag out of the page carries: <paramref name="File"/>, its id within the drag (the page's, opaque to the
/// app), and <paramref name="Name"/>, the name it would be written as (1 to 255 code points, no <c>/</c> or NUL, never
/// <c>.</c> or <c>..</c>).
/// </summary>
public sealed record DraggedFile(string File, string Name);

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
	const double MaxLength = 100_000;

	/// <summary>The longest route key and title, in code points (as JSON Schema counts a text's length).</summary>
	const int MaxKey = 2_048, MaxTitle = 256;

	/// <summary>
	/// The most files one drag carries, and the longest file id, file name and download address, in code points.
	/// </summary>
	const int MaxFiles = 100, MaxFileId = 64, MaxFileName = 255, MaxUrl = 8_192;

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
			using var document = JsonDocument.Parse(json, Unbounded);
			return Read(document.RootElement);
		}
		catch (JsonException)
		{
			// Not JSON: WebView2 gives none such.
			return Ignored;
		}
	}

	static readonly Ignore Ignored = new();

	/// <summary>
	/// No depth limit, as JavaScript has none: a field nested past the reader's default 64 levels still makes a message
	/// malformed, and a <c>hello</c> in another version foreign. The reader keeps its depth in a bit stack, not in
	/// calls.
	/// </summary>
	static readonly JsonDocumentOptions Unbounded = new() { MaxDepth = int.MaxValue };

	/// <summary>
	/// The kind is read first, since only a <c>hello</c> counts in another version (foreign, any other message there
	/// ignored); then the version, then the shape.
	/// </summary>
	static PageReading Read(JsonElement message)
	{
		if (message.ValueKind != JsonValueKind.Object) return Ignored;
		var fields = Fields(message, Names, out bool other);
		string? kind = fields.TryGetValue("kind", out var named) ? Kinds.FirstOrDefault(known => Is(named, known)) : null;
		if (!fields.TryGetValue("version", out var version) || Number(version) is not { } number) return Ignored;
		if (number != HostBridge.Version)
			return kind == "hello" && Math.Floor(number) == number && Math.Abs(number) <= MaxSequence
				? new Foreign((long)number)
				: Ignored;
		if (kind is null) return Ignored;
		PageMessage? read = other ? null : kind switch
		{
			"hello" => Closed(fields, "appearance") && ReadAppearance(fields["appearance"]) is { } appearance
				? new PageMessage.Hello(appearance)
				: null,
			"ready" => Closed(fields, "sequence") && Sequence(fields["sequence"]) is { } sequence
				? new PageMessage.Ready(sequence)
				: null,
			"appearance" => Closed(fields, "preference") && ReadAppearance(fields["preference"]) is { } preference
				? new PageMessage.AppearanceChanged(preference)
				: null,
			"bye" => Closed(fields) ? new PageMessage.Bye() : null,
			"pointer" => ReadPointer(fields),
			"signedOut" => Closed(fields, "sequence") && Sequence(fields["sequence"]) is { } answered
				? new PageMessage.SignedOut(answered)
				: null,
			"drag" => Closed(fields, "files") ? ReadDrag(fields["files"]) : null,
			"download" => ReadDownload(fields),
			// The last of `Kinds`: route.
			_ => IsRoute(fields) ? new PageMessage.Route() : null,
		};
		return read is null ? new Report($"a {kind} that does not fit the bridge") : new Take(read);
	}

	/// <summary>The kinds of the page's messages the spec names.</summary>
	static readonly string[] Kinds =
		["hello", "ready", "appearance", "bye", "pointer", "signedOut", "drag", "download", "route"];

	/// <summary>The names of the fields of the page's messages.</summary>
	static readonly string[] Names =
	[
		"kind", "version", "appearance", "sequence", "preference", "ask", "control", "key", "title", "entry", "files",
		"url",
	];

	/// <summary>
	/// The fields of <paramref name="value"/>, an object, by those of <paramref name="names"/> they have, the last of a
	/// name as JavaScript keeps it; <paramref name="other"/>: it has a field of another name (one .NET cannot decode, a
	/// lone surrogate in it, among them).
	/// </summary>
	static Dictionary<string, JsonElement> Fields(JsonElement value, string[] names, out bool other)
	{
		var fields = new Dictionary<string, JsonElement>();
		other = false;
		foreach (var property in value.EnumerateObject())
		{
			if (names.FirstOrDefault(name => Is(property, name)) is { } name) fields[name] = property.Value;
			else other = true;
		}
		return fields;
	}

	/// <summary>
	/// Whether a message's <paramref name="fields"/> are its kind, its version and <paramref name="shape"/>, no more and
	/// no fewer.
	/// </summary>
	static bool Closed(Dictionary<string, JsonElement> fields, params string[] shape) =>
		fields.Count == 2 + shape.Length && shape.All(fields.ContainsKey);

	static PageMessage.Pointer? ReadPointer(Dictionary<string, JsonElement> fields)
	{
		if (!Closed(fields, "sequence", "ask", "control")) return null;
		if (Sequence(fields["sequence"]) is not { } sequence || Sequence(fields["ask"]) is not { } ask) return null;
		var control = fields["control"];
		if (control.ValueKind == JsonValueKind.Null) return new PageMessage.Pointer(sequence, ask, null);
		return ReadRect(control) is { } box ? new PageMessage.Pointer(sequence, ask, box) : null;
	}

	/// <summary>The names of the fields of a file a drag carries.</summary>
	static readonly string[] FileFields = ["file", "name"];

	/// <summary>
	/// A drag's <paramref name="files"/> as the spec has them: 1 to 100, each a closed object of an id of 1 to 64 code
	/// points and a name of 1 to 255, no <c>/</c> or NUL, never <c>.</c> or <c>..</c>.
	/// </summary>
	static PageMessage.Drag? ReadDrag(JsonElement files)
	{
		if (files.ValueKind != JsonValueKind.Array || files.GetArrayLength() is < 1 or > MaxFiles) return null;
		var read = new List<DraggedFile>(files.GetArrayLength());
		foreach (var file in files.EnumerateArray())
		{
			if (file.ValueKind != JsonValueKind.Object) return null;
			var fields = Fields(file, FileFields, out bool other);
			if (other || fields.Count != FileFields.Length) return null;
			if (Text(fields["file"], 1, MaxFileId) is not { } id) return null;
			if (Text(fields["name"], 1, MaxFileName) is not { } name) return null;
			if (name is "." or ".." || name.Contains('/') || name.Contains('\0')) return null;
			read.Add(new DraggedFile(id, name));
		}
		return new PageMessage.Drag(read);
	}

	/// <summary>
	/// A message's <paramref name="fields"/> as a <c>download</c>, if they are one as the spec has it: the app's number,
	/// and an address of 1 to 8,192 code points or none.
	/// </summary>
	static PageMessage.Download? ReadDownload(Dictionary<string, JsonElement> fields)
	{
		if (!Closed(fields, "ask", "url") || Sequence(fields["ask"]) is not { } ask) return null;
		var url = fields["url"];
		if (url.ValueKind == JsonValueKind.Null) return new PageMessage.Download(ask, null);
		return Text(url, 1, MaxUrl) is { } address ? new PageMessage.Download(ask, address) : null;
	}

	/// <summary>
	/// <paramref name="value"/>'s text if it is one of <paramref name="min"/> to <paramref name="max"/> code points
	/// (<see cref="Fits"/>) that .NET can decode: none with a lone surrogate (JavaScript keeps it), which the app could
	/// not hold as the page wrote it.
	/// </summary>
	static string? Text(JsonElement value, int min, int max)
	{
		if (!Fits(value, min, max)) return null;
		try
		{
			return value.GetString();
		}
		catch (InvalidOperationException)
		{
			return null;
		}
	}

	/// <summary>
	/// Whether a message's <paramref name="fields"/> are a <c>route</c>'s as the spec has it: a key of 1 to 2,048 code
	/// points, a title of at most 256, and its entry. The rule for a key of the page's own (<c>isRouteKey</c>) the app
	/// never needs: it drops the route.
	/// </summary>
	static bool IsRoute(Dictionary<string, JsonElement> fields) =>
		Closed(fields, "key", "title", "entry") &&
		Fits(fields["key"], 1, MaxKey) &&
		Fits(fields["title"], 0, MaxTitle) &&
		(Is(fields["entry"], "push") || Is(fields["entry"], "replace"));

	/// <summary>
	/// Whether <paramref name="text"/> is a text of <paramref name="min"/> to <paramref name="max"/> code points, as the
	/// page's reader counts them (JSON Schema's <c>maxLength</c>): a pair of surrogates one, a lone surrogate one too.
	/// Counted from the JSON as written, which .NET would refuse to decode with a lone surrogate (JavaScript keeps it),
	/// and no further than past <paramref name="max"/>.
	/// </summary>
	static bool Fits(JsonElement text, int min, int max)
	{
		if (text.ValueKind != JsonValueKind.String) return false;
		string raw = text.GetRawText();
		int count = 0;
		bool afterHigh = false;
		// Between the quotes: `\uXXXX` is that unit, any other escape one unit, anything else as it is.
		for (int i = 1; i < raw.Length - 1 && count <= max; i++)
		{
			char unit = raw[i];
			if (unit == '\\')
			{
				unit = raw[++i] == 'u'
					? (char)ushort.Parse(raw.AsSpan(i + 1, 4), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture)
					: 'x';
				if (raw[i] == 'u') i += 4;
			}
			// The second half of a pair counts with the first.
			bool pairs = afterHigh && char.IsLowSurrogate(unit);
			if (!pairs) count++;
			afterHigh = !pairs && char.IsHighSurrogate(unit);
		}
		return count >= min && count <= max;
	}

	static Appearance? ReadAppearance(JsonElement value)
	{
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

	/// <summary>
	/// Whether <paramref name="property"/>'s name is <paramref name="name"/>, as <see cref="Is(JsonElement, string)"/>
	/// reads a text.
	/// </summary>
	static bool Is(JsonProperty property, string name)
	{
		try
		{
			return property.NameEquals(name);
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

	/// <summary>A number the app gave (a sequence, an ask): an integer from 1 to <see cref="MaxSequence"/>.</summary>
	static long? Sequence(JsonElement value) =>
		Number(value) is { } number && number is >= 1 and <= MaxSequence && Math.Floor(number) == number
			? (long)number
			: null;

	/// <summary>The names of a rectangle's fields.</summary>
	static readonly string[] RectNames = ["x", "y", "width", "height"];

	static CssRect? ReadRect(JsonElement rect)
	{
		if (rect.ValueKind != JsonValueKind.Object) return null;
		var fields = Fields(rect, RectNames, out bool other);
		if (other || fields.Count != RectNames.Length) return null;
		if (Length(fields["x"]) is not { } x || Length(fields["y"]) is not { } y) return null;
		if (Length(fields["width"]) is not { } width || Length(fields["height"]) is not { } height) return null;
		return new CssRect(x, y, width, height);
	}

	/// <summary>A length as the bridge has it: a number from 0 to <see cref="MaxLength"/>.</summary>
	static double? Length(JsonElement value) =>
		Number(value) is { } length && length is >= 0 and <= MaxLength ? length : null;
}

/// <summary>The bridge's version and the scripts that give the page the app's messages.</summary>
public static class HostBridge
{
	/// <summary>The bridge's version the app speaks: on each of its messages, and the one a page's must say.</summary>
	public const int Version = 1;

	/// <summary>The event the app dispatches in the page with each message (the bridge's <c>HOST_EVENT</c>).</summary>
	const string Event = "pi-host";

	/// <summary>
	/// The capabilities the app speaks: the page answers its pointer in the titlebar area (<c>pointer</c>), and a page
	/// with no sign-in says so (<c>signIn</c>). Not <c>fileDrag</c>: the window carries no drag out of the page to
	/// another app yet, so the page must not offer it files.
	/// </summary>
	static readonly string[] Capabilities = ["pointer", "signIn"];

	/// <summary>
	/// The script that gives the top-level document on <paramref name="origin"/> the app's <c>hello</c>:
	/// <paramref name="values"/> numbered <paramref name="sequence"/> and the app's capabilities. The page answers it
	/// with <c>ready</c>.
	/// </summary>
	public static string Hello(SafeAreas values, long sequence, Uri origin) => Script(origin, "hello", json =>
	{
		json.WriteNumber("sequence", sequence);
		json.WritePropertyName("values");
		values.WriteTo(json);
		json.WriteStartArray("capabilities");
		foreach (string capability in Capabilities) json.WriteStringValue(capability);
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
