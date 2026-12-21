// The window as a person uses it, on the stand-in Pi (PiApp.cs drives it; the page, the host bridge's shared stand-in,
// is read through DevTools: StandIn.cs). The page loads through the channel and the cover goes once it is ready; the
// values the page shows are those the app measured: the titlebar area from the leading edge to the caption buttons less
// the gap, the top inset the bar's height, the caption buttons the `window-controls` region; the page's top bar stays
// clear of the caption buttons. Windows' hit test (ERNDL-1474, section 6): while the page is shown, caption only at the
// pixel the pointer rests on in the bar's drag region once the page answered it free, client on the page's control
// (also with the pointer on it), on the bar away from the pointer and on the content, and minimize, maximize (Snap
// Layouts) and close on the caption buttons; while the cover is up, the whole titlebar area is caption. A click on the
// control reaches the page; a drag from the empty bar moves the window, one from the control does not (the control got
// the press). The values and the caption follow a resize (also of the height alone), maximized and back, minimized and
// back (no hello for any of these changes), and full screen (F11, also with the page focused): the whole top edge the
// page's, no caption buttons, no caption also under the pointer; F11 again, windowed as before. A frame inside the page
// gets none of the app's messages, and what it posts changes nothing. A reloaded document stays covered until it said
// ready to its own hello (its own answers held back through DevTools: covered with none, with the document before's
// number and with 0, shown with its own). A covered page gets no key (a hello in another version covers it), and gets
// the keyboard back once shown after a new handshake, the element it had focused focused again. A covered page is out
// of UI Automation's reach, inert, and a new document under the cover from its start; shown, it is back, and the bar
// drags under the resting pointer. A covered page's modal dialogs, open before and opened under the cover, are out of
// reach, back once shown; the focus comes back inside a shadow root, a focus the page gives once shown is kept, and an
// element that went gets nothing. The window and its cover follow the page's appearance, the preference not the scheme.
// Recovery (ERNDL-1185): after the page's process ended the window reloads the document there (no sign-in, the route
// kept) and shows it, its numbers going on (the web view stays); after WebView2's browser process ended it makes a new
// web view, which loads the route and shows it, no sign-in; a page whose process ends again before it was shown is the
// fallback, whose Reload signs in and loads the route, also when the page held the app's hello as it ended (the
// script under way ends after the process's end, as one that ran), and a page that does not say ready for 8 s offers
// Show anyway, which shows it with the bridge silent until the page's next hello. A launch keeps the sign-in it
// redeemed, and Back from the root to the sign-in's document is cancelled, the page still shown. A sign-in the Pi
// refuses is forgotten at the next sign-in and a fresh one redeemed. A page with no sign-in (signed out: the stand-in's
// page with no sign-in) is covered, signed out, before it renders and after its ready, with Sign in, which redeems a
// new one and shows the page again.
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
	IDisposable? theme;
	DevTools? devTools;
	StandIn? page;

	/// <summary>
	/// The app at the default text size (100 %: DIPs are the page's CSS pixels) and in light mode, with DevTools, its
	/// page shown and watched.
	/// </summary>
	[TestInitialize]
	public void Launch()
	{
		textSize = Settings.TextScale(100);
		try
		{
			theme = Settings.AppsTheme(false);
			app = PiApp.LaunchWithDevTools();
			app.WaitForPage();
			devTools = app.DevTools();
			page = StandIn.Watch(devTools);
		}
		catch
		{
			Close();
			throw;
		}
	}

	/// <summary>The app closed and the person's settings back, whatever failed (Astra, review round 1).</summary>
	[TestCleanup]
	public void Close()
	{
		try
		{
			devTools?.Dispose();
			app?.Dispose();
		}
		finally
		{
			devTools = null;
			app = null;
			theme?.Dispose();
			theme = null;
			textSize?.Dispose();
			textSize = null;
		}
	}

	/// <summary>The launched app.</summary>
	PiApp App => app!;

	/// <summary>Its page.</summary>
	StandIn Page => page!;

	[TestMethod]
	public void ThePageShowsTheSafeAreasTheAppMeasured()
	{
		double buttons = App.CaptionButtonsLeft(), width = App.ClientWidth;
		var values = Page.Values()!;
		Assert.AreEqual(0, values.TitlebarArea.X);
		Assert.AreEqual(0, values.TitlebarArea.Y);
		Assert.AreEqual(buttons - SafeAreas.Gap, values.TitlebarArea.Width, 1);
		Assert.AreEqual(Bar, values.TitlebarArea.Height);
		Assert.AreEqual(new Insets(Bar, 0, 0, 0), values.Insets);
		// The regions, which the page does not show: as the app gave them in a new handshake.
		Page.Handshake();
		var region = Page.Regions().Single().Split(' ');
		Assert.AreEqual("window-controls", region[0]);
		var rect = region[1..].Select(Number).ToArray();
		Assert.AreEqual(buttons, rect[0], 1);
		Assert.AreEqual(width, rect[0] + rect[2], 1);
		Assert.AreEqual(Bar, rect[3]);
	}

	[TestMethod]
	public void ThePagesTopBarStaysClearOfTheCaptionButtons()
	{
		double buttons = App.CaptionButtonsLeft();
		var bar = Number(page!.DevTools.Evaluate("document.querySelector('.bar').getBoundingClientRect().right"));
		Assert.AreEqual(buttons - SafeAreas.Gap, bar, 1, "the bar ends where the titlebar area does");
		var control = App.Control();
		Assert.IsTrue(control.Right <= buttons - SafeAreas.Gap, $"the control {control} reaches the caption buttons");
		Assert.IsTrue(control.Bottom <= Bar, $"the control {control} is in the bar's row");
	}

	[TestMethod]
	public void WindowsHitTestAnswersCaptionOnlyWhereThePointerRestsOnTheDragRegion()
	{
		var (x, y) = EmptyBar();
		double width = App.ClientWidth;
		App.Hover(width / 2, Bar + 100);
		Assert.AreEqual("client", App.HitTest(x, y), "the empty bar away from the pointer");
		App.Hover(x, y);
		PiApp.Until(() => "caption under the pointer", () => App.HitTest(x, y) == "caption");
		Assert.AreEqual("client", App.HitTest(x + 4, y), "the empty bar beside the pointer");
		Assert.AreEqual("client", App.HitTest(4, Bar / 2), "the bar's leading edge");
		AssertControlIsClient();
		Assert.AreEqual("client", App.HitTest(width / 2, Bar + 40), "the page below the bar");
		CollectionAssert.AreEqual(new[] { "minimize", "maximize", "close" }, CaptionButtons(), "maximize: Snap Layouts");
		// The pointer on the control: the page's.
		var (cx, cy) = PiApp.Center(App.Control());
		App.Hover(cx, cy);
		PiApp.Until(() => "the empty bar client once the pointer left", () => App.HitTest(x, y) == "client");
		App.AssertUncoveredFor(0.5, "the pointer on the control");
		Assert.AreEqual("client", App.HitTest(cx, cy), "the control under the pointer");
	}

	[TestMethod]
	public void WhileTheCoverIsUpTheWholeTitlebarAreaIsCaption()
	{
		var (x, y) = EmptyBar();
		var (cx, cy) = PiApp.Center(App.Control());
		App.Hover(App.ClientWidth / 2, Bar + 100);
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		PiApp.Until(() => "the empty bar caption", () => App.HitTest(x, y) == "caption");
		Assert.AreEqual("caption", App.HitTest(cx, cy), "where the control is, under the cover");
		Assert.AreEqual("client", App.HitTest(App.ClientWidth / 2, Bar + 40), "below the bar");
		// A new handshake shows the page again: its control is its own again.
		Page.Handshake();
		App.WaitForPage();
		AssertControlIsClient();
	}

	[TestMethod]
	public void AClickOnTheControlReachesThePageAndTheEmptyBarDragsTheWindowButTheControlDoesNot()
	{
		App.Click(App.Control());
		Page.ClicksUntil(1);
		var (x, y) = EmptyBar();
		var before = App.Bounds;
		App.Hover(x, y);
		PiApp.Until(() => "caption under the pointer", () => App.HitTest(x, y) == "caption");
		App.Drag(x, y, -40, 30);
		PiApp.Until(() => "the window moved", () => App.Bounds.Location != before.Location);
		Assert.AreEqual(before.Size, App.Bounds.Size);
		var moved = App.Bounds;
		var (cx, cy) = PiApp.Center(App.Control());
		App.Drag(cx, cy, 40, 30);
		// The page got the press: the input arrived, and went to the page, not to the window's caption.
		PiApp.Until(() => $"the second press (last: {Page.Presses})", () => Page.Presses == 2);
		Assert.AreEqual(moved, App.Bounds, "a drag from the control does not move the window");
	}

	[TestMethod]
	public void TheValuesAndTheCaptionFollowAResizeAMaximizeAndAMinimize()
	{
		var before = App.Bounds;
		long asked = Page.Handshake();
		App.WaitForPage();
		int narrower = before.Width - (int)(200 * App.Scale);
		App.Resize(narrower, before.Height);
		PiApp.Until(() => "the window narrower", () => App.Bounds.Width == narrower);
		AssertValuesMatchTheWindow();
		AssertControlIsClient();
		// Only the height: the values stay as they were, and so must Windows' answers.
		int lower = before.Height - (int)(150 * App.Scale);
		App.Resize(narrower, lower);
		PiApp.Until(() => "the window lower", () => App.Bounds.Height == lower);
		AssertControlIsClient();
		App.Maximize();
		PiApp.Until(() => "the window maximized", () => App.Maximized);
		AssertValuesMatchTheWindow();
		AssertControlIsClient();
		AssertCaptionUnderThePointer();
		App.Restore();
		PiApp.Until(() => "the window restored", () => !App.Maximized && App.Bounds.Width == narrower);
		AssertValuesMatchTheWindow();
		AssertControlIsClient();
		App.Minimize();
		PiApp.Until(() => "the window minimized", () => App.Minimized);
		App.Restore();
		PiApp.Until(() => "the window back", () => !App.Minimized);
		AssertControlIsClient();
		AssertCaptionUnderThePointer();
		// A change of the values is sent as `values`, never as a hello the page would have to answer (Fable, review of
		// show).
		Assert.AreEqual(asked, Page.Asked);
		Assert.IsNotNull(Page.Latest("values"), "the changes reached the page");
	}

	[TestMethod]
	public void InFullScreenThePageHasTheWholeTopEdgeAndF11BringsTheWindowBack()
	{
		// The page has the keyboard: F11 still reaches the window.
		App.Click(App.Control());
		App.Press(VirtualKeyShort.F11);
		Page.ValuesUntil(values =>
			values.TitlebarArea.Height == 0 && Math.Abs(values.TitlebarArea.Width - App.ClientWidth) <= 1);
		Assert.AreEqual(new Insets(0, 0, 0, 0), Page.Values()!.Insets);
		CollectionAssert.AreEqual(Array.Empty<string>(), Page.Regions(), "no caption buttons");
		var (x, y) = EmptyBar();
		App.Hover(x, y);
		App.AssertUncoveredFor(0.5, "the pointer rests on the bar");
		Assert.AreEqual("client", App.HitTest(x, y), "no caption in full screen, also under the pointer");
		Assert.AreEqual("client", App.HitTest(App.ClientWidth / 2, Bar / 2));
		App.Press(VirtualKeyShort.F11);
		Page.ValuesUntil(values => values.TitlebarArea.Height == Bar);
		AssertValuesMatchTheWindow();
		AssertControlIsClient();
		AssertCaptionUnderThePointer();
		CollectionAssert.AreEqual(new[] { "minimize", "maximize", "close" }, CaptionButtons());
	}

	[TestMethod]
	public void AFrameInsideThePageGetsNoneOfTheAppsMessagesAndWhatItPostsChangesNothing()
	{
		// The frame, on the Pi's origin, posts a hello in another version, a ready with the highest number and a bye
		// eight times over two seconds, and counts the app's messages it got; were the posts taken, the page would be
		// covered. WebView2 gives a frame on the page's origin the channel: a frame that posted nothing would test
		// nothing (Opus, review round 1); one not on the Pi's origin would test only the origin check (Opus, review of
		// the migration, round 2).
		Page.DevTools.Evaluate(Frame);
		App.AssertUncoveredFor(2.5, "a frame's messages");
		Assert.AreEqual("8", Page.DevTools.Evaluate("document.getElementById('test-frame').contentWindow.posts"));
		// A change of the values reaches the page, never the frame.
		var bounds = App.Bounds;
		App.Resize(bounds.Width - (int)(100 * App.Scale), bounds.Height);
		PiApp.Until(() => "the page's change", () => Page.Latest("values") is not null);
		Assert.AreEqual("0", Page.DevTools.Evaluate("document.getElementById('test-frame').contentWindow.got"));
		AssertControlIsClient();
	}

	[TestMethod]
	public void AReloadedDocumentStaysCoveredUntilItSaidReadyToItsOwnHello()
	{
		long before = Page.Handshake();
		App.WaitForPage();
		// The new document's own answers are held back; the test answers for it (Astra, review round 1: a reload that
		// never raised the cover passed).
		Page.DevTools.OnEveryDocument(HoldBackReady);
		Page.DevTools.Evaluate("setTimeout(() => location.reload(), 0)");
		// Asked by its own hello and the commit's, it answered the latest of them.
		PiApp.Until(
			() => "the new document's ready to its latest hello held back",
			() => Page.Asked > before &&
				Number(Page.DevTools.Evaluate("Math.max(0, ...(window.piTest?.held ?? []))")) >= Page.Asked);
		long current = Page.Asked;
		App.AssertCoveredFor(1, "no ready of the new document came");
		Page.Post(Ready(before));
		App.AssertCoveredFor(1, "a ready numbered as the document before's");
		Page.Post(Ready(0));
		App.AssertCoveredFor(1, "a ready numbered 0");
		Page.Post(Ready(current));
		App.WaitForPage();
		AssertControlIsClient();
	}

	[TestMethod]
	public void ACoveredPageIsOutOfUIAutomationsReachANewDocumentFromItsStartAndShownItIsBack()
	{
		Assert.IsTrue(App.FindsControl(), "the page shown");
		// A hello in another version covers the page: inert, out of UI Automation's reach.
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		PiApp.Until(() => "the covered document inert", () => Page.DevTools.Evaluate(Inert) == "true");
		// The app's uncover takes nothing from a document of another origin (WebView2's error page as the page's
		// process ends).
		Assert.AreEqual(
			"false", Page.DevTools.Evaluate($"({PageInert.Uncover}).call(document, 'https://other.example')"));
		Assert.AreEqual("true", Page.DevTools.Evaluate(Inert), "uncovered by another origin's uncover");
		// Chromium tells UI Automation of the change on a later frame.
		PiApp.Until(() => "the covered page's control out of reach", () => !App.FindsControl());
		// A new document under the cover, its ready held back: inert from its start (the window stayed covered, so no
		// change between covered and shown made it so; read as it was parsed), its control rendered and out of reach.
		long before = Page.Asked;
		Page.DevTools.OnEveryDocument(HoldBackReady);
		Page.DevTools.OnEveryDocument(
			"addEventListener('DOMContentLoaded', () => { window.piTest.inertParsed = document.documentElement.inert; })");
		Page.DevTools.Evaluate("setTimeout(() => location.reload(), 0)");
		PiApp.Until(
			() => "the new document's ready to its latest hello held back",
			() => Page.Asked > before &&
				Number(Page.DevTools.Evaluate("Math.max(0, ...(window.piTest?.held ?? []))")) >= Page.Asked);
		Assert.AreEqual("true", Page.DevTools.Evaluate("window.piTest.inertParsed"), "the new document inert as parsed");
		Assert.AreEqual("true", Page.DevTools.Evaluate("document.querySelector('[data-stand-in-control]') !== null"));
		App.AssertCoveredFor(1, "no ready of the new document came");
		Assert.AreEqual("true", Page.DevTools.Evaluate(Inert), "the new document inert");
		Assert.IsFalse(App.FindsControl(), "the new document's control found under the cover");
		// The pointer rests on the empty bar (all caption under the cover). Its ready: shown, inert no more, found, and
		// the bar drags under the resting pointer (PageInertTests pin that the pointer is given again once the page is
		// inert no more: here the page answers on a later frame, after it was).
		var (x, y) = EmptyBar();
		App.Hover(x, y);
		Page.Post(Ready(Page.Asked));
		App.WaitForPage();
		Assert.AreEqual("false", Page.DevTools.Evaluate(Inert), "the page shown inert");
		PiApp.Until(() => "caption under the resting pointer", () => App.HitTest(x, y) == "caption");
		AssertControlIsClient();
	}

	[TestMethod]
	public void ACoveredPagesModalDialogsAreOutOfReachAndShownTheFocusComesBackAlsoInsideAShadowRoot()
	{
		// A modal dialog, which escapes its root's inert (the top layer), and one opened under the cover.
		Page.DevTools.Evaluate(OpenDialog("Before the cover"));
		PiApp.Until(() => "the dialog's button", () => App.FindsButton("Before the cover"));
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		PiApp.Until(() => "the covered dialog out of reach", () => !App.FindsButton("Before the cover"));
		Page.DevTools.Evaluate(OpenDialog("Under the cover"));
		Assert.AreEqual("true", Page.DevTools.Evaluate("document.querySelectorAll('dialog:modal').length === 2"));
		App.AssertCoveredFor(1, "a new handshake shows the page");
		Assert.IsFalse(App.FindsButton("Under the cover"), "the dialog opened under the cover found");
		// Shown: the topmost dialog is reachable again, and both are the page's as before (none inert).
		Page.Handshake();
		PiApp.Until(() => "the cover down", () => App.CoverUp == false);
		PiApp.Until(() => "the dialog opened under the cover back", () => App.FindsButton("Under the cover"));
		Assert.AreEqual(
			"0", Page.DevTools.Evaluate("[...document.querySelectorAll('dialog')].filter((d) => d.inert).length"));
		Page.DevTools.Evaluate("for (const dialog of document.querySelectorAll('dialog')) dialog.remove()");
		App.WaitForPage();
		// A button in a shadow root has the focus as the cover rises: it goes (an inert document has none) and comes back
		// once shown.
		Page.DevTools.Evaluate("""
			(() => {
				const host = document.createElement("div");
				host.id = "shadow";
				host.attachShadow({ mode: "open" }).innerHTML = "<button>Shadowed</button>";
				document.body.append(host);
				host.shadowRoot.querySelector("button").focus();
			})()
			""");
		const string ShadowFocused = "document.getElementById('shadow').shadowRoot.activeElement?.textContent ?? 'none'";
		Assert.AreEqual("\"Shadowed\"", Page.DevTools.Evaluate(ShadowFocused));
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		PiApp.Until(() => "the focus gone under the cover", () => Page.DevTools.Evaluate(ShadowFocused) == "\"none\"");
		Page.Handshake();
		App.WaitForPage();
		PiApp.Until(
			() => "the focus back in the shadow root", () => Page.DevTools.Evaluate(ShadowFocused) == "\"Shadowed\"");
		// The page focuses another element as soon as it is inert no more: it keeps the focus.
		Page.DevTools.Evaluate("""
			new MutationObserver((_, watch) => {
				if (document.documentElement.inert) return;
				watch.disconnect();
				document.querySelector("[data-stand-in-control]").focus();
			}).observe(document.documentElement, { attributes: true, attributeFilter: ["inert"] })
			""");
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		PiApp.Until(() => "the focus gone under the cover", () => Page.DevTools.Evaluate(ShadowFocused) == "\"none\"");
		Page.Handshake();
		App.WaitForPage();
		const string ControlFocused = "document.activeElement === document.querySelector('[data-stand-in-control]')";
		PiApp.Until(() => "the page's own focus", () => Page.DevTools.Evaluate(ControlFocused) == "true");
		// The focus would come back after the uncover, which the cover's going does not wait for: a second for it.
		App.AssertUncoveredFor(1, "the page shown");
		Assert.AreEqual("true", Page.DevTools.Evaluate(ControlFocused), "the page's own focus taken over");
		Assert.AreEqual("\"none\"", Page.DevTools.Evaluate(ShadowFocused), "the shadow root's button focused over it");
		// The element that had the focus goes while covered: nothing gets it back, and nothing fails.
		Page.DevTools.Evaluate("document.getElementById('shadow').shadowRoot.querySelector('button').focus()");
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		PiApp.Until(() => "the covered document inert", () => Page.DevTools.Evaluate(Inert) == "true");
		Page.DevTools.Evaluate("document.getElementById('shadow').remove()");
		Page.Handshake();
		App.WaitForPage();
		App.AssertUncoveredFor(1, "the page shown");
		Assert.AreEqual("true", Page.DevTools.Evaluate("document.activeElement === document.body"));
	}

	[TestMethod]
	public void AReloadOnARouteOfThePagesOwnShowsThePageAgain()
	{
		// Astra, review of the migration, round 11: the stand-in's link moves to `/stand-in/next` without a load; a
		// reload there found no file, and the window signed in again and loaded the root: the route was lost (measured).
		// The stand-in serves its page there, as a Pi does.
		App.WaitForPage();
		Page.DevTools.Evaluate("document.querySelector('[data-stand-in-link]').click()");
		PiApp.Until(
			() => "the page's own route", () => Page.DevTools.Evaluate("location.pathname") == "\"/stand-in/next\"");
		long before = Page.Asked;
		Page.DevTools.Evaluate("setTimeout(() => location.reload(), 0)");
		PiApp.Until(() => "the reloaded page asked", () => Page.Asked > before);
		App.WaitForPage();
		Assert.AreEqual("\"/stand-in/next\"", Page.DevTools.Evaluate("location.pathname"));
		// Any name but a script's gets the page: the stand-in chooses among its files by constant names, and nothing of a
		// request reaches a path (Astra, the fix review of round 11 and its re-review). A file beside them, and a
		// drive-relative name, get the page, not a file.
		// The probe is the test's own: a new name, created anew, so it neither overwrites nor deletes another file.
		string probe = $"probe-{Guid.NewGuid():N}.txt";
		string extra = Path.Combine(Path.GetDirectoryName(PiApp.Executable)!, "StandIn", probe);
		using (var file = new FileStream(extra, FileMode.CreateNew)) file.Write("not the page"u8);
		try
		{
			// An escaped spelling of the sign-in's document or of a script's name is a page's route too, as the app tells
			// them.
			foreach (string name in new[] { probe, "C:win.ini", "%5Fp4/signed-in", "notes/%73tand-in.js" })
			{
				Assert.AreEqual("true", Page.DevTools.Evaluate(
					$"fetch('/{name}').then((answer) => answer.text())" +
					".then((text) => text.includes('<title>Pi stand-in</title>'))"), name);
			}
		}
		finally
		{
			File.Delete(extra);
		}
	}

	[TestMethod]
	public void ACoveredPageGetsNoKeyAndGetsTheKeyboardBackOnceShown()
	{
		App.Click(App.Control());
		Page.ClicksUntil(1);
		// A hello in another version (an apply of the bridge plugin) covers the page; its focused control loses the focus
		// (the covered page is inert) and gets it back once shown.
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		// The mechanism: the covered page has no keyboard (Opus, review round 4).
		PiApp.Until(
			() => "the covered page without the keyboard", () => Page.DevTools.Evaluate("document.hasFocus()") == "false");
		// A person's keys: Space reaches no control, and Tab moves into none (Astra, review round 4: Tab was never
		// pressed, so the web view's leaving the tab order was untested). A key's effect has no event to wait for: it
		// gets a second, far more than any key took in these tests.
		App.Press(VirtualKeyShort.TAB);
		App.Press(VirtualKeyShort.SPACE);
		Thread.Sleep(1000);
		Assert.AreEqual("false", Page.DevTools.Evaluate("document.hasFocus()"), "Tab moved into the covered page");
		Assert.AreEqual(1, Page.Clicks, "a key reached the covered page (Astra, review round 1)");
		// A hello in the app's version: the app answers, the page's bridge says ready, and the page is shown.
		Page.Handshake();
		App.WaitForPage();
		// The focus comes back after the cover went.
		PiApp.Until(() => "the control focused again", () => Page.DevTools.Evaluate(
			"document.activeElement === document.querySelector('[data-stand-in-control]')") == "true");
		App.Press(VirtualKeyShort.SPACE);
		Page.ClicksUntil(2);
	}

	[TestMethod]
	public void TheWindowAndItsCoverFollowThePagesAppearance()
	{
		// Covered (a hello in another version), the cover's colour is the window's: forced dark, forced light, and the
		// system's (light here) again.
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		double x = App.ClientWidth * 0.75, y = Bar + 200;
		foreach (var (preference, colour) in new[]
		{
			("dark", PageBackground.Dark), ("light", PageBackground.Light), ("dark", PageBackground.Dark),
			("system", PageBackground.Light),
		})
		{
			Page.Post($"{{ kind: 'appearance', version: {HostBridge.Version}, preference: '{preference}' }}");
			PiApp.Until(
				() => $"the cover {preference} (last: {App.ColorAt(x, y)})", () => Near(App.ColorAt(x, y), colour));
		}
		// The page's hello carries its preference too.
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version}, appearance: 'dark' }}");
		App.WaitForPage();
		Page.Post($"{{ kind: 'hello', version: {HostBridge.Version + 1} }}");
		App.WaitForCover();
		PiApp.Until(() => "the cover dark", () => Near(App.ColorAt(x, y), PageBackground.Dark));
	}

	[TestMethod]
	public void AfterThePagesProcessEndedTheWindowReloadsThePageInPlaceAndShowsANewDocument()
	{
		OnTheStandInsRoute();
		long before = Page.Handshake();
		App.WaitForPage();
		string signIn = Page.SignIn;
		int signIns = Page.SignIns;
		Kill("renderer");
		// A reload of the document there (ERNDL-1185): no sign-in, the route kept.
		PiApp.Until(() => "a new document", () => Now(NewDocument) == "true");
		App.WaitForPage();
		using var after = App.DevTools();
		var again = StandIn.Watch(after);
		Assert.AreEqual($"\"{Route}\"", after.Evaluate(Address));
		Assert.AreEqual("\"reload\"", after.Evaluate("performance.getEntriesByType('navigation')[0].type"), "in place");
		Assert.AreEqual(signIns, again.SignIns, "no sign-in");
		Assert.AreEqual(signIn, again.SignIn);
		// The web view stays: its numbers go on. Its new document took one (its commit's hello), the handshake one more:
		// started again at 1, they would have reached 2.
		Assert.IsTrue(again.Handshake() >= before + 2, $"numbers started again: {again.Asked} after {before}");
		App.WaitForPage();
		AssertControlIsClient();
	}

	[TestMethod]
	public void AfterWebView2sBrowserProcessEndedTheWindowMakesANewWebViewThatShowsTheRoute()
	{
		OnTheStandInsRoute();
		string signIn = Page.SignIn;
		// A mark in the profile, on disk before the browser ends (a transaction that completes only once written), to
		// tell the profile the new web view opens (Astra, the recovery's review round 15).
		Assert.AreEqual("true", Page.DevTools.Evaluate(StoreMark));
		int browser = Kill("browser");
		PiApp.Until(
			() => "a new browser process",
			() => App.WebViewProcesses().Any(process => process.Kind == "browser" && process.Id != browser));
		// A new web view, with a history of its own: the route loaded, no sign-in (ERNDL-1185).
		PiApp.Until(() => "the route in a new web view",
			() => Now(Address + " + ' ' + navigation.entries().length") == $"\"{Route} 1\"");
		App.WaitForPage();
		// The sign-in the profile keeps, the same, or none: the browser writes the page's storage to disk on a delay, so
		// one kept just before its end may be lost with it (measured: 1 run of 2), never another (Astra, the recovery's
		// review round 11: the stand-in serves its page by its own sign-ins, so an empty profile passed).
		using var after = App.DevTools();
		string kept = StandIn.Watch(after).SignIn;
		Assert.IsTrue(kept == signIn || kept == "null", $"{kept} after {signIn}");
		Assert.AreEqual("\"kept\"", after.Evaluate(ReadMark), "the same profile");
		AssertControlIsClient();
	}

	[TestMethod]
	public void APageThatEndsAgainBeforeItIsShownIsTheFallbackWhoseReloadLoadsTheRouteAndASlowOneOffersShowAnyway()
	{
		// The page's own answers held back (as in AReloadedDocumentStaysCoveredUntilItSaidReadyToItsOwnHello), so a
		// reloaded document stays covered.
		OnTheStandInsRoute();
		int signIns = Page.SignIns;
		string signIn = Page.SignIn;
		Page.DevTools.OnEveryDocument(HoldBackReady);
		Kill("renderer");
		PiApp.Until(() => "a new document", () => Now(NewDocument) == "true");
		PiApp.Until(() => "its ready held back", () => Now("(window.piTest?.held?.length ?? 0) > 0") == "true");
		Assert.AreEqual(true, App.CoverUp);
		Kill("renderer");
		PiApp.Until(() => $"the fallback (the cover says {App.CoverSays})", () => App.CoverSays == "fallback: crashed");
		Assert.AreEqual("The page stopped working.", App.TroubleSays);
		PiApp.Until(() => "a look that found no Show anyway", () => App.OffersShowAnyway == false);
		Assert.AreEqual("fallback: crashed", App.CoverSays, "no document of the Pi there");
		// Reload signs in and loads the route, its ready held back again: 8 s later the cover says so and offers Show
		// anyway, which shows the page as it is, the bridge silent until the page's next hello.
		App.Reload();
		PiApp.Until(() => $"slow (the cover says {App.CoverSays})", () => App.CoverSays?.EndsWith(", slow") == true);
		Assert.AreEqual("The page isn't responding.", App.TroubleSays);
		Assert.IsTrue(App.OffersReload, "Reload, beside Show anyway");
		using var held = App.DevTools();
		Assert.AreEqual($"\"{Route}\"", held.Evaluate(Address));
		Assert.AreEqual(signIns + 1, int.Parse(held.Evaluate(StandIn.SignInsLoaded), CultureInfo.InvariantCulture),
			"Reload signed in");
		Assert.AreEqual(signIn, held.Evaluate("localStorage.getItem('pi.sign-in')"), "with the sign-in kept");
		// With the keyboard (Astra, the recovery's review round 1): Tab reaches Show anyway, Space presses it, and the
		// page shown gets the keyboard.
		var page = StandIn.Watch(held);
		// What the page got before the press (Astra, the recovery's review round 9: counted after it, the press's own
		// messages hid in the count).
		string got = held.Evaluate("window.piTest.host.length");
		string width = held.Evaluate("innerWidth");
		for (int tabs = 0; tabs < 4 && !App.HasKeyboard("show-anyway"); tabs++) App.Press(VirtualKeyShort.TAB);
		Assert.IsTrue(App.HasKeyboard("show-anyway"), "Tab reaches Show anyway");
		App.Press(VirtualKeyShort.SPACE);
		PiApp.Until(() => "shown anyway", () => App.CoverUp == false);
		// Inert no more: its control found.
		App.WaitForPage();
		PiApp.Until(() => "the page has the keyboard", () => held.Evaluate("document.hasFocus()") == "true");
		App.Resize(App.Bounds.Width - 100, App.Bounds.Height);
		PiApp.Until(() => "the page laid out anew", () => held.Evaluate("innerWidth") != width);
		// A change of the values goes in the same turn as the resize's measuring: a second is far more.
		Thread.Sleep(1000);
		Assert.AreEqual(got, held.Evaluate("window.piTest.host.length"), "nothing said to a page shown anyway");
		long asked = page.Handshake();
		App.WaitForCover();
		page.Post(Ready(asked));
		App.WaitForPage();
		AssertControlIsClient();
	}

	[TestMethod]
	public void APagesScriptsUnderWayAsItsProcessEndsAreItsEndAReloadInPlaceThenTheFallbackCrashed()
	{
		// The macOS app's CI run 48207555135: WebKit fails the scripts under way before it says the page's process ended,
		// and two failures first gave a covered page the fallback "notReady". WebView2 says ProcessFailed first, and ends
		// such a script as one that ran (null) after it (measured: README, Known limits). Here scripts are under way at
		// each end: the page holds the app's; its readies held back, so the reloaded document stays covered.
		OnTheStandInsRoute();
		Page.DevTools.OnEveryDocument(HoldBackReady);
		HoldTheAppsHello(Page);
		Kill("renderer");
		PiApp.Until(() => $"a new document (the cover says {App.CoverSays})", () => Now(NewDocument) == "true");
		PiApp.Until(() => "its ready held back", () => Now("(window.piTest?.held?.length ?? 0) > 0") == "true");
		Assert.AreEqual(true, App.CoverUp);
		using (var reloaded = App.DevTools()) HoldTheAppsHello(StandIn.Watch(reloaded));
		Kill("renderer");
		PiApp.Until(() => $"the fallback (the cover says {App.CoverSays})", () => App.CoverSays == "fallback: crashed");
		Assert.AreEqual("The page stopped working.", App.TroubleSays);
	}

	/// <summary>
	/// Has <paramref name="page"/> hold the app's next script (the pointer's as the cover rises, or the hello) and say
	/// hello, and waits until the app answered with its hello: under way from then on, held or behind the held one.
	/// </summary>
	void HoldTheAppsHello(StandIn page)
	{
		long before = page.Asked;
		// The listener and the hello in one script: one of the app's still on its way would hold the page before a
		// second ran.
		page.Post($"(addEventListener('pi-host', () => {{ for (;;); }}), {{ kind: 'hello', version: {HostBridge.Version}, " +
			"appearance: 'system' })");
		PiApp.Until(() => $"the app's hello held (the cover says {App.CoverSays})",
			() => App.CoverSays is { } says && says.Contains(", asked ", StringComparison.Ordinal) &&
				long.Parse(says[(says.LastIndexOf(", asked ", StringComparison.Ordinal) + 7)..].Split(',')[0],
					CultureInfo.InvariantCulture) > before);
	}

	[TestMethod]
	public void TheWindowKeepsTheSignInItRedeemedAndNeverGoesBackToTheSignInsDocument()
	{
		// The launch's web view kept nothing: the window redeemed an owner link and keeps the sign-in p4 answered.
		StringAssert.StartsWith(Page.SignIn, "\"stand-in-");
		Assert.AreEqual(1, Page.SignIns);
		// Back from the root would land on the sign-in's document, the entry before it, which never says ready.
		Assert.AreEqual("\"/_p4/signed-in\"", Page.DevTools.Evaluate(
			"new URL(navigation.entries()[navigation.currentEntry.index - 1].url).pathname"));
		Page.DevTools.Evaluate("setTimeout(() => history.back(), 0)");
		App.AssertUncoveredFor(2, "Back was cancelled");
		Assert.AreEqual("\"/\"", Page.DevTools.Evaluate("location.pathname"));
	}

	[TestMethod]
	public void ASignInThePiRefusesIsForgottenAndAFreshOneRedeemed()
	{
		// Astra, sign-in review round 1: every launch starts with none kept, so no test ran the check's 401. A sign-in
		// the stand-in never gave is kept, the page says it holds none, and the person signs in: the window's sign-in
		// checks it, the stand-in refuses it, and an owner link is redeemed in its place.
		string signIn = Page.SignIn;
		int signIns = Page.SignIns;
		Page.DevTools.Evaluate("localStorage.setItem('pi.sign-in', 'never-given')");
		// Numbered as the app's latest hello, which a new handshake gives the test.
		long asked = Page.Handshake();
		Page.Post($"{{ kind: 'signedOut', version: {HostBridge.Version}, sequence: {asked} }}");
		App.SignIn();
		PiApp.Until(() => "a new sign-in", () => SignedInAgain(signIns));
		App.WaitForPage();
		using var after = App.DevTools();
		var again = StandIn.Watch(after);
		StringAssert.StartsWith(again.SignIn, "\"stand-in-");
		Assert.AreNotEqual(signIn, again.SignIn);
		string kept = again.SignIn.Trim('"');
		// The app's own scripts, in a sign-in's document of the page's (a frame), against the stand-in, which answers as
		// p4 does (Astra, sign-in review round 2: the words were the model test's, the statuses raw): its own sign-in
		// valid; one it never gave refused and forgotten; a token of no current owner link refused.
		var pi = new Uri("https://pi-stand-in.example");
		Assert.AreEqual("\"valid\"", InTheSignInsDocument(again, PageSignIn.Check(pi)));
		again.DevTools.Evaluate("localStorage.setItem('pi.sign-in', 'never-given')");
		Assert.AreEqual("\"refused\"", InTheSignInsDocument(again, PageSignIn.Check(pi)));
		Assert.AreEqual("null", again.SignIn, "forgotten");
		Assert.AreEqual(
			"\"refused\"", InTheSignInsDocument(again, PageSignIn.Redeem(pi, "/_p4/sign-in/owner/", "no-link")));
		// The stand-in's sign out ends only the sign-in its request names (Astra, signed-out review round 2): none, or
		// one it never gave, 401; the first sign-in ends, the one kept now stays valid.
		string first = signIn.Trim('"');
		string Status(string path, string method, string? token) => again.DevTools.Evaluate(
			$"fetch('{path}', {{ method: '{method}', headers: " +
			(token is null ? "{}" : $"{{ authorization: 'Bearer {token}' }}") + " }).then((response) => response.status)");
		Assert.AreEqual("401", Status("/_p4/sign-out", "POST", null));
		Assert.AreEqual("401", Status("/_p4/sign-out", "POST", "never-given"));
		Assert.AreEqual("200", Status("/_p4/signed-in", "GET", first));
		Assert.AreEqual("204", Status("/_p4/sign-out", "POST", first));
		Assert.AreEqual("401", Status("/_p4/signed-in", "GET", first), "ended");
		Assert.AreEqual("200", Status("/_p4/signed-in", "GET", kept), "the other stays");
		// Under Pi Roam's own prefix too, as Pi Roam serves both until step 3 of the rename.
		Assert.AreEqual("200", Status("/_pi-roam/signed-in", "GET", kept), "under /_pi-roam/");
		Assert.AreEqual("401", Status("/_pi-roam/sign-out", "POST", "never-given"), "under /_pi-roam/");
		Assert.AreEqual(
			"\"refused\"", InTheSignInsDocument(again, PageSignIn.Redeem(pi, "/_pi-roam/sign-in/owner/", "no-link")));
		Assert.AreEqual("\"Pi stand-in\"", again.DevTools.Evaluate(
			"fetch('/', { cache: 'no-store' }).then((r) => r.text()).then((page) => " +
			"new DOMParser().parseFromString(page, 'text/html').title)"), "the page, a sign-in still on");
		// A 200 without a non-empty text token keeps nothing (Astra, sign-in review round 6): answered by the frame's own
		// fetch, as no Pi would.
		foreach (string answer in new[] { "{}", "{\"token\":7}", "{\"token\":\"\"}" })
		{
			string fake = $"window.fetch = async () => new Response({System.Text.Json.JsonSerializer.Serialize(answer)});";
			Assert.AreEqual(
				"\"failed\"",
				InTheSignInsDocument(again, PageSignIn.Redeem(pi, "/_p4/sign-in/owner/", "no-link"), fake),
				answer);
			Assert.AreEqual("null", again.SignIn, answer);
		}
		// In any other document of the Pi (the root here) they fail before any request, the storage as it was (Astra,
		// sign-in review round 3: the guard's place was not pinned).
		again.DevTools.Evaluate("localStorage.setItem('pi.sign-in', 'kept'); window.piFetches = 0; " +
			"const realFetch = window.fetch; " +
			"window.fetch = (...args) => { window.piFetches++; return realFetch(...args); }");
		Assert.AreEqual("\"failed\"", again.DevTools.Evaluate(PageSignIn.Check(pi)));
		Assert.AreEqual(
			"\"failed\"", again.DevTools.Evaluate(PageSignIn.Redeem(pi, "/_p4/sign-in/owner/", "no-link")));
		Assert.AreEqual("0", again.DevTools.Evaluate("window.piFetches"));
		Assert.AreEqual("\"kept\"", again.SignIn);
		// Only a GET checks a sign-in: anything else there is no page's 200 (Astra, sign-in review round 4).
		Assert.AreEqual("404",
			again.DevTools.Evaluate("realFetch('/_p4/signed-in', { method: 'POST' }).then((r) => r.status)"));
	}

	/// <summary>
	/// What <paramref name="script"/> answers, run in a sign-in's document of <paramref name="page"/>'s: a frame at
	/// <c>/_p4/signed-in</c> (a frame's navigation is the page's business, never the window's), removed after;
	/// <paramref name="prepare"/> runs there first.
	/// </summary>
	static string InTheSignInsDocument(StandIn page, string script, string prepare = "") => page.DevTools.Evaluate($$"""
		(async () => {
			const frame = document.createElement("iframe");
			frame.src = "/_p4/signed-in";
			const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
			document.body.append(frame);
			await loaded;
			try {
				frame.contentWindow.eval({{System.Text.Json.JsonSerializer.Serialize(prepare)}});
				return await frame.contentWindow.eval({{System.Text.Json.JsonSerializer.Serialize(script)}});
			} finally {
				frame.remove();
			}
		})()
		""");

	[TestMethod]
	public void APageWithNoSignInIsCoveredWithSignInWhichSignsInAgain()
	{
		string signIn = Page.SignIn;
		// Signed out into the page with no sign-in, its view held: it says signedOut before its ready, so the cover says
		// signed out before the page rendered anything, and the ready once it rendered keeps the cover.
		SignOut(Page.DevTools, "location.replace('/?render=held')");
		PiApp.Until(() => $"signed out (the cover says {App.CoverSays})", () => App.CoverSays == "signed out");
		PiApp.Until(() => $"Signed out of Pi (the cover says {App.SignedOutSays})",
			() => App.SignedOutSays == "Signed out of Pi");
		Assert.AreEqual("\"Pi stand-in, signed out\"", Page.DevTools.Evaluate("document.title"));
		PiApp.Until(() => "the page parsed", () => Page.DevTools.Evaluate("document.readyState") != "\"loading\"");
		Assert.AreEqual("0", Page.DevTools.Evaluate("document.getElementById('root').childElementCount"));
		Assert.AreEqual("false", Page.DevTools.Evaluate("window.piTest.posted.includes('ready')"));
		Page.DevTools.Evaluate("window.__render()");
		// Its own ready, after its signedOut (Astra, signed-out review round 1: the cover staying up proved no ready).
		PiApp.Until(() => "the page's ready after its signedOut", () => Page.DevTools.Evaluate(
			"(() => { const posted = window.piTest.posted, signedOut = posted.indexOf('signedOut'); " +
			"return signedOut >= 0 && posted.indexOf('ready', signedOut) > signedOut; })()") == "true");
		App.AssertCoveredFor(1, "signed out");
		Assert.AreEqual("signed out", App.CoverSays);
		App.SignIn();
		// A new sign-in: none kept, so an owner link redeemed, and the page shown again.
		App.WaitForPage();
		using var after = App.DevTools();
		var again = StandIn.Watch(after);
		StringAssert.StartsWith(again.SignIn, "\"stand-in-");
		Assert.AreNotEqual(signIn, again.SignIn);
		Assert.AreEqual(2, again.SignIns);
		AssertControlIsClient();
		// With the keyboard, the page not focused: Tab reaches Sign in, Space signs in, and the page shown gets the
		// keyboard (Astra, sign-in review round 3: it went nowhere).
		SignOut(again.DevTools);
		PiApp.Until(() => $"signed out (the cover says {App.CoverSays})", () => App.CoverSays == "signed out");
		for (int tabs = 0; tabs < 4 && !App.SignInHasKeyboard; tabs++) App.Press(VirtualKeyShort.TAB);
		Assert.IsTrue(App.SignInHasKeyboard, "Tab reaches Sign in");
		App.Press(VirtualKeyShort.SPACE);
		App.WaitForPage();
		using var third = App.DevTools();
		PiApp.Until(() => "the page has the keyboard", () => third.Evaluate("document.hasFocus()") == "true");
		// The page focused when it signs out: Sign in has the keyboard at once, Space signs in, and the page shown gets
		// the keyboard back (Opus, sign-in review round 2: it went nowhere).
		var page = StandIn.Watch(third);
		App.Click(App.Control());
		page.ClicksUntil(1);
		SignOut(page.DevTools);
		PiApp.Until(() => $"signed out (the cover says {App.CoverSays})", () => App.CoverSays == "signed out");
		App.Press(VirtualKeyShort.SPACE);
		App.WaitForPage();
		using var last = App.DevTools();
		PiApp.Until(() => "the page has the keyboard", () => last.Evaluate("document.hasFocus()") == "true");
		Assert.AreEqual(4, StandIn.Watch(last).SignIns);
	}

	/// <summary>
	/// Signs the page in <paramref name="devTools"/> out as p4's Sign out does: its sign-in ends (`POST /_p4/sign-out`,
	/// which must end it), the page drops its token and goes to a page with no sign-in through <paramref name="move"/>,
	/// a reload by default.
	/// </summary>
	static void SignOut(DevTools devTools, string move = "location.reload()")
	{
		string status = devTools.Evaluate(
			"fetch('/_p4/sign-out', { method: 'POST', headers: { authorization: 'Bearer ' + " +
			"localStorage.getItem('pi.sign-in') } }).then((response) => { if (response.status === 204) { " +
			$"localStorage.removeItem('pi.sign-in'); setTimeout(() => {move}, 0); }} return response.status; }})");
		Assert.AreEqual("204", status, "signed out");
	}

	/// <summary>
	/// Whether the window signed in since its history held <paramref name="signIns"/> sign-ins (StandIn.SignIns) and the
	/// Pi's page is there, through a DevTools session of its own (the one before went with the process).
	/// </summary>
	bool SignedInAgain(int signIns)
	{
		try
		{
			using var now = App.DevTools();
			return now.Evaluate("location.pathname") != "\"/_p4/signed-in\"" &&
				int.Parse(now.Evaluate(StandIn.SignInsLoaded), System.Globalization.CultureInfo.InvariantCulture) > signIns;
		}
		catch (Exception error) when (error is AssertFailedException or System.Net.WebSockets.WebSocketException)
		{
			// The browser's DevTools, gone with it, or a page not there yet.
			return false;
		}
	}

	/// <summary>Within 3 of <paramref name="expected"/> in each channel, as the screen gives it back.</summary>
	static bool Near(Rgb color, Rgb expected) =>
		Math.Abs(color.R - expected.R) <= 3 && Math.Abs(color.G - expected.G) <= 3 && Math.Abs(color.B - expected.B) <= 3;

	/// <summary>A point of the page's top bar where it has no control: in its drag region, near its end.</summary>
	(double X, double Y) EmptyBar()
	{
		var area = Page.Values()!.TitlebarArea;
		return (area.X + area.Width * 0.75, Bar / 2);
	}

	/// <summary>
	/// Waits until the page's values match the window: the titlebar area up to the caption buttons, the viewport.
	/// </summary>
	void AssertValuesMatchTheWindow() =>
		Page.ValuesUntil(values =>
			Math.Abs(values.TitlebarArea.Width - (App.CaptionButtonsLeft() - SafeAreas.Gap)) <= 1 &&
			Math.Abs(Page.ViewportWidth - App.ClientWidth) <= 1);

	/// <summary>Windows answers client on the page's control.</summary>
	void AssertControlIsClient([CallerLineNumber] int line = 0) =>
		PiApp.Until(
			() => $"the control is client (line {line}: Windows answers {App.HitTest(App.Control())} " +
				$"at {App.Control()}, the page shows {Page.Values()}, the window {App.ClientWidth} wide)",
			() => App.HitTest(App.Control()) == "client");

	/// <summary>With the pointer resting on the empty bar, Windows answers caption there.</summary>
	void AssertCaptionUnderThePointer([CallerLineNumber] int line = 0)
	{
		var (x, y) = EmptyBar();
		App.Hover(x, y);
		PiApp.Until(() => $"caption under the pointer (line {line})", () => App.HitTest(x, y) == "caption");
	}

	/// <summary>What Windows' hit test answers in the middle of each third of the caption buttons.</summary>
	string[] CaptionButtons()
	{
		double buttons = App.CaptionButtonsLeft(), width = App.ClientWidth;
		return [.. new[] { 0.5, 1.5, 2.5 }
			.Select(third => App.HitTest(buttons + (width - buttons) * third / 3, Bar / 2))];
	}

	/// <summary>Writes a mark into the page's IndexedDB, durably: true once on disk.</summary>
	const string StoreMark = """
		new Promise((resolve, reject) => {
			const opening = indexedDB.open("pi-test", 1);
			opening.onupgradeneeded = () => opening.result.createObjectStore("marks");
			opening.onerror = () => reject(opening.error);
			opening.onsuccess = () => {
				const write = opening.result.transaction("marks", "readwrite", { durability: "strict" });
				write.objectStore("marks").put("kept", "mark");
				write.oncomplete = () => resolve(true);
				write.onerror = () => reject(write.error);
			};
		})
		""";

	/// <summary>Reads the mark <see cref="StoreMark"/> wrote: <c>null</c> if there is none.</summary>
	const string ReadMark = """
		new Promise((resolve, reject) => {
			const opening = indexedDB.open("pi-test", 1);
			opening.onupgradeneeded = () => opening.result.createObjectStore("marks");
			opening.onerror = () => reject(opening.error);
			opening.onsuccess = () => {
				const reading = opening.result.transaction("marks").objectStore("marks").get("mark");
				reading.onsuccess = () => resolve(reading.result ?? null);
				reading.onerror = () => reject(reading.error);
			};
		})
		""";

	/// <summary>A route of the stand-in's own, with a query and a fragment.</summary>
	const string Route = "/stand-in/next?view=a#b";

	/// <summary>The page's address as a route: its path, query and fragment.</summary>
	const string Address = "location.pathname + location.search + location.hash";

	/// <summary>
	/// Whether the document there is the stand-in's, not the one <see cref="OnTheStandInsRoute"/> marked (nor the empty
	/// one a page whose process ended shows until its reload commits).
	/// </summary>
	const string NewDocument = "window.piMarked === undefined && document.readyState !== 'loading' && " +
		"location.origin === 'https://pi-stand-in.example'";

	/// <summary>
	/// Moves the page to <see cref="Route"/> as p4's history owner does (no load: the stand-in's link, then the query
	/// and fragment put in place), and marks its document.
	/// </summary>
	void OnTheStandInsRoute()
	{
		Page.DevTools.Evaluate("document.querySelector('[data-stand-in-link]').click(); " +
			$"history.replaceState(null, '', '{Route}'); window.piMarked = true");
		Assert.AreEqual($"\"{Route}\"", Page.DevTools.Evaluate(Address));
	}

	/// <summary>
	/// What <paramref name="script"/> comes to in the page now, through a DevTools session of its own (the one before
	/// may have gone with its process); none while no page is there.
	/// </summary>
	string? Now(string script)
	{
		try
		{
			using var now = App.DevTools();
			return now.Evaluate(script);
		}
		catch (Exception error) when (error is AssertFailedException or System.Net.WebSockets.WebSocketException)
		{
			return null;
		}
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
	/// A frame on the page's origin (the stand-in's own page, at an address of the Pi: its messages would come from the
	/// Pi's origin, were WebView2 to give a frame's to the app), through which the parent posts what would cover the
	/// page or uncover one that is not ready, eight times over two seconds, and counts the app's messages the frame got
	/// (`posts`, `got`; -1 posts: no channel there). Done once the frame loaded.
	/// </summary>
	const string Frame = """
		(async () => {
			const frame = document.createElement("iframe");
			frame.id = "test-frame";
			frame.src = "stand-in.html?frame";
			const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
			document.body.append(frame);
			await loaded;
			const inner = frame.contentWindow;
			inner.got = 0;
			inner.addEventListener("pi-host", () => inner.got++);
			const channel = inner.chrome?.webview;
			inner.posts = channel === undefined ? -1 : 0;
			const post = () => {
				channel.postMessage({ kind: "hello", version: 2 });
				channel.postMessage({ kind: "ready", version: 1, sequence: Number.MAX_SAFE_INTEGER });
				channel.postMessage({ kind: "bye", version: 1 });
				if (++inner.posts < 8) setTimeout(post, 250);
			};
			if (channel !== undefined) post();
		})()
		""";

	/// <summary>
	/// Held back at the start of every document: the page's own <c>ready</c>, its number kept in
	/// <c>window.piTest.held</c>, and the bridge's post at <c>window.piTest.post</c> for the test to answer with (the
	/// recorder, StandIn.cs, put in place before it, made <c>window.piTest</c>).
	/// </summary>
	const string HoldBackReady = """
		(() => {
			const webview = window.chrome?.webview;
			if (window !== window.top || webview === undefined) return;
			const post = webview.postMessage.bind(webview);
			Object.assign(window.piTest, { held: [], post });
			webview.postMessage = (message) => {
				if (message?.kind === "ready") window.piTest.held.push(message.sequence);
				else post(message);
			};
		})();
		""";

	/// <summary>A script that opens a modal dialog with a button named <paramref name="button"/>.</summary>
	static string OpenDialog(string button) =>
		"(() => { const dialog = document.createElement('dialog'); dialog.innerHTML = " +
		$"'<button>{button}</button>'; document.body.append(dialog); dialog.showModal(); }})()";

	/// <summary>Whether the document there is inert (the host makes it so while the cover is up: PageInert).</summary>
	const string Inert = "document.documentElement.inert";

	/// <summary>A <c>ready</c> numbered <paramref name="sequence"/>, as the page would post it.</summary>
	static string Ready(long sequence) => $"{{ kind: 'ready', version: {HostBridge.Version}, sequence: {sequence} }}";

	static double Number(string text) => double.Parse(text, System.Globalization.CultureInfo.InvariantCulture);
}
