// The window's titlebar (TitlebarLayout.cs): what the window measured becomes the page's safe areas in CSS pixels (the
// width and the bar divided by the text scale, the bar from physical pixels) and the caption in physical pixels; the
// same measure again, or the same controls again, makes nothing anew and gives nothing on (a cost guard: Astra, review
// round 1); a new scale with the same areas gives the caption only; a bar without caption buttons (a minimized window)
// keeps what the page had; in full screen the whole top edge is the page's.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class TitlebarLayoutTests
{
	readonly List<SafeAreas> areas = [];
	readonly List<PhysicalRect[]> captions = [];
	TitlebarLayout layout = null!;

	[TestInitialize]
	public void Make() => layout = new TitlebarLayout(areas.Add, captions.Add);

	/// <summary>
	/// A window 1100 DIPs wide at 150 %, its tall bar 72 physical pixels high, buttons 207 pixels wide.
	/// </summary>
	static readonly WindowMeasure Windowed = new(1100, 1, 1.5, new CaptionBar(72, 0, 207));

	[TestMethod]
	public void TheSafeAreasAreInCssPixelsAndTheCaptionInPhysicalPixels()
	{
		layout.Measure(Windowed with { TextScale = 1.25 });
		var measured = areas.Single();
		// 1100 DIPs at a text scale of 1.25: 880 CSS pixels; the bar 72 / (1.5 * 1.25) = 38.4 CSS pixels high.
		Assert.AreEqual(new CssRect(0, 0, 880 - 110.5 - SafeAreas.Gap, 38.5), measured.TitlebarArea);
		CollectionAssert.AreEqual(
			CaptionRegions.Physical([measured.TitlebarArea], 1.875), captions.Single());
	}

	[TestMethod]
	public void TheSameMeasureOrTheSameControlsAgainMakeNothingAnew()
	{
		layout.Measure(Windowed);
		var first = layout.Areas;
		layout.Measure(Windowed);
		Assert.AreSame(first, layout.Areas, "not made again");
		Assert.AreEqual(1, areas.Count);
		Assert.AreEqual(1, captions.Count);
		var caption = layout.Caption;
		layout.Controls([new CssRect(100, 8, 80, 28)]);
		layout.Controls([new CssRect(100, 8, 80, 28)]);
		Assert.AreEqual(2, captions.Count, "the controls once");
		Assert.AreNotSame(caption, layout.Caption);
		// A width that comes to the same quarter pixels: the same areas, nothing is given on.
		layout.Measure(Windowed with { Width = 1100.0001 });
		Assert.AreEqual(1, areas.Count, "the same areas once quantized");
		Assert.AreEqual(2, captions.Count);
	}

	[TestMethod]
	public void ANewScaleWithTheSameAreasGivesTheCaptionOnly()
	{
		layout.Measure(Windowed);
		// The window moved to a screen at 200 %: the same DIPs and CSS pixels, other physical pixels.
		layout.Measure(new WindowMeasure(1100, 1, 2, new CaptionBar(96, 0, 276)));
		Assert.AreEqual(1, areas.Count);
		Assert.AreEqual(2, captions.Count);
		CollectionAssert.AreEqual(CaptionRegions.Physical([layout.Areas!.TitlebarArea], 2), captions[1]);
	}

	[TestMethod]
	public void ABarWithoutCaptionButtonsKeepsWhatThePageHadAndFullScreenGivesTheWholeTopEdge()
	{
		layout.Measure(Windowed);
		layout.Measure(Windowed with { Bar = new CaptionBar(72, 0, 0) });
		Assert.AreEqual(1, areas.Count, "minimized: kept");
		layout.Measure(Windowed with { Bar = null });
		Assert.AreEqual(new CssRect(0, 0, 1100, 0), areas[^1].TitlebarArea);
		CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1], "no caption in full screen");
	}
}
