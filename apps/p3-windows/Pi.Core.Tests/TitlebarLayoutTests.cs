// The window's titlebar (TitlebarLayout.cs): what the window measured becomes the page's safe areas in CSS pixels (the
// width and the bar divided by the text scale, the bar from physical pixels) and the caption in physical pixels; the
// same measure again, or the same controls again, makes nothing anew (under a byte a call: a cost guard, Astra, review
// rounds 1 and 2) and gives nothing on; a new scale with the same areas gives the caption only; a bar without caption
// buttons (a minimized window) keeps what the page had; in full screen the whole top edge is the page's.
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
		CssRect[] tabs = [new(100, 8, 80, 28)];
		layout.Measure(Windowed);
		layout.Controls(tabs);
		Assert.AreEqual(1, areas.Count);
		Assert.AreEqual(2, captions.Count, "the area's caption, then the controls'");
		// A cost guard: making the safe areas or the caption anew allocates, comparing what they come from does not
		// (Astra, review round 1 and the Polish review).
		CssRect[] same = [new(100, 8, 80, 28)];
		long before = GC.GetAllocatedBytesForCurrentThread();
		for (int i = 0; i < 1000; i++) layout.Measure(Windowed);
		long measures = GC.GetAllocatedBytesForCurrentThread() - before;
		before = GC.GetAllocatedBytesForCurrentThread();
		for (int i = 0; i < 1000; i++) layout.Controls(same);
		long controls = GC.GetAllocatedBytesForCurrentThread() - before;
		// Under a byte a call: what the runtime allocates once (a few hundred bytes, measured), never per call (making
		// the areas anew is hundreds of bytes each time).
		Assert.IsTrue(measures < 1000 && controls < 1000, $"{measures} and {controls} bytes by 1000 unchanged calls");
		Assert.AreEqual(1, areas.Count);
		Assert.AreEqual(2, captions.Count);
		// A width that comes to the same quarter pixels: made anew, the same areas, nothing given on.
		layout.Measure(Windowed with { Width = 1100.0001 });
		Assert.AreEqual(1, areas.Count);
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
