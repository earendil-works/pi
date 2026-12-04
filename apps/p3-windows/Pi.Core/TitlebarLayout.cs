// The window's titlebar as the page and Windows get it: from what the window measures (its width, the text scale, its
// rasterization scale, the caption bar in physical pixels or none in full screen) come the page's safe areas
// (SafeAreas.cs); from the cursor, the pointer the page hears of (PagePointer); and from the cover and the page's
// answers, the window's caption in physical pixels, where Windows drags the window, snaps it, opens its system menu and
// maximizes it on a double click (the app marks it with `InputNonClientPointerSource`; the caption buttons stay the
// system's, and with them Snap Layouts). Each is given on only when it came out different: a resize that changes
// nothing (Windows reports one for every move of a maximized window's frame, say) costs one comparison.
//
// The caption (ERNDL-1474, section 6): while the cover is up, the whole titlebar area, as nothing of the page is on
// screen and a window that waits for its Pi stays movable. With the page shown, only the pixel of the point given to
// the page last, once the page answered that very pointer with no control there (`Drag`): Windows hit-tests at the
// press, before the app could ask the page, so any other point stays the page's. A press while the pointer moves goes
// to the page.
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

/// <summary>A rectangle in physical pixels of the window's client area.</summary>
public readonly record struct PhysicalRect(int X, int Y, int Width, int Height);

/// <summary>A point in physical pixels of the window's client area: the pixel there.</summary>
public readonly record struct PhysicalPoint(int X, int Y);

/// <summary>The window's safe areas, the pointer in its titlebar area and its caption.</summary>
/// <param name="areasChanged">Takes safe areas that differ from those before.</param>
/// <param name="captionChanged">Takes a caption that differs from the one before.</param>
/// <param name="pointerLeft">The point given to the page last is no more (a new measure): the page hears that the
/// pointer left, so the next look gives it anew with a new number.</param>
public sealed class TitlebarLayout(
	Action<SafeAreas> areasChanged, Action<PhysicalRect[]> captionChanged, Action pointerLeft)
{
	/// <summary>What the safe areas were made from last.</summary>
	WindowMeasure? measure;
	/// <summary>Physical pixels per CSS pixel, as measured last.</summary>
	double pixels = 1;
	/// <summary>
	/// The cursor's pixel and its point in the titlebar area, as looked at last (while covered, the page got none).
	/// </summary>
	(PhysicalPoint Pixel, CssPoint Point)? pointer;
	/// <summary>The point the page answered as free to drag from, as told last.</summary>
	CssPoint? drag;
	/// <summary>The caption given last.</summary>
	PhysicalRect[] caption = [];

	/// <summary>The safe areas measured last; none before the first measure.</summary>
	public SafeAreas? Areas { get; private set; }

	/// <summary>
	/// Whether the cover is up (it is from the start): the whole titlebar area is caption, and the page hears of no
	/// pointer.
	/// </summary>
	public bool Covered { get; private set; } = true;

	/// <summary>
	/// Whether the cursor, as looked at last, is in a shown page's titlebar area: it is looked at again each frame then
	/// (CursorWatch), every 100 ms otherwise (covered, the whole bar is caption, and the page hears of no pointer).
	/// </summary>
	public bool LookEachFrame => pointer is not null && !Covered;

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
		pixels = scale;
		// The point given last, and the page's answer for it, were of the layout before (in full screen there is no
		// titlebar area): the pointer leaves, the next look gives it anew, and until the page answered that, it is the
		// page's (also a point the same in CSS pixels: a control may have moved there).
		bool given = pointer is not null;
		pointer = null;
		drag = null;
		MarkCaption();
		if (given) pointerLeft();
		if (changed) areasChanged(areas);
	}

	/// <summary>
	/// The cursor is at the pixel <paramref name="cursor"/> of the client area (none: not over the window): the point
	/// in the titlebar area to give the page, none outside it (over the caption buttons, below the bar, in full screen;
	/// while the cover is up, PagePointer gives the page none). A pixel is in the area when it is in the area's physical
	/// rectangle, the one the covered caption is: at a fractional scale, a test in CSS pixels and the rounded edges
	/// disagree on one row.
	/// </summary>
	public CssPoint? Pointer(PhysicalPoint? cursor)
	{
		(PhysicalPoint Pixel, CssPoint Point)? now = null;
		if (cursor is { } pixel && Areas is not null && Physical(Areas.TitlebarArea) is { } bar &&
			pixel.X >= bar.X && pixel.X < bar.X + bar.Width && pixel.Y >= bar.Y && pixel.Y < bar.Y + bar.Height)
			now = (pixel, new CssPoint(pixel.X / pixels, pixel.Y / pixels));
		if (now != pointer)
		{
			pointer = now;
			MarkCaption();
		}
		return now?.Point;
	}

	/// <summary>The page answered <paramref name="at"/> as free to drag from (none: nowhere).</summary>
	public void Drag(CssPoint? at)
	{
		drag = at;
		MarkCaption();
	}

	/// <summary>The cover is up (<paramref name="up"/>) or down.</summary>
	public void Cover(bool up)
	{
		Covered = up;
		MarkCaption();
	}

	/// <summary>The caption as it is now; given on when it changed.</summary>
	void MarkCaption()
	{
		if (Areas is null) return;
		PhysicalRect[] rects = Covered ? Physical(Areas.TitlebarArea) is { } bar ? [bar] : []
			: pointer is { } given && given.Point == drag ? [new(given.Pixel.X, given.Pixel.Y, 1, 1)]
			: [];
		if (rects.SequenceEqual(caption)) return;
		caption = rects;
		captionChanged(rects);
	}

	/// <summary>
	/// <paramref name="rect"/> in physical pixels: its start rounded up and its end rounded, so the point of every pixel
	/// in it (its top-left corner, what the page is given) lies in <paramref name="rect"/>; none when it covers no pixel
	/// (full screen's titlebar area of no height).
	/// </summary>
	PhysicalRect? Physical(CssRect rect)
	{
		int left = (int)Math.Ceiling(rect.X * pixels), top = (int)Math.Ceiling(rect.Y * pixels);
		int right = (int)Math.Round(rect.Right * pixels), bottom = (int)Math.Round(rect.Bottom * pixels);
		return right > left && bottom > top ? new(left, top, right - left, bottom - top) : null;
	}
}
