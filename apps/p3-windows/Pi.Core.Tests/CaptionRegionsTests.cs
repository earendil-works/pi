// The window's caption (CaptionRegions.cs): without controls it is the whole titlebar area; it leaves out every control
// with a margin, also controls that overlap or reach outside the area, and nothing outside the area becomes caption;
// in physical pixels at a fractional scale, neighbouring rectangles still meet.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class CaptionRegionsTests
{
	static readonly CssRect Area = new(0, 0, 954, 48);

	[TestMethod]
	public void WithoutControlsItIsTheWholeArea()
	{
		CollectionAssert.AreEqual(new[] { Area }, CaptionRegions.Of(Area, []).ToArray());
	}

	[TestMethod]
	public void ItLeavesOutEachControlWithAMargin()
	{
		// Two tabs of the page, 8 to 36 DIPs high, at 100 and 200.
		var caption = CaptionRegions.Of(Area, [new CssRect(100, 8, 80, 28), new CssRect(200, 8, 80, 28)]);
		CollectionAssert.AreEqual(
			new[]
			{
				new CssRect(0, 0, 954, 6),
				new CssRect(0, 6, 98, 32), new CssRect(182, 6, 16, 32), new CssRect(282, 6, 672, 32),
				new CssRect(0, 38, 954, 10),
			},
			caption.ToArray());
		foreach (var rect in caption)
		{
			Assert.IsTrue(rect.Intersect(new CssRect(98, 6, 84, 32)).IsEmpty, $"{rect} covers the first tab's margin");
			Assert.IsTrue(rect.Intersect(new CssRect(198, 6, 84, 32)).IsEmpty, $"{rect} covers the second tab's margin");
		}
	}

	[TestMethod]
	public void OverlappingControlsAndControlsReachingOutsideTheAreaLeaveNoCaptionOutsideIt()
	{
		var caption = CaptionRegions.Of(
			Area, [new CssRect(100, 0, 60, 100), new CssRect(140, 0, 60, 100), new CssRect(940, -10, 100, 20)]);
		CollectionAssert.AreEqual(
			new[]
			{
				new CssRect(0, 0, 98, 12), new CssRect(202, 0, 736, 12), new CssRect(0, 12, 98, 36),
				new CssRect(202, 12, 752, 36),
			},
			caption.ToArray());
		foreach (var rect in caption) Assert.AreEqual(rect, Area.Intersect(rect));
	}

	[TestMethod]
	public void InPhysicalPixelsNeighbouringRectanglesStillMeet()
	{
		var caption = CaptionRegions.Physical(
			[new CssRect(0, 0, 98.25, 6), new CssRect(98.25, 0, 100, 6), new CssRect(5, 5, 0.1, 0.1)], 1.5);
		CollectionAssert.AreEqual(new[] { new PhysicalRect(0, 0, 147, 9), new PhysicalRect(147, 0, 150, 9) }, caption);
	}
}
