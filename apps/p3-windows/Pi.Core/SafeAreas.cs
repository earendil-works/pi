// The safe areas the app gives the page: where the window's caption buttons cover it, and how the window's title bar
// becomes them. The shape is the host bridge's (`apps/p3/plugins/host-bridge/bridge.ts`, `SafeAreas`): the insets, the
// Window Controls Overlay's titlebar area and each control's rectangle by id. Every length is in the page's CSS pixels
// (the web view fills the window; a CSS pixel is a DIP times the text scale: `Pi/PiWindow.xaml.cs`, "Lengths"). The
// page applies them; the app only measures and sends them.
using System.Text;
using System.Text.Json;

namespace Pi.Core;

/// <summary>A rectangle in the page's viewport, in CSS pixels.</summary>
public readonly record struct CssRect(double X, double Y, double Width, double Height)
{
	/// <summary>The right edge.</summary>
	public double Right => X + Width;

	/// <summary>The bottom edge.</summary>
	public double Bottom => Y + Height;

	/// <summary>Whether the rectangle covers nothing.</summary>
	public bool IsEmpty => Width <= 0 || Height <= 0;

	/// <summary>Where this and <paramref name="other"/> overlap; empty when they do not.</summary>
	public CssRect Intersect(CssRect other)
	{
		double left = Math.Max(X, other.X), top = Math.Max(Y, other.Y);
		double right = Math.Min(Right, other.Right), bottom = Math.Min(Bottom, other.Bottom);
		return right <= left || bottom <= top ? default : new CssRect(left, top, right - left, bottom - top);
	}

	/// <summary>Grown by <paramref name="margin"/> on every side.</summary>
	public CssRect Inflate(double margin) => new(X - margin, Y - margin, Width + 2 * margin, Height + 2 * margin);

	/// <summary>
	/// Rounded to quarter pixels: stable across a resize's frames, precise enough for layout (as on macOS).
	/// </summary>
	public CssRect Quantized() => new(Quarter(X), Quarter(Y), Quarter(Width), Quarter(Height));

	static double Quarter(double value) => Math.Round(value * 4) / 4;
}

/// <summary>The distance from each edge that the page's full-width content and controls keep out of.</summary>
public readonly record struct Insets(double Top, double Right, double Bottom, double Left);

/// <summary>One native control's rectangle: where, never what (<c>window-controls</c>: the caption buttons).</summary>
public readonly record struct Region(string Id, CssRect Rect);

/// <summary>
/// The window's caption bar: its height and the caption buttons' widths (in CSS pixels for <see cref="SafeAreas"/>, in
/// physical pixels as the window measures it: <see cref="WindowMeasure"/>).
/// </summary>
/// <param name="Height">The bar's height (the tall bar: 48 DIPs).</param>
/// <param name="Leading">The caption buttons' width at the left edge (right-to-left windows), else 0.</param>
/// <param name="Trailing">The caption buttons' width at the right edge, else 0.</param>
public readonly record struct CaptionBar(double Height, double Leading, double Trailing);

/// <summary>Where the app's native controls cover the page.</summary>
public sealed record SafeAreas(Insets Insets, CssRect TitlebarArea, IReadOnlyList<Region> Regions)
{
	/// <summary>The gap between the caption buttons and the titlebar area the page gets (as on macOS).</summary>
	public const double Gap = 8;

	/// <summary>
	/// The safe areas of a viewport <paramref name="width"/> wide under <paramref name="bar"/>, the page keeping its top
	/// bar in the bar's row beside the caption buttons. With no bar (full screen) the whole top edge is the page's, as
	/// the Window Controls Overlay has it for a window without an overlay: full width, no height.
	/// </summary>
	public static SafeAreas Measure(double width, CaptionBar? bar)
	{
		if (bar is not { Height: > 0 } shown) return new(default, new CssRect(0, 0, width, 0).Quantized(), []);
		var regions = new List<Region>();
		if (shown.Leading > 0)
			regions.Add(new("window-controls", new CssRect(0, 0, shown.Leading, shown.Height).Quantized()));
		if (shown.Trailing > 0)
			regions.Add(
				new("window-controls", new CssRect(width - shown.Trailing, 0, shown.Trailing, shown.Height).Quantized()));
		double left = shown.Leading > 0 ? shown.Leading + Gap : 0;
		double right = shown.Trailing > 0 ? width - shown.Trailing - Gap : width;
		var area = new CssRect(left, 0, Math.Max(0, right - left), shown.Height).Quantized();
		return new(new Insets(Math.Ceiling(shown.Height), 0, 0, 0), area, regions);
	}

	/// <summary>The JSON the page gets: the bridge's <c>SafeAreas</c>, its fields in the bridge's order.</summary>
	public string ToJson()
	{
		var buffer = new MemoryStream();
		using (var json = new Utf8JsonWriter(buffer))
		{
			json.WriteStartObject();
			json.WriteStartObject("insets");
			json.WriteNumber("top", Insets.Top);
			json.WriteNumber("right", Insets.Right);
			json.WriteNumber("bottom", Insets.Bottom);
			json.WriteNumber("left", Insets.Left);
			json.WriteEndObject();
			json.WriteStartObject("titlebarArea");
			WriteRect(json, TitlebarArea);
			json.WriteEndObject();
			json.WriteStartArray("regions");
			foreach (var region in Regions)
			{
				json.WriteStartObject();
				json.WriteString("id", region.Id);
				WriteRect(json, region.Rect);
				json.WriteEndObject();
			}
			json.WriteEndArray();
			json.WriteEndObject();
		}
		return Encoding.UTF8.GetString(buffer.ToArray());
	}

	/// <summary>Equal when every value is: the regions compared element by element, not as lists.</summary>
	public bool Equals(SafeAreas? other) =>
		other is not null && Insets == other.Insets && TitlebarArea == other.TitlebarArea
			&& Regions.SequenceEqual(other.Regions);

	/// <inheritdoc/>
	public override int GetHashCode() => HashCode.Combine(Insets, TitlebarArea, Regions.Count);

	static void WriteRect(Utf8JsonWriter json, CssRect rect)
	{
		json.WriteNumber("x", rect.X);
		json.WriteNumber("y", rect.Y);
		json.WriteNumber("width", rect.Width);
		json.WriteNumber("height", rect.Height);
	}
}
