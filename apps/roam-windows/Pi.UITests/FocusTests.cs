// The page shown at launch gets the window's focus only once it is inert no more (PageInert; the window holds the
// keyboard outside the cover meanwhile, PiWindow.xaml.cs): a page that takes the focus at the window's `focus`
// (Pi Roam's main area, ERNDL-1186) heard it while still inert, took nothing, and its keys scrolled nothing until a
// click. The window gave the web view the keyboard as the cover went, and the uncover landed a few calls later: a race,
// which the page, kept busy as it says ready, decides in the order things were sent. The test launches until three
// launches told (its recorder, put in place through DevTools while the sign-in's document is there, heard the route's
// document's window `focus`), each a fresh app. The recorder notes whether the document was inert at each window
// `focus`.
namespace Pi.UITests;

[TestClass]
[DoNotParallelize]
public sealed class FocusTests
{
	/// <summary>
	/// Notes, at each window <c>focus</c> of the document, whether it was inert (none noted yet: an empty list); and
	/// keeps the page busy for 400 ms after it said <c>ready</c>, so whatever the window sends as it shows the page
	/// waits in the page's queue in the order sent: a window <c>focus</c> sent as the cover goes comes before the
	/// uncover.
	/// </summary>
	const string Recorder = """
		(() => {
			window.__focused = [];
			addEventListener("focus", () => window.__focused.push(document.documentElement.inert));
			const webview = window.chrome?.webview;
			if (window !== window.top || webview === undefined) return;
			const post = webview.postMessage.bind(webview);
			webview.postMessage = (message) => {
				post(message);
				if (message?.kind !== "ready") return;
				const end = performance.now() + 400;
				while (performance.now() < end);
			};
		})();
		""";

	[TestMethod]
	public void APageShownAtLaunchGetsTheWindowsFocusOnlyOnceItIsInertNoMore()
	{
		int told = 0;
		for (int launch = 1; launch <= 10 && told < 3; launch++)
		{
			using var app = PiApp.LaunchWithDevTools();
			using var devTools = app.DevTools();
			devTools.OnEveryDocument(Recorder);
			app.WaitForPage();
			PiApp.Until(() => "the page's window focus", () => devTools.Evaluate("document.hasFocus()") == "true");
			string heard = devTools.Evaluate("window.__focused ?? null");
			// The route's document committed before the recorder was in place: this launch tells nothing.
			if (heard == "null") continue;
			told++;
			// The document has the focus, so it heard its window `focus` (it was not focused at its creation, under the
			// cover), and never while inert.
			Assert.IsTrue(heard.StartsWith("[false", StringComparison.Ordinal), $"launch {launch}: heard {heard}");
			Assert.IsFalse(
				heard.Contains("true", StringComparison.Ordinal), $"launch {launch}: heard while inert: {heard}");
		}
		Assert.AreEqual(3, told, "launches the recorder was in place for");
	}
}
