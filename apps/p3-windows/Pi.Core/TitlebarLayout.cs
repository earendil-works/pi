// The window's titlebar as the page and Windows get it: from what the window measures (its width, the text scale, its
// rasterization scale, the caption bar in physical pixels or none in full screen) come the page's safe areas
// (SafeAreas.cs), and from those and the page's controls the window's caption in physical pixels (CaptionRegions.cs).
// Each is made again only when what it is made from changed, and given on only when it came out different: a resize
// that changes nothing (Windows reports one for every move of a maximized window's frame, say) costs one comparison
// (Astra, review round 1).
//
// Lengths: the page's CSS pixels are DIPs divided by the text scale (Settings, Accessibility, Text size: WebView2 in
// WinUI zooms the page by it, measured), and Windows takes the caption in physical pixels, CSS pixels times the
// window's rasterization scale and the text scale.
namespace Pi.Core;

/// <summary>What the window measured, in its own units.</summary>
/// <param name="Width">The client area's width in DIPs.</param>
/// <param name="TextScale">The text scale (1 at 100 %).</param>
/// <param name="RasterizationScale">Physical pixels per DIP.</param>
/// <param name="Bar">The caption bar in physical pixels; none in full screen.</param>
public readonly record struct WindowMeasure(double Width, double TextScale, double RasterizationScale, CaptionBar? Bar);

/// <summary>The window's safe areas and caption, made again only when what they come from changed.</summary>
/// <param name="areasChanged">Takes safe areas that differ from those before.</param>
/// <param name="captionChanged">Takes a caption that differs from the one before.</param>
public sealed class TitlebarLayout(Action<SafeAreas> areasChanged, Action<PhysicalRect[]> captionChanged)
{
	/// <summary>What the safe areas were made from last.</summary>
	WindowMeasure? measure;
	/// <summary>Physical pixels per CSS pixel, as measured last.</summary>
	double pixels = 1;
	IReadOnlyList<CssRect> controls = [];

	/// <summary>The safe areas measured last; none before the first measure.</summary>
	public SafeAreas? Areas { get; private set; }

	/// <summary>The caption given last.</summary>
	public PhysicalRect[] Caption { get; private set; } = [];

	/// <summary>Takes what the window measured: the safe areas and the caption again, if it changed.</summary>
	public void Measure(WindowMeasure next)
	{
		if (next == measure) return;
		// Minimized, and for a moment while it is restored, a window's title bar reports no caption buttons (measured: a
		// full-width bar without them); the page keeps what it had, which a window restored at its size still has.
		if (next.Bar is { } bar && !(bar.Leading > 0 || bar.Trailing > 0)) return;
		measure = next;
		double scale = next.RasterizationScale * next.TextScale;
		var areas = SafeAreas.Measure(
			next.Width / next.TextScale,
			next.Bar is { } shown
				? new CaptionBar(shown.Height / scale, shown.Leading / scale, shown.Trailing / scale)
				: null);
		bool changed = !areas.Equals(Areas);
		if (changed) Areas = areas;
		// The caption is in physical pixels: a new scale needs it again, also with the same areas.
		if (changed || scale != pixels)
		{
			pixels = scale;
			MarkCaption();
		}
		if (changed) areasChanged(areas);
	}

	/// <summary>
	/// The page reported <paramref name="reported"/> as its controls: the caption again, if they changed.
	/// </summary>
	public void Controls(IReadOnlyList<CssRect> reported)
	{
		if (reported.SequenceEqual(controls)) return;
		controls = reported;
		MarkCaption();
	}

	/// <summary>The titlebar area less the page's controls is the window's caption; given on when it changed.</summary>
	void MarkCaption()
	{
		if (Areas is null) return;
		var rects = CaptionRegions.Physical(CaptionRegions.Of(Areas.TitlebarArea, controls), pixels);
		if (rects.SequenceEqual(Caption)) return;
		Caption = rects;
		captionChanged(rects);
	}
}
