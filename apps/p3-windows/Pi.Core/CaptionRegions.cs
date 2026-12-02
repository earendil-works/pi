// Where Windows drags the window: the titlebar area minus the page's controls in it (the bridge's `controls`). The app
// marks these rectangles as the window's caption (`InputNonClientPointerSource`), so Windows itself drags the window
// there, snaps it, opens its system menu and maximizes it on a double click; everywhere else, the page's controls
// included, the pointer belongs to the page. The caption buttons stay the system's (and with them Snap Layouts).
// Windows takes the rectangles in physical pixels of the client area: CSS pixels times the physical pixels per CSS
// pixel (the window's rasterization scale times the text scale).
namespace Pi.Core;

/// <summary>A rectangle in physical pixels of the window's client area.</summary>
public readonly record struct PhysicalRect(int X, int Y, int Width, int Height);

/// <summary>The window's caption: the parts of the titlebar area the page leaves empty.</summary>
public static class CaptionRegions
{
	/// <summary>
	/// The margin around each control that stays the page's, so a control's edge never drags (as on macOS).
	/// </summary>
	public const double ControlMargin = 2;

	/// <summary>
	/// The titlebar area <paramref name="area"/> minus <paramref name="controls"/> (each grown by
	/// <see cref="ControlMargin"/>), as rectangles that cover the rest: one horizontal band between every two edges of
	/// the controls, and in each band the spans between the controls that cross it.
	/// </summary>
	public static IReadOnlyList<CssRect> Of(CssRect area, IReadOnlyList<CssRect> controls)
	{
		var holes = controls.Select(control => area.Intersect(control.Inflate(ControlMargin)))
			.Where(hole => !hole.IsEmpty).OrderBy(hole => hole.X).ToList();
		var edges = holes.SelectMany(hole => new[] { hole.Y, hole.Bottom })
			.Append(area.Y).Append(area.Bottom).Distinct().Order().ToList();
		var caption = new List<CssRect>();
		for (int i = 0; i + 1 < edges.Count; i++)
		{
			double top = edges[i], bottom = edges[i + 1];
			double x = area.X;
			foreach (var hole in holes.Where(hole => hole.Y < bottom && hole.Bottom > top))
			{
				if (hole.X > x) caption.Add(new CssRect(x, top, hole.X - x, bottom - top));
				x = Math.Max(x, hole.Right);
			}
			if (area.Right > x) caption.Add(new CssRect(x, top, area.Right - x, bottom - top));
		}
		return caption;
	}

	/// <summary><paramref name="rects"/> in physical pixels, <paramref name="scale"/> of them per CSS pixel.</summary>
	public static PhysicalRect[] Physical(IReadOnlyList<CssRect> rects, double scale) =>
		rects.Select(rect => Physical(rect, scale)).Where(rect => rect.Width > 0 && rect.Height > 0).ToArray();

	/// <summary>Each edge rounded on its own, so neighbouring rectangles still meet.</summary>
	static PhysicalRect Physical(CssRect rect, double scale)
	{
		int left = (int)Math.Round(rect.X * scale), top = (int)Math.Round(rect.Y * scale);
		int right = (int)Math.Round(rect.Right * scale), bottom = (int)Math.Round(rect.Bottom * scale);
		return new(left, top, right - left, bottom - top);
	}
}
