// The window as a person uses it, on the stand-in Pi (PiApp.cs drives it). The page loads through the channel and the
// cover goes once it is ready; the values the page shows are those the app measured: the titlebar area from the leading
// edge to the caption buttons less the gap, the top inset the bar's height, the caption buttons the `window-controls`
// region. The page's top bar controls, the one at its trailing end too, stay clear of the caption buttons. Windows' hit
// test answers caption on the empty bar, client on the page's controls and the content, and minimize, maximize (Snap
// Layouts) and close on the caption buttons. A click on a page control reaches the page; a drag on the empty bar moves
// the window, one from a control does not (the control got the press). The values and the caption follow a resize (also
// of the height alone), maximized and back, minimized and back (the page answers none of these changes), and full
// screen (F11, also with the page focused): the whole top edge the page's, no caption buttons, no caption, and the
// stand-in's bar clipped to nothing takes no key; F11 again, windowed as before. A frame inside the page gets no
// `window.piHost`, and what it posts changes nothing. A reloaded document stays covered until it said ready with its
// own number (its own answers held back through DevTools: covered with none, with the document before's number and with
// the first values', shown with its own). A covered page gets no key (a hello in another version covers it), and gets
// the keyboard back once shown. After the page's process ended the window signs in again (a new owner link, no reload)
// and shows a new document, its values numbered on (the web view stays); after WebView2's browser process ended it
// makes a new web view, signs in again and shows a new document.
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

	PiApp? app;
	IDisposable? textSize;

	/// <summary>
	/// The app at the default text size (100 %: DIPs are the page's CSS pixels), with DevTools, its page shown.
	/// </summary>
	[TestInitialize]
	public void Launch()
	{
		textSize = Settings.TextScale(100);
		try
		{
			app = PiApp.LaunchWithDevTools();
			app.WaitForPage();
		}
		catch
		{
			Close();
			throw;
		}
	}

	/// <summary>The app closed and the person's text size back, whatever failed (Astra, review round 1).</summary>
	[TestCleanup]
	public void Close()
	{
		try
		{
			app?.Dispose();
		}
		finally
		{
			app = null;
			textSize?.Dispose();
			textSize = null;
		}
	}

	/// <summary>The launched app.</summary>
	PiApp App => app!;

	[TestMethod]
	public void ThePageShowsTheSafeAreasTheAppMeasured()
	{
		double buttons = App.CaptionButtonsLeft(), width = App.ClientWidth;
		var area = Numbers(App.Value("titlebar-area"));
		Assert.AreEqual(0, area[0]);
		Assert.AreEqual(0, area[1]);
		Assert.AreEqual(buttons - SafeAreas.Gap, area[2], 1);
		Assert.AreEqual(Bar, area[3]);
		Assert.AreEqual("48 0 0 0", App.Value("insets"));
		var region = App.Value("regions-shown").Split(' ');
		Assert.AreEqual("window-controls", region[0]);
		var rect = region[1..].Select(Number).ToArray();
		Assert.AreEqual(buttons, rect[0], 1);
		Assert.AreEqual(width, rect[0] + rect[2], 1);
		Assert.AreEqual(Bar, rect[3]);
		StringAssert.Contains(App.Value("first"), "\"height\": 48", "the first values, before the page loaded");
	}

	[TestMethod]
	public void ThePagesTopBarControlsStayClearOfTheCaptionButtons()
	{
		double buttons = App.CaptionButtonsLeft();
		var three = App.Element("tab-three");
		Assert.IsTrue(
			three.Right <= buttons - SafeAreas.Gap + 1,
			$"the bar's trailing control {three} reaches the caption buttons at {buttons}");
		Assert.IsTrue(
			three.Right >= buttons - SafeAreas.Gap - 24, $"the bar's trailing control {three} is not at the bar's end");
		foreach (var id in new[] { "tab-one", "tab-two", "tab-three" })
			Assert.IsTrue(App.Element(id).Bottom <= Bar, $"{id} is in the bar's row");
	}

	[TestMethod]
	public void WindowsHitTestAnswersCaptionOnTheEmptyBarClientOnThePageAndTheCaptionButtonsTheirOwn()
	{
		var two = App.Element("tab-two");
		var three = App.Element("tab-three");
		double width = App.ClientWidth;
		Assert.AreEqual("caption", App.HitTest(4, Bar / 2), "the bar's leading edge");
		AssertControlsAreClient();
		Assert.AreEqual("caption", App.HitTest((two.Right + three.X) / 2, Bar / 2), "the empty bar");
		Assert.AreEqual("client", App.HitTest(width / 2, Bar + 40), "the page below the bar");
		CollectionAssert.AreEqual(new[] { "minimize", "maximize", "close" }, CaptionButtons(), "maximize: Snap Layouts");
	}

	[TestMethod]
	public void AClickOnAPageControlReachesThePageAndTheEmptyBarDragsTheWindowButAControlDoesNot()
	{
		var one = App.Element("tab-one");
		App.Click(one);
		App.ValueUntil("clicks", value => value == "1, last tab-one");
		var two = App.Element("tab-two");
		var three = App.Element("tab-three");
		var before = App.Bounds;
		App.Drag((two.Right + three.X) / 2, Bar / 2, -40, 30);
		PiApp.Until(() => "the window moved", () => App.Bounds.Location != before.Location);
		Assert.AreEqual(before.Size, App.Bounds.Size);
		var moved = App.Bounds;
		var (x, y) = PiApp.Center(one);
		App.Drag(x, y, 40, 30);
		// The page got the press: the input arrived, and went to the page, not to the window's caption.
		App.ValueUntil("presses", value => value == "2, last tab-one");
		Assert.AreEqual(moved, App.Bounds, "a drag from a page control does not move the window");
	}

	[TestMethod]
	public void TheValuesAndTheCaptionFollowAResizeAMaximizeAndAMinimize()
	{
		var before = App.Bounds;
		// The answer that showed the page, numbered as its values: UI Automation may still read an earlier one, or none
		// (Opus, Astra, Fable, review of the envelope).
		string answered = App.ValueUntil("answers", value => value.EndsWith($", last {App.Value("sequence")}"));
		int narrower = before.Width - (int)(200 * App.Scale);
		App.Resize(narrower, before.Height);
		PiApp.Until(() => "the window narrower", () => App.Bounds.Width == narrower);
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		// Only the height: the caption's rectangles stay as they were, and so must Windows' answers.
		int lower = before.Height - (int)(150 * App.Scale);
		App.Resize(narrower, lower);
		PiApp.Until(() => "the window lower", () => App.Bounds.Height == lower);
		AssertControlsAreClient();
		App.Maximize();
		PiApp.Until(() => "the window maximized", () => App.Maximized);
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		Assert.AreEqual("caption", App.HitTest(App.Element("tab-three").X - 20, Bar / 2), "the caption follows the area");
		App.Restore();
		PiApp.Until(() => "the window restored", () => !App.Maximized && App.Bounds.Width == narrower);
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		App.Minimize();
		PiApp.Until(() => "the window minimized", () => App.Minimized);
		App.Restore();
		PiApp.Until(() => "the window back", () => !App.Minimized);
		AssertControlsAreClient();
		Assert.AreEqual("caption", App.HitTest(4, Bar / 2));
		// The page answers a show only: no change was (Fable, review of show).
		Assert.AreEqual(answered, App.Value("answers"));
	}

	[TestMethod]
	public void InFullScreenThePageHasTheWholeTopEdgeAndF11BringsTheWindowBack()
	{
		// The page has the keyboard: F11 still reaches the window.
		App.Click(App.Element("tab-one"));
		App.Press(VirtualKeyShort.F11);
		App.ValueUntil(
			"titlebar-area", value => Numbers(value)[3] == 0 && Math.Abs(Numbers(value)[2] - App.ClientWidth) <= 1);
		Assert.AreEqual("0 0 0 0", App.Value("insets"));
		Assert.AreEqual("none", App.Value("regions-shown"));
		Assert.AreEqual("client", App.HitTest(App.ClientWidth / 2, Bar / 2), "no caption in full screen");
		// The bar is clipped to nothing: the button focused before keeps no focus and no key reaches the bar (Astra,
		// review round 5: Space still clicked the hidden "One", Tab reached its siblings).
		using var devTools = App.DevTools();
		const string barHasFocus = "document.getElementById('bar').contains(document.activeElement)";
		PiApp.Until(() => "the hidden bar without the focus", () => devTools.Evaluate(barHasFocus) == "false");
		App.Press(VirtualKeyShort.SPACE);
		App.Press(VirtualKeyShort.TAB);
		App.Press(VirtualKeyShort.SPACE);
		App.Press(VirtualKeyShort.F11);
		App.ValueUntil("titlebar-area", value => Numbers(value)[3] == Bar);
		// The keys came before the F11 that brought the bar back: had one reached it, the page would have counted it.
		Assert.AreEqual("1, last tab-one", App.Value("clicks"), "a key reached the hidden bar");
		AssertValuesMatchTheWindow();
		AssertControlsAreClient();
		Assert.AreEqual("caption", App.HitTest(4, Bar / 2));
		CollectionAssert.AreEqual(new[] { "minimize", "maximize", "close" }, CaptionButtons());
	}

	[TestMethod]
	public void AFrameInsideThePageGetsNoPiHostAndWhatItPostsChangesNothing()
	{
		Assert.AreEqual("none", App.Value("frame-pihost"));
		// The frame posts hello in another version, no controls and ready with the highest number eight times; were they
		// taken, the page's controls would be caption. WebView2 gives a frame on the page's origin the channel: a frame
		// that posted nothing would test nothing (Opus, review round 1).
		App.ValueUntil("frame-posts", value => value == "8");
		AssertControlsAreClient();
	}

	[TestMethod]
	public void AReloadedDocumentStaysCoveredUntilItSaidReadyWithItsOwnNumber()
	{
		long before = Whole(App.Value("sequence"));
		using var devTools = App.DevTools();
		// The new document's own answers are held back; the test answers for it (Astra, review round 1: a reload that
		// never raised the cover passed).
		devTools.OnEveryDocument(HoldBackReady);
		devTools.Evaluate("setTimeout(() => location.reload(), 0)");
		PiApp.Until(
			() => "the new document's ready held back",
			() => devTools.Evaluate("window.piTest?.held.length ?? 0") != "0");
		PiApp.Until(
			() => "the new document asked with a higher number",
			() => Whole(devTools.Evaluate("window.piHost?.sequence ?? 0")) > before);
		long current = Whole(devTools.Evaluate("window.piHost.sequence"));
		App.AssertCoveredFor(1, "no ready of the new document came");
		PostReady(devTools, before);
		App.AssertCoveredFor(1, "a ready numbered as the document before's");
		PostReady(devTools, 0);
		App.AssertCoveredFor(1, "a ready numbered as the first values");
		PostReady(devTools, current);
		App.WaitForPage();
		AssertControlsAreClient();
	}

	[TestMethod]
	public void ACoveredPageGetsNoKeyAndGetsTheKeyboardBackOnceShown()
	{
		App.Click(App.Element("tab-one"));
		App.ValueUntil("clicks", value => value == "1, last tab-one");
		using var devTools = App.DevTools();
		// A hello in another version (an apply of the bridge plugin) covers the page; its focused button stays focused.
		devTools.Evaluate(
			$"window.chrome.webview.postMessage({{ kind: 'hello', version: {HostBridge.Version + 1} }})");
		App.WaitForCover();
		// The mechanism: the covered page has no keyboard (Opus, review round 4).
		PiApp.Until(
			() => "the covered page without the keyboard", () => devTools.Evaluate("document.hasFocus()") == "false");
		// A person's keys: Space reaches no button, and Tab moves into no page control (Astra, review round 4: Tab was
		// never pressed, so the web view's leaving the tab order was untested). A key's effect has no event to wait for:
		// it gets a second, far more than any key took in these tests.
		App.Press(VirtualKeyShort.TAB);
		App.Press(VirtualKeyShort.SPACE);
		Thread.Sleep(1000);
		Assert.AreEqual("false", devTools.Evaluate("document.hasFocus()"), "Tab moved into the covered page");
		Assert.AreEqual("1, last tab-one", App.Value("clicks"), "a key reached the covered page (Astra, review round 1)");
		PostReady(devTools, Whole(devTools.Evaluate("window.piHost.sequence")));
		App.WaitForPage();
		App.Press(VirtualKeyShort.SPACE);
		App.ValueUntil("clicks", value => value == "2, last tab-one");
	}

	[TestMethod]
	public void AfterThePagesProcessEndedTheWindowSignsInAgainAndShowsANewDocument()
	{
		App.Click(App.Element("tab-one"));
		App.ValueUntil("clicks", value => value == "1, last tab-one");
		long before = long.Parse(App.Value("sequence"), CultureInfo.InvariantCulture);
		string signIn = App.Value("sign-in");
		Kill("renderer");
		App.ValueUntil("clicks", value => value == "none");
		// A sign-in, with a new owner link, not a reload of the page there (Astra, review round 1).
		App.ValueUntil("sign-in", value => value != signIn);
		// The web view stays: its numbers go on, also across the sign-in.
		App.ValueUntil("sequence", value => long.Parse(value, CultureInfo.InvariantCulture) > before);
		App.WaitForPage();
		AssertControlsAreClient();
	}

	[TestMethod]
	public void AfterWebView2sBrowserProcessEndedTheWindowMakesANewWebViewAndShowsANewDocument()
	{
		App.Click(App.Element("tab-one"));
		App.ValueUntil("clicks", value => value == "1, last tab-one");
		string signIn = App.Value("sign-in");
		int browser = Kill("browser");
		PiApp.Until(
			() => "a new browser process",
			() => App.WebViewProcesses().Any(process => process.Kind == "browser" && process.Id != browser));
		App.ValueUntil("clicks", value => value == "none");
		App.ValueUntil("sign-in", value => value != signIn);
		App.WaitForPage();
		AssertControlsAreClient();
	}

	/// <summary>
	/// Waits until the page's values match the window: the titlebar area up to the caption buttons, the viewport.
	/// </summary>
	void AssertValuesMatchTheWindow() =>
		App.ValueUntil("titlebar-area", value =>
			Math.Abs(Numbers(value)[2] - (App.CaptionButtonsLeft() - SafeAreas.Gap)) <= 1 &&
			Math.Abs(Number(App.Value("viewport").Split(' ')[0]) - App.ClientWidth) <= 1);

	/// <summary>Windows answers client on each of the page's top bar controls (once the page reported them).</summary>
	void AssertControlsAreClient([CallerLineNumber] int line = 0)
	{
		foreach (var id in new[] { "tab-one", "tab-two", "tab-three" })
			PiApp.Until(
				() => $"{id} is client (line {line}: Windows answers {App.HitTest(App.Element(id))} " +
					$"at {App.Element(id)}, the page shows {App.Value("titlebar-area")}, the window {App.ClientWidth} wide)",
				() => App.HitTest(App.Element(id)) == "client");
	}

	/// <summary>What Windows' hit test answers in the middle of each third of the caption buttons.</summary>
	string[] CaptionButtons()
	{
		double buttons = App.CaptionButtonsLeft(), width = App.ClientWidth;
		return [.. new[] { 0.5, 1.5, 2.5 }
			.Select(third => App.HitTest(buttons + (width - buttons) * third / 3, Bar / 2))];
	}

	/// <summary>
	/// Ends the app's WebView2 process of <paramref name="kind"/> (<c>browser</c>, <c>renderer</c>); its id.
	/// </summary>
	int Kill(string kind)
	{
		var process = App.WebViewProcesses().First(process => process.Kind == kind);
		System.Diagnostics.Process.GetProcessById(process.Id).Kill();
		return process.Id;
	}

	/// <summary>
	/// Held back at the start of every document: the page's own <c>ready</c>, its number kept in
	/// <c>window.piTest.held</c>, and the bridge's post at <c>window.piTest.post</c> for the test to answer with.
	/// </summary>
	const string HoldBackReady = """
		(() => {
			const webview = window.chrome?.webview;
			if (window !== window.top || webview === undefined) return;
			const post = webview.postMessage.bind(webview);
			window.piTest = { held: [], post };
			webview.postMessage = (message) => {
				if (message?.kind === "ready") window.piTest.held.push(message.sequence);
				else post(message);
			};
		})();
		""";

	/// <summary>Posts <c>ready</c> numbered <paramref name="sequence"/> as the page would, through DevTools.</summary>
	static void PostReady(DevTools devTools, long sequence) => devTools.Evaluate(
		$"(window.piTest?.post ?? window.chrome.webview.postMessage.bind(window.chrome.webview))" +
			$"({{ kind: 'ready', version: {HostBridge.Version}, sequence: {sequence} }})");

	static double Number(string text) => double.Parse(text, CultureInfo.InvariantCulture);

	static long Whole(string text) => long.Parse(text, CultureInfo.InvariantCulture);

	static double[] Numbers(string text) => [.. text.Split(' ').Select(Number)];
}
