// The text size (Settings, Accessibility, Text size) zooms WebView2's page in WinUI (measured: at 150 % the page's
// viewport is two thirds of the window's DIPs), so the safe areas are the page's CSS pixels, not DIPs: at 150 % the
// titlebar area ends at the caption buttons less the gap in CSS pixels, the bar is 32 CSS pixels high, and Windows'
// caption leaves the page's controls their clicks (Astra, review of chunk 2, found the DIPs given as CSS pixels).
using System.Globalization;
using Pi.Core;

namespace Pi.UITests;

[TestClass]
[DoNotParallelize]
public sealed class TextScaleTests
{
	[TestMethod]
	public void AtALargerTextSizeTheSafeAreasAreThePagesCssPixelsAndTheCaptionLeavesItsControls()
	{
		const double text = 1.5;
		using var scale = Settings.TextScale(150);
		using var app = PiApp.Launch();
		app.WaitForPage();
		double buttons = app.CaptionButtonsLeft(), width = app.ClientWidth;
		Assert.AreEqual(
			width / text, Number(app.Value("viewport").Split(' ')[0]), 1, "the page's viewport in CSS pixels");
		var area = app.Value("titlebar-area").Split(' ').Select(Number).ToArray();
		Assert.AreEqual(buttons / text - SafeAreas.Gap, area[2], 1);
		Assert.AreEqual(48 / text, area[3], 0.5);
		foreach (var id in new[] { "tab-one", "tab-two", "tab-three" })
			PiApp.Until(() => $"{id} is client", () => app.HitTest(app.Element(id)) == "client");
		var two = app.Element("tab-two");
		var three = app.Element("tab-three");
		Assert.AreEqual("caption", app.HitTest((two.Right + three.X) / 2, two.Y + two.Height / 2), "the empty bar");
	}

	static double Number(string text) => double.Parse(text, CultureInfo.InvariantCulture);
}
