// The window's titlebar (TitlebarLayout.cs): what the window measured becomes the page's safe areas in CSS pixels (the
// width and the bar divided by the text scale, the bar from physical pixels); the same measure again makes nothing anew
// (under a byte a call: a cost guard, Astra, review rounds 1 and 2) and gives nothing on; a bar without caption buttons
// (a minimized window) keeps what the page had; in full screen the whole top edge is the page's and there is no
// caption. The cursor becomes the point given to the page only inside the titlebar area (not over the caption buttons,
// below the bar or in full screen), in CSS pixels. The caption: while the cover is up, the whole titlebar area in
// physical pixels (also after a new scale); with the page shown, only the cursor's pixel once the page answered its
// point free, nothing for a point not answered or answered another, and nothing once the cursor moved on or the answer
// was taken back, also by a new measure (F11, a new scale) at once.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class TitlebarLayoutTests
{
	readonly List<SafeAreas> areas = [];
	readonly List<PhysicalRect[]> captions = [];
	TitlebarLayout layout = null!;

	[TestInitialize]
	public void Make() => layout = new TitlebarLayout(areas.Add, captions.Add, () => left++);

	/// <summary>How many times the page was told the pointer left.</summary>
	int left;

	/// <summary>
	/// A window 1100 DIPs wide at 150 %, its tall bar 72 physical pixels high, buttons 207 pixels wide.
	/// </summary>
	static readonly WindowMeasure Windowed = new(1100, 1, 1.5, new CaptionBar(72, 0, 207));

	/// <summary>The titlebar area at 150 % in physical pixels: 1100 - 138 - 8 = 954 DIPs wide, 48 high.</summary>
	static readonly PhysicalRect Area = new(0, 0, 1431, 72);

	[TestMethod]
	public void TheSafeAreasAreInCssPixelsAndTheCoveredCaptionTheWholeAreaInPhysicalPixels()
	{
		layout.Measure(Windowed with { TextScale = 1.25 });
		var measured = areas.Single();
		// 1100 DIPs at a text scale of 1.25: 880 CSS pixels; the bar 72 / (1.5 * 1.25) = 38.4 CSS pixels high.
		Assert.AreEqual(new CssRect(0, 0, 880 - 110.5 - SafeAreas.Gap, 38.5), measured.TitlebarArea);
		// 761.5 x 38.5 CSS pixels at 1.875 physical pixels each.
		CollectionAssert.AreEqual(new[] { new PhysicalRect(0, 0, 1428, 72) }, captions.Single());
	}

	[TestMethod]
	public void TheSameMeasureAgainMakesNothingAnew()
	{
		layout.Measure(Windowed);
		Assert.AreEqual(1, areas.Count);
		Assert.AreEqual(1, captions.Count);
		// A cost guard: making the safe areas anew allocates, comparing what they come from does not (Astra, review round
		// 1 and the Polish review).
		long before = GC.GetAllocatedBytesForCurrentThread();
		for (int i = 0; i < 1000; i++) layout.Measure(Windowed);
		long measures = GC.GetAllocatedBytesForCurrentThread() - before;
		// Under a byte a call: what the runtime allocates once (a few hundred bytes, measured), never per call (making
		// the areas anew is hundreds of bytes each time).
		Assert.IsTrue(measures < 1000, $"{measures} bytes by 1000 unchanged calls");
		// A width that comes to the same quarter pixels: made anew, the same areas, nothing given on.
		layout.Measure(Windowed with { Width = 1100.0001 });
		Assert.AreEqual(1, areas.Count);
		Assert.AreEqual(1, captions.Count);
	}

	[TestMethod]
	public void ANewScaleWithTheSameAreasGivesTheCaptionOnly()
	{
		layout.Measure(Windowed);
		// The window moved to a screen at 200 %: the same DIPs and CSS pixels, other physical pixels.
		layout.Measure(new WindowMeasure(1100, 1, 2, new CaptionBar(96, 0, 276)));
		Assert.AreEqual(1, areas.Count);
		CollectionAssert.AreEqual(new[] { new PhysicalRect(0, 0, 1908, 96) }, captions[^1]);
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
		Assert.IsNull(layout.Pointer(new PhysicalPoint(300, 0)), "no titlebar area to point into");
	}

	[TestMethod]
	public void TheCursorIsGivenToThePageOnlyInsideTheTitlebarArea()
	{
		Assert.IsNull(layout.Pointer(new PhysicalPoint(30, 30)), "not measured yet");
		layout.Measure(Windowed);
		Assert.AreEqual(new CssPoint(20, 30), layout.Pointer(new PhysicalPoint(30, 45)));
		Assert.AreEqual(new CssPoint(0, 0), layout.Pointer(new PhysicalPoint(0, 0)));
		Assert.IsNull(layout.Pointer(new PhysicalPoint(1431, 30)), "the gap before the caption buttons");
		Assert.IsNull(layout.Pointer(new PhysicalPoint(1500, 30)), "the caption buttons");
		Assert.IsNull(layout.Pointer(new PhysicalPoint(30, 72)), "below the bar");
		Assert.IsNull(layout.Pointer(null), "not over the window");
	}

	[TestMethod]
	public void TheShownAndTheCoveredTitlebarAreaAreTheSamePhysicalPixelsAtAFractionalScale()
	{
		// Astra, review of the migration, round 12: at 1.875 physical pixels per CSS pixel the bar is 38.5 CSS pixels, 72
		// rows covered; row 72 (38.4 CSS pixels) was the page's to drag from, shown, and no caption, covered.
		layout.Measure(Windowed with { TextScale = 1.25 });
		Assert.AreEqual(72, captions[^1].Single().Height, "covered: rows 0 to 71");
		Assert.IsNotNull(layout.Pointer(new PhysicalPoint(30, 71)), "the last row in");
		Assert.IsNull(layout.Pointer(new PhysicalPoint(30, 72)), "the first row out");
		Assert.IsNotNull(layout.Pointer(new PhysicalPoint(1427, 30)), "the last column in");
		Assert.IsNull(layout.Pointer(new PhysicalPoint(1428, 30)), "the first column out");
		// Buttons on the left (Astra, the fix review of round 12): the area starts at 118.5 CSS pixels, 222.1875
		// physical; column 222 (118.4) is the gap's, so the area's first column is 223, covered and shown, and every
		// point given lies in the area.
		layout.Measure(Windowed with { TextScale = 1.25, Bar = new CaptionBar(72, 207, 0) });
		var area = areas[^1].TitlebarArea;
		Assert.AreEqual(118.5, area.X);
		Assert.AreEqual(223, captions[^1].Single().X, "covered");
		layout.Cover(false);
		Assert.IsNull(layout.Pointer(new PhysicalPoint(222, 30)), "the gap's column");
		var first = layout.Pointer(new PhysicalPoint(223, 30));
		Assert.IsNotNull(first);
		Assert.IsTrue(first.Value.X >= area.X && first.Value.X < area.Right, $"{first} in the area");
	}

	[TestMethod]
	public void TheCursorIsLookedAtEachFrameOnlyInAShownPagesTitlebarArea()
	{
		// Astra, review of the migration, round 9 and 10: covered, the whole bar is caption, and the poll cost a frame
		// each.
		layout.Measure(Windowed);
		layout.Pointer(new PhysicalPoint(30, 45));
		Assert.IsFalse(layout.LookEachFrame, "covered");
		layout.Cover(false);
		Assert.IsTrue(layout.LookEachFrame, "in a shown page's bar");
		layout.Pointer(new PhysicalPoint(30, 72));
		Assert.IsFalse(layout.LookEachFrame, "below the bar");
		layout.Pointer(null);
		Assert.IsFalse(layout.LookEachFrame, "not over the window");
	}

	[TestMethod]
	public void ShownTheCaptionIsOnlyThePixelThePageAnsweredFree()
	{
		layout.Measure(Windowed);
		CollectionAssert.AreEqual(new[] { Area }, captions[^1], "covered");
		layout.Cover(false);
		CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1], "shown, nothing answered");
		var at = layout.Pointer(new PhysicalPoint(600, 30))!.Value;
		Assert.AreEqual(2, captions.Count, "a point not answered is the page's");
		layout.Drag(at);
		CollectionAssert.AreEqual(new[] { new PhysicalRect(600, 30, 1, 1) }, captions[^1]);
		// The cursor moved on: the page's until it answers the new point.
		layout.Pointer(new PhysicalPoint(601, 30));
		CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1]);
		var next = layout.Pointer(new PhysicalPoint(602, 30))!.Value;
		layout.Drag(next);
		CollectionAssert.AreEqual(new[] { new PhysicalRect(602, 30, 1, 1) }, captions[^1]);
		// The answer taken back (a control came under the pointer, a hello, a bye).
		layout.Drag(null);
		CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1]);
		// An answer for another point.
		layout.Drag(at);
		CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1]);
		// Covered again: the whole area, whatever the page answered.
		layout.Drag(next);
		layout.Cover(true);
		CollectionAssert.AreEqual(new[] { Area }, captions[^1]);
		// The cursor left the area.
		layout.Cover(false);
		layout.Pointer(new PhysicalPoint(600, 200));
		CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1]);
	}

	[TestMethod]
	public void ANewMeasureTakesBackTheAnsweredPixelAtOnce()
	{
		// Astra, review of the migration, rounds 1 and 5: in full screen, or at a new scale, the pixel answered before
		// stayed caption until the next look at the cursor; and after a new width the next look at the same point gave
		// it back without the page answering anew.
		var nexts = new[]
		{
			Windowed with { Bar = null }, Windowed with { RasterizationScale = 2 }, Windowed with { Width = 1000 },
		};
		foreach (var next in nexts)
		{
			Make();
			left = 0;
			layout.Measure(Windowed);
			layout.Cover(false);
			layout.Drag(layout.Pointer(new PhysicalPoint(600, 30)));
			CollectionAssert.AreEqual(new[] { new PhysicalRect(600, 30, 1, 1) }, captions[^1]);
			layout.Measure(next);
			CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1], next.ToString());
			Assert.AreEqual(1, left, $"the page told the pointer left: {next}");
			// The next look at the same pixel: the page's until it answers anew.
			var again = layout.Pointer(new PhysicalPoint(600, 30));
			CollectionAssert.AreEqual(Array.Empty<PhysicalRect>(), captions[^1], next.ToString());
			if (again is null) continue;
			layout.Drag(again);
			CollectionAssert.AreEqual(new[] { new PhysicalRect(600, 30, 1, 1) }, captions[^1], next.ToString());
		}
		// A measure with no point given tells the page nothing.
		Make();
		left = 0;
		layout.Measure(Windowed);
		layout.Measure(Windowed with { Width = 1000 });
		Assert.AreEqual(0, left);
	}
}
