// The safe areas (SafeAreas.cs) and how the caption bar becomes them (`SafeAreas.Measure`): the JSON has the bridge's
// shape (`Values` in `apps/roam/plugins/host-bridge/spec/schemas.ts`), field for field; windowed, the titlebar area runs from
// the leading edge to the caption buttons less the gap, the top inset covers the bar, and the buttons are the
// `window-controls` region; right to left, the buttons and the gap are at the leading edge; with buttons at both ends
// the region ids stay unique (the trailing ones `window-controls-trailing`); with no bar (full screen) the page has the
// whole top edge with no height; a fractional scale's lengths are quantized to quarter CSS pixels, the inset to whole
// ones; equal values are equal safe areas.
using System.Text.Json;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class SafeAreasTests
{
	/// <summary>The tall caption bar at 100 %: 48 DIPs, three 46 DIP buttons at the trailing edge.</summary>
	static readonly CaptionBar Tall = new(48, 0, 138);

	[TestMethod]
	public void TheJsonHasTheBridgesShape()
	{
		var areas = SafeAreas.Measure(1100, Tall);
		var buffer = new MemoryStream();
		using (var writer = new Utf8JsonWriter(buffer)) areas.WriteTo(writer);
		using var json = JsonDocument.Parse(buffer.ToArray());
		var root = json.RootElement;
		// No version: the bridge's messages carry it, around the safe areas.
		CollectionAssert.AreEqual(new[] { "insets", "titlebarArea", "regions" }, Names(root));
		CollectionAssert.AreEqual(new[] { "top", "right", "bottom", "left" }, Names(root.GetProperty("insets")));
		Assert.AreEqual(48, root.GetProperty("insets").GetProperty("top").GetDouble());
		CollectionAssert.AreEqual(new[] { "x", "y", "width", "height" }, Names(root.GetProperty("titlebarArea")));
		var region = root.GetProperty("regions")[0];
		CollectionAssert.AreEqual(new[] { "id", "x", "y", "width", "height" }, Names(region));
		Assert.AreEqual("window-controls", region.GetProperty("id").GetString());
		Assert.AreEqual(962, region.GetProperty("x").GetDouble());
	}

	[TestMethod]
	public void WindowedTheTitlebarAreaRunsFromTheLeadingEdgeToTheCaptionButtons()
	{
		var areas = SafeAreas.Measure(1100, Tall);
		Assert.AreEqual(new Insets(48, 0, 0, 0), areas.Insets);
		Assert.AreEqual(new CssRect(0, 0, 1100 - 138 - SafeAreas.Gap, 48), areas.TitlebarArea);
		CollectionAssert.AreEqual(
			new[] { new Region("window-controls", new CssRect(962, 0, 138, 48)) }, areas.Regions.ToArray());
	}

	[TestMethod]
	public void RightToLeftTheCaptionButtonsAndTheGapAreAtTheLeadingEdge()
	{
		var areas = SafeAreas.Measure(1100, new CaptionBar(48, 138, 0));
		Assert.AreEqual(new CssRect(138 + SafeAreas.Gap, 0, 1100 - 138 - SafeAreas.Gap, 48), areas.TitlebarArea);
		CollectionAssert.AreEqual(
			new[] { new Region("window-controls", new CssRect(0, 0, 138, 48)) }, areas.Regions.ToArray());
	}

	[TestMethod]
	public void WithButtonsAtBothEndsTheRegionIdsStayUnique()
	{
		var areas = SafeAreas.Measure(1100, new CaptionBar(48, 100, 138));
		CollectionAssert.AreEqual(
			new[]
			{
				new Region("window-controls", new CssRect(0, 0, 100, 48)),
				new Region("window-controls-trailing", new CssRect(962, 0, 138, 48)),
			},
			areas.Regions.ToArray());
		Assert.AreEqual(new CssRect(100 + SafeAreas.Gap, 0, 1100 - 238 - 2 * SafeAreas.Gap, 48), areas.TitlebarArea);
	}

	[TestMethod]
	public void WithNoBarThePageHasTheWholeTopEdge()
	{
		foreach (var bar in new CaptionBar?[] { null, new CaptionBar(0, 0, 0) })
		{
			var areas = SafeAreas.Measure(1920, bar);
			Assert.AreEqual(default, areas.Insets);
			Assert.AreEqual(new CssRect(0, 0, 1920, 0), areas.TitlebarArea);
			Assert.AreEqual(0, areas.Regions.Count);
		}
	}

	[TestMethod]
	public void AFractionalScalesLengthsAreQuantizedAndTheInsetRoundedUp()
	{
		// 150 %: the buttons are 207 physical pixels, 138 DIPs; the bar 48.4 DIPs as a scale might give it.
		var areas = SafeAreas.Measure(1000.1, new CaptionBar(48.4, 0, 207 / 1.5));
		Assert.AreEqual(49, areas.Insets.Top);
		Assert.AreEqual(new CssRect(0, 0, 854, 48.5), areas.TitlebarArea);
		Assert.AreEqual(new CssRect(862, 0, 138, 48.5), areas.Regions[0].Rect);
		// Full screen: the width too (3488 physical pixels at 300 %).
		Assert.AreEqual(new CssRect(0, 0, 1162.75, 0), SafeAreas.Measure(3488 / 3.0, null).TitlebarArea);
	}

	[TestMethod]
	public void EqualValuesAreEqualSafeAreas()
	{
		Assert.AreEqual(SafeAreas.Measure(1100, Tall), SafeAreas.Measure(1100, Tall));
		Assert.AreNotEqual(SafeAreas.Measure(1100, Tall), SafeAreas.Measure(1101, Tall));
		Assert.AreNotEqual(SafeAreas.Measure(1100, Tall), SafeAreas.Measure(1100, new CaptionBar(48, 138, 0)));
	}

	static string[] Names(JsonElement element) => element.EnumerateObject().Select(property => property.Name).ToArray();
}
