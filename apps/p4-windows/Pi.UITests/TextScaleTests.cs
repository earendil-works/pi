// The text size (Settings, Accessibility, Text size) zooms WebView2's page in WinUI (measured: at 150 % the page's
// viewport is two thirds of the window's DIPs), so the safe areas are the page's CSS pixels, not DIPs: at 150 % the
// titlebar area ends at the caption buttons less the gap in CSS pixels, the bar is 32 CSS pixels high, the page's
// control under the pointer stays client, the pointer reaches the page in CSS pixels, and the pointer resting on the
// empty bar is caption at its own pixel (Astra, review of chunk 2, found the DIPs given as CSS pixels).
using Pi.Core;

namespace Pi.UITests;

[TestClass]
[DoNotParallelize]
public sealed class TextScaleTests
{
	[TestMethod]
	public void AtALargerTextSizeTheSafeAreasAreThePagesCssPixelsAndTheCaptionFollowsThePointer()
	{
		const double text = 1.5;
		using var scale = Settings.TextScale(150);
		using var app = PiApp.LaunchWithDevTools();
		app.WaitForPage();
		using var devTools = app.DevTools();
		var page = StandIn.Watch(devTools);
		double buttons = app.CaptionButtonsLeft(), width = app.ClientWidth;
		Assert.AreEqual(width / text, page.ViewportWidth, 1, "the page's viewport in CSS pixels");
		var area = page.Values()!.TitlebarArea;
		Assert.AreEqual(buttons / text - SafeAreas.Gap, area.Width, 1);
		Assert.AreEqual(48 / text, area.Height, 0.5);
		// The pointer is given in CSS pixels, the DIPs over the text scale: on the control, the page answers it as its
		// control, and it stays client under the pointer (Astra, review of the migration, round 13: tested away from it).
		var (cx, cy) = PiApp.Center(app.Control());
		app.Hover(cx, cy);
		PointerAt(page, cx / text, cy / text);
		app.AssertUncoveredFor(0.5, "the pointer on the control");
		Assert.AreEqual("client", app.HitTest(cx, cy), "the control under the pointer");
		// The empty bar near its end, in DIPs: the area's CSS pixels times the text scale.
		double x = (area.X + area.Width * 0.75) * text, y = 24;
		app.Hover(x, y);
		PointerAt(page, x / text, y / text);
		PiApp.Until(() => "caption under the pointer", () => app.HitTest(x, y) == "caption");
		Assert.AreEqual("client", app.HitTest(x + 4, y), "the empty bar beside the pointer");
	}

	/// <summary>
	/// Waits until the page got the pointer at (<paramref name="x"/>, <paramref name="y"/>), in CSS pixels.
	/// </summary>
	static void PointerAt(StandIn page, double x, double y) => PiApp.Until(
		() => $"the page's pointer at {x:0.#}, {y:0.#} (last: {page.Latest("pointer")?["at"]?.ToJsonString()})",
		() => page.Latest("pointer")?["at"] is { } at &&
			Math.Abs((double)at["x"]! - x) < 1 && Math.Abs((double)at["y"]! - y) < 1);
}
