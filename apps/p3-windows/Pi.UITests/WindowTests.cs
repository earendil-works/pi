// The window as a person uses it, on the stand-in Pi (PiApp.cs drives it). The page loads through the channel and the
// cover goes once it is ready; the values the page shows are those the app measured: the titlebar area from the leading
// edge to the caption buttons less the gap, the top inset the bar's height, the caption buttons the `window-controls`
// region. The page's top bar controls, the one at its trailing end too, stay clear of the caption buttons. Windows' hit
// test answers caption on the empty bar, client on the page's controls and the content, and minimize, maximize (Snap
// Layouts) and close on the caption buttons. A click on a page control reaches the page; a drag on the empty bar moves
// the window, one from a control does not (the control got the press). The values and the caption follow a resize (also
// of the height alone), maximized and back, minimized and back (the page answers none of these changes), and full
// screen (F11, also with the page focused): the whole top edge the page's, no caption buttons, no caption; F11 again,
// windowed as before. A frame inside the page gets no `window.piHost`, and what it posts changes nothing. A reloaded
// document is shown again, with values numbered higher than the document before's. After the page's process ended the
// window signs in again and shows a new document, its values numbered on (the web view stays); after WebView2's browser
// process ended it makes a new web view and shows a new document.
using System.Globalization;
using System.Runtime.CompilerServices;
using FlaUI.Core.WindowsAPI;
using Pi.Core;

namespace Pi.UITests;

[TestClass]
[DoNotParallelize]
public sealed class WindowTests
{
	/// <summary>The tall caption bar's height in DIPs.</summary>
	const double Bar = 48;

	PiApp app = null!;
	IDisposable textSize = null!;

	/// <summary>The app at the default text size (100 %: DIPs are the page's CSS pixels), its page shown.</summary>
	[TestInitialize]
	public void Launch()
	{
		textSize = Settings.TextScale(100);
		app = PiApp.Launch();
		app.WaitForPage();
	}

	[TestCleanup]
	public void Close()
	{
		app.Dispose();
		textSize.Dispose();
	}

	[TestMethod]
	public void ThePageShowsTheSafeAreasTheAppMeasured()
	{
		double buttons = app.CaptionButtonsLeft(), width = app.ClientWidth;
		var area = Numbers(app.Value("titlebar-area"));
		Assert.AreEqual(0, area[0]);
		Assert.AreEqual(0, area[1]);
		Assert.AreEqual(buttons - SafeAreas.Gap, area[2], 1);
		Assert.AreEqual(Bar, area[3]);
		Assert.AreEqual("48 0 0 0", app.Value("insets"));
		var region = app.Value("regions-shown").Split(' ');
		Assert.AreEqual("window-controls", region[0]);
		var rect = region[1..].Select(Number).ToArray();
		Assert.AreEqual(buttons, rect[0], 1);
		Assert.AreEqual(width, rect[0] + rect[2], 1);
		Assert.AreEqual(Bar, rect[3]);
		StringAssert.Contains(app.Value("first"), "\"height\": 48", "the first values, before the page loaded");
	}

	[TestMethod]
	public void ThePagesTopBarControlsStayClearOfTheCaptionButtons()
	{
		double buttons = app.CaptionButtonsLeft();
		var three = app.Element("tab-three");
		Assert.IsTrue(
			three.Right <= buttons - SafeAreas.Gap + 1,
			$"the bar's trailing control {three} reaches the caption buttons at {buttons}");
		Assert.IsTrue(
			three.Right >= buttons - SafeAreas.Gap - 24, $"the bar's trailing control {three} is not at the bar's end");
		foreach (var id in new[] { "tab-one", "tab-two", "tab-three" })
			Assert.IsTrue(app.Element(id).Bottom <= Bar, $"{id} is in the bar's row");
	}

	[TestMethod]
	public void WindowsHitTestAnswersCaptionOnTheEmptyBarClientOnThePageAndTheCaptionButtonsTheirOwn()
	{
		var two = app.Element("tab-two");
		var three = app.Element("tab-three");
		double width = app.ClientWidth;
		Assert.AreEqual("caption", app.HitTest(4, Bar / 2), "the bar's leading edge");
		AssertControlsAreClient();
		Assert.AreEqual("caption", app.HitTest((two.Right + three.X) / 2, Bar / 2), "the empty bar");
		Assert.AreEqual("client", app.HitTest(width / 2, Bar + 40), "the page below the bar");
		CollectionAssert.AreEqual(new[] { "minimize", "maximize", "close" }, CaptionButtons(), "maximize: Snap Layouts");
	}

	[TestMethod]
	public void AClickOnAPageControlReachesThePageAndTheEmptyBarDragsTheWindowButAControlDoesNot()
	{
		var one = app.Element("tab-one");
		app.Click(one);
		app.ValueUntil("clicks", value => value == "1, last tab-one");
		var two = app.Element("tab-two");
		var three = app.Element("tab-three");
		var before = app.Bounds;
		app.Drag((two.Right + three.X) / 2, Bar / 2, -40, 30);
		PiApp.Until(() => "the window moved", () => app.Bounds.Location != before.Location);
		Assert.AreEqual(before.Size, app.Bounds.Size);
		var moved = app.Bounds;
		var (x, y) = PiApp.Center(one);
		app.Drag(x, y, 40, 30);
		// The page got the press: the input arrived, and went to the page, not to the window's caption.
		app.ValueUntil("presses", value => value == "2, last tab-one");
		Assert.AreEqual(moved, app.Bounds, "a drag from a page control does not move the window");
	}

	[TestMethod]
	public void TheValuesAndTheCaptionFollowAResizeAMaximizeAndAMinimize()
	{
		var before = app.Bounds;
		// The answer that showed the page, numbered as its values: UI Automation may still read an earlier one, or none
		// (Opus, Astra, Fable, review of the envelope).
		string answered = app.ValueUntil("answers", value => value.EndsWith($", last {app.Value("sequence")}"));
		int narrower = before.Width - (int)(200 * app.Scale);
		app.Resize(narrower, before.Height);
		PiApp.Until(() => "the window narrower", () => app.Bounds.Width == narrower);
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		// Only the height: the caption's rectangles stay as they were, and so must Windows' answers.
		int lower = before.Height - (int)(150 * app.Scale);
		app.Resize(narrower, lower);
		PiApp.Until(() => "the window lower", () => app.Bounds.Height == lower);
		AssertControlsAreClient();
		app.Maximize();
		PiApp.Until(() => "the window maximized", () => app.Maximized);
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		Assert.AreEqual("caption", app.HitTest(app.Element("tab-three").X - 20, Bar / 2), "the caption follows the area");
		app.Restore();
		PiApp.Until(() => "the window restored", () => !app.Maximized && app.Bounds.Width == narrower);
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		app.Minimize();
		PiApp.Until(() => "the window minimized", () => app.Minimized);
		app.Restore();
		PiApp.Until(() => "the window back", () => !app.Minimized);
		AssertControlsAreClient();
		Assert.AreEqual("caption", app.HitTest(4, Bar / 2));
		// The page answers a show only: no change was (Fable, review of show).
		Assert.AreEqual(answered, app.Value("answers"));
	}

	[TestMethod]
	public void InFullScreenThePageHasTheWholeTopEdgeAndF11BringsTheWindowBack()
	{
		// The page has the keyboard: F11 still reaches the window.
		app.Click(app.Element("tab-one"));
		app.Press(VirtualKeyShort.F11);
		app.ValueUntil(
			"titlebar-area", value => Numbers(value)[3] == 0 && Math.Abs(Numbers(value)[2] - app.ClientWidth) <= 1);
		Assert.AreEqual("0 0 0 0", app.Value("insets"));
		Assert.AreEqual("none", app.Value("regions-shown"));
		Assert.AreEqual("client", app.HitTest(app.ClientWidth / 2, Bar / 2), "no caption in full screen");
		app.Press(VirtualKeyShort.F11);
		app.ValueUntil("titlebar-area", value => Numbers(value)[3] == Bar);
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		Assert.AreEqual("caption", app.HitTest(4, Bar / 2));
		CollectionAssert.AreEqual(new[] { "minimize", "maximize", "close" }, CaptionButtons());
	}

	[TestMethod]
	public void AFrameInsideThePageGetsNoPiHostAndWhatItPostsChangesNothing()
	{
		Assert.AreEqual("none", app.Value("frame-pihost"));
		// The frame posts hello in another version, no controls and ready with the highest number eight times (if
		// WebView2 gives it a channel); were they taken, the page's controls would be caption.
		var posts = app.ValueUntil("frame-posts", value => value is "8" or "nothing: no channel here");
		Console.WriteLine($"the frame posted: {posts}");
		AssertControlsAreClient();
	}

	[TestMethod]
	public void AReloadedDocumentIsShownAgainWithValuesNumberedHigher()
	{
		// The click gives the page the keyboard, where F5 reloads (WebView2's browser keys).
		app.Click(app.Element("tab-one"));
		app.ValueUntil("clicks", value => value == "1, last tab-one");
		long before = long.Parse(app.Value("sequence"), CultureInfo.InvariantCulture);
		app.Press(VirtualKeyShort.F5);
		app.ValueUntil("clicks", value => value == "none");
		// Waited for: the new document may show its first values, numbered 0, before the app took its commit (Opus,
		// Fable, review of the numbers).
		app.ValueUntil("sequence", value => long.Parse(value, CultureInfo.InvariantCulture) > before);
		app.WaitForPage();
		AssertControlsAreClient();
	}

	[TestMethod]
	public void AfterThePagesProcessEndedTheWindowSignsInAgainAndShowsANewDocument()
	{
		app.Click(app.Element("tab-one"));
		app.ValueUntil("clicks", value => value == "1, last tab-one");
		long before = long.Parse(app.Value("sequence"), CultureInfo.InvariantCulture);
		Kill("renderer");
		app.ValueUntil("clicks", value => value == "none");
		// The web view stays: its numbers go on, also across the sign-in.
		app.ValueUntil("sequence", value => long.Parse(value, CultureInfo.InvariantCulture) > before);
		app.WaitForPage();
		AssertControlsAreClient();
	}

	[TestMethod]
	public void AfterWebView2sBrowserProcessEndedTheWindowMakesANewWebViewAndShowsANewDocument()
	{
		app.Click(app.Element("tab-one"));
		app.ValueUntil("clicks", value => value == "1, last tab-one");
		int browser = Kill("browser");
		PiApp.Until(
			() => "a new browser process",
			() => app.WebViewProcesses().Any(process => process.Kind == "browser" && process.Id != browser));
		app.ValueUntil("clicks", value => value == "none");
		app.WaitForPage();
		AssertControlsAreClient();
	}

	/// <summary>
	/// Waits until the page's values match the window: the titlebar area up to the caption buttons, the viewport.
	/// </summary>
	void AssertValuesMatchTheWindow() =>
		app.ValueUntil("titlebar-area", value =>
			Math.Abs(Numbers(value)[2] - (app.CaptionButtonsLeft() - SafeAreas.Gap)) <= 1 &&
			Math.Abs(Number(app.Value("viewport").Split(' ')[0]) - app.ClientWidth) <= 1);

	/// <summary>Windows answers client on each of the page's top bar controls (once the page reported them).</summary>
	void AssertControlsAreClient([CallerLineNumber] int line = 0)
	{
		foreach (var id in new[] { "tab-one", "tab-two", "tab-three" })
			PiApp.Until(
				() => $"{id} is client (line {line}: Windows answers {app.HitTest(app.Element(id))} " +
					$"at {app.Element(id)}, the page shows {app.Value("titlebar-area")}, the window {app.ClientWidth} wide)",
				() => app.HitTest(app.Element(id)) == "client");
	}

	/// <summary>What Windows' hit test answers in the middle of each third of the caption buttons.</summary>
	string[] CaptionButtons()
	{
		double buttons = app.CaptionButtonsLeft(), width = app.ClientWidth;
		return [.. new[] { 0.5, 1.5, 2.5 }
			.Select(third => app.HitTest(buttons + (width - buttons) * third / 3, Bar / 2))];
	}

	/// <summary>
	/// Ends the app's WebView2 process of <paramref name="kind"/> (<c>browser</c>, <c>renderer</c>); its id.
	/// </summary>
	int Kill(string kind)
	{
		var process = app.WebViewProcesses().First(process => process.Kind == kind);
		System.Diagnostics.Process.GetProcessById(process.Id).Kill();
		return process.Id;
	}

	static double Number(string text) => double.Parse(text, CultureInfo.InvariantCulture);

	static double[] Numbers(string text) => [.. text.Split(' ').Select(Number)];
}
