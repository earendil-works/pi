// The window's model of its page (PageModel.cs), driven as PageHost drives it, with WebView2's events in the orders
// WebView2 raises them: it signs in and loads the owner link once the window is measured; a channel that answers after
// the window closed, or whose own timeout ends a try, changes nothing more, or asks again (a close while it waits ends
// the asking); a document a replaced navigation committed is asked again once the latest navigation ended without a
// document of its own (a download), in either order of that end and the commit, and shown on its answer, but an error
// page or an earlier sign-in's document is not; a document cut off before it said ready signs in once no navigation is
// under way, in either order of its failure and the end of a navigation away from it; the page's messages are taken
// from the Pi's origin only; a failed call into the web view is dropped for a closed model or a document a commit or a
// sign-in replaced, retires the model once when the browser process ended (before or after WebView2 said so), and
// otherwise signs in again, once until a page is shown (then it ends the app); a failed install loads nothing; a
// redirect is no new navigation.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageModelTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly Uri Link = LinkOf(1);

	/// <summary>The owner link of the <paramref name="signIn"/>-th sign-in.</summary>
	static Uri LinkOf(int signIn) => new($"https://pi-stand-in.example/index.html?sign-in={signIn}");
	static readonly CssRect[] Tabs = [new(100, 8, 80, 28)];

	/// <summary>The web view as the model sees it: what it was asked, recorded.</summary>
	sealed class View : IPageView
	{
		public bool BrowserExited { get; set; }

		/// <summary>
		/// The origin the first values' script in place serves; the Pi's, unless a test says otherwise.
		/// </summary>
		public Uri? Served { get; set; } = Pi;

		/// <summary>Why the web view was done, each time.</summary>
		public List<WebViewEnd> Ends { get; } = [];
		public List<WindowState> Shown { get; } = [];
		public List<IReadOnlyList<CssRect>> Controls { get; } = [];
		public List<Uri> Navigated { get; } = [];
		public Uri? Trusted { get; private set; }
		public long Sequence { get; private set; }
		public int Gone { get; private set; }
		/// <summary>What the install gives each wait for it, the first wait first.</summary>
		public Queue<Task> Installed { get; } = [];

		public void Show(WindowState state) => Shown.Add(state);

		void IPageView.Controls(IReadOnlyList<CssRect> controls) => Controls.Add(controls);

		public void Trust(Uri? origin) => Trusted = origin;

		public long? AskForReady() => Trusted is null ? null : ++Sequence;

		public Task InstalledAsync() => Installed.TryDequeue(out var next) ? next : Task.CompletedTask;

		/// <summary>Done at the first load.</summary>
		public TaskCompletionSource Loaded { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

		public void Navigate(Uri link)
		{
			lock (Navigated) Navigated.Add(link);
			Loaded.TrySetResult();
		}

		public bool ScriptServes(Uri origin) => Served == origin;

		/// <summary>The errors the app was ended with.</summary>
		public List<Exception> Ended { get; } = [];

		public void EndApp(Exception error) => Ended.Add(error);

		void IPageView.Gone(WebViewEnd reason)
		{
			Gone++;
			Ends.Add(reason);
		}
	}

	/// <summary>A channel that answers as <see cref="Answer"/> says, counting the asks.</summary>
	sealed class Channel : IPiChannel
	{
		/// <summary>A fresh owner link for each ask, as p3's: the n-th ask's is <see cref="LinkOf"/>(n).</summary>
		public Func<CancellationToken, Task<PiConnection>> Answer { get; set; }

		public Channel() => Answer = _ => Task.FromResult(new PiConnection(Pi, LinkOf(asked)));

		public int Asked => asked;

		int asked;

		/// <summary>Done once the channel was asked <paramref name="times"/> times.</summary>
		public TaskCompletionSource Reached(int times)
		{
			reached = (times, new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously));
			return reached.Value.Done;
		}

		(int Times, TaskCompletionSource Done)? reached;

		public string Key => "C:\\STAND-INS\\ONE";

		public Task<PiConnection> ConnectAsync(CancellationToken cancellation)
		{
			int now = Interlocked.Increment(ref asked);
			if (reached is { } wanted && now >= wanted.Times) wanted.Done.TrySetResult();
			return Answer(cancellation);
		}
	}

	View view = null!;
	Channel channel = null!;
	PageModel model = null!;

	/// <summary>A model of its own, with a view and a channel of their own.</summary>
	[TestInitialize]
	public void Make()
	{
		view = new View();
		channel = new Channel();
		model = new PageModel(channel, view, TimeSpan.FromMilliseconds(1), false);
	}

	/// <summary>Signs in, measured: the owner link loads as navigation 1, under way.</summary>
	void SignInAndLoad()
	{
		model.Start();
		model.Measured();
		Assert.AreEqual(Navigation.Allow, model.NavigationStarting(1, Link.ToString()));
	}

	/// <summary>
	/// A moment for the work a held answer let go on: the test host may run it later rather than at once.
	/// </summary>
	static Task Settled() => Task.Delay(100);

	/// <summary>Waits until <paramref name="done"/> holds: work the model went on with elsewhere did it.</summary>
	static async Task Eventually(Func<bool> done)
	{
		var clock = System.Diagnostics.Stopwatch.StartNew();
		while (!done())
		{
			if (clock.Elapsed > TimeSpan.FromSeconds(10)) Assert.Fail("not within 10 s");
			await Task.Delay(10);
		}
	}

	static WindowState Loading(long? document, bool navigating = false) =>
		new WindowState.Loading(Pi, document,
			navigating ? new NavigationState.UnderWay(false) : new NavigationState.None());

	static string Ready(long sequence) =>
		$$"""{"kind":"ready","version":{{HostBridge.Version}},"sequence":{{sequence}}}""";

	[TestMethod]
	public void ItSignsInAndLoadsTheOwnerLinkOnceTheWindowIsMeasured()
	{
		model.Start();
		Assert.AreEqual(new WindowState.Measuring(Pi, Link), model.State);
		Assert.AreEqual(Pi, view.Trusted);
		CollectionAssert.AreEqual(Array.Empty<Uri>(), view.Navigated);
		model.Measured();
		CollectionAssert.AreEqual(new[] { Link }, view.Navigated);
		Assert.AreEqual(Loading(null, navigating: true), model.State);
		model.NavigationStarting(1, Link.ToString());
		model.ContentLoading(1, errorPage: false);
		Assert.AreEqual(Loading(1), model.State);
		model.Message(Pi.ToString(), Ready(1));
		Assert.AreEqual(new WindowState.Shown(Pi, 1, false), model.State);
	}

	[TestMethod]
	public async Task AChannelAnswerAfterTheWindowClosedChangesNothing()
	{
		var held = new TaskCompletionSource<PiConnection>();
		channel.Answer = _ => held.Task;
		model.Start();
		model.Measured();
		model.Close();
		held.SetResult(new PiConnection(Pi, Link));
		await Settled();
		Assert.AreEqual(new WindowState.SigningIn(), model.State);
		Assert.IsNull(view.Trusted);
		CollectionAssert.AreEqual(Array.Empty<Uri>(), view.Navigated);
	}

	[TestMethod]
	public async Task AChannelsOwnTimeoutIsNoPiAndTheModelAsksAgainUntilTheWindowCloses()
	{
		// The channel's own cancellation, not the window's (Opus, Astra, review round 1: it ended the asking).
		channel.Answer = _ => Task.FromException<PiConnection>(new OperationCanceledException());
		var twice = channel.Reached(2);
		model.Start();
		await twice.Task.WaitAsync(TimeSpan.FromSeconds(10));
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		// Closed while it waits to ask again, or while the channel answers: no more asks, no more states.
		model.Close();
		int asked = channel.Asked;
		await Task.Delay(100);
		Assert.IsTrue(channel.Asked <= asked + 1, $"{channel.Asked} asks after {asked}");
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
	}

	[TestMethod]
	public async Task AChannelThatFailsAfterTheWindowClosedChangesNothing()
	{
		var held = new TaskCompletionSource<PiConnection>();
		channel.Answer = _ => held.Task;
		model.Start();
		model.Close();
		held.SetException(new IOException("the pipe broke"));
		await Settled();
		Assert.AreEqual(new WindowState.SigningIn(), model.State);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void ADocumentAReplacedNavigationLeftIsAskedAgainWhenTheLatestEndsWithoutADocumentInEitherOrder()
	{
		// Astra, review round 1: navigation 1 commits while 2 is the latest, then 2 ends as a download; 1's document
		// stayed covered for good at "loading: no document".
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString());
		model.ContentLoading(1, errorPage: false);
		Assert.AreEqual(Loading(null, navigating: true), model.State);
		model.NavigationCompleted(2, unreachable: false);
		var asked = (WindowState.Loading)model.State;
		Assert.AreEqual(view.Sequence, asked.Document, "asked with a new show");
		Assert.AreEqual(new NavigationState.None(), asked.Navigation);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(new WindowState.Shown(Pi, view.Sequence, false), model.State);

		// The download's end first, then the replaced navigation's commit.
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString());
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(Loading(null), model.State, "nothing to ask yet");
		model.ContentLoading(1, errorPage: false);
		Assert.AreEqual(Loading(view.Sequence), model.State);
	}

	[TestMethod]
	public void AnErrorPageOrADocumentOfAnEarlierSignInIsNotAskedAgain()
	{
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString());
		model.ContentLoading(1, errorPage: true);
		long sequence = view.Sequence;
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(Loading(null), model.State);
		Assert.AreEqual(sequence, view.Sequence, "no show sent");

		// Navigation 9 started before this sign-in (the page's process ended under it).
		Make();
		model.Start();
		model.Measured();
		Assert.AreEqual(Navigation.Allow, model.NavigationStarting(1, Link.ToString()));
		model.NavigationCompleted(1, unreachable: false);
		model.ContentLoading(9, errorPage: false);
		Assert.AreEqual(Loading(null), model.State);
	}

	[TestMethod]
	public void ADocumentCutOffBeforeItSaidReadySignsInOnceNoNavigationIsUnderWayInEitherOrder()
	{
		// Navigation 1 commits the document; navigation 2 starts from it and ends without a commit (a download);
		// navigation 1's load fails as if the Pi were gone, before or after 2 ended (Astra, Opus, Fable, review of the
		// numbers, rounds 2 to 4).
		void Begin()
		{
			Make();
			SignInAndLoad();
			model.ContentLoading(1, errorPage: false);
			model.NavigationStarting(2, Link.ToString());
		}

		Begin();
		model.NavigationCompleted(1, unreachable: true);
		Assert.AreEqual(1, channel.Asked, "navigation 2 is under way");
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(2, channel.Asked, "the failure first");

		Begin();
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(1, channel.Asked);
		model.NavigationCompleted(1, unreachable: true);
		Assert.AreEqual(2, channel.Asked, "the end of navigation 2 first");

		// It said ready meanwhile: shown, and its navigation's failure cuts nothing off, before or later.
		Begin();
		model.NavigationCompleted(1, unreachable: true);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.NavigationCompleted(2, unreachable: false);
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		Assert.AreEqual(1, channel.Asked);
		// Covered again by a hello in another version: a later end finds nothing cut off (Astra, Opus, review of the
		// numbers, round 4: the failure stayed recorded).
		model.Message(Pi.ToString(), $$"""{"kind":"hello","version":{{HostBridge.Version + 1}}}""");
		model.NavigationStarting(3, Link.ToString());
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void TheLatestNavigationFailingAsIfThePiWereGoneWithNoDocumentSignsIn()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: true);
		model.NavigationCompleted(1, unreachable: true);
		Assert.AreEqual(2, channel.Asked);
		// Cancelled: no sign of a Pi gone.
		Make();
		SignInAndLoad();
		model.NavigationCompleted(1, unreachable: false);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void ThePagesMessagesAreTakenFromThePisOriginOnly()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		model.Message("about:blank", Ready(view.Sequence));
		model.Message("https://elsewhere.example/", Ready(view.Sequence));
		model.Message("https://pi-stand-in.example:444/", Ready(view.Sequence));
		Assert.AreEqual(Loading(view.Sequence), model.State);
		string controls = $$"""
			{"kind":"controls","version":{{HostBridge.Version}},"sequence":{{view.Sequence}},
			"controls":[{"x":100,"y":8,"width":80,"height":28}]}
			""";
		model.Message("about:blank", controls);
		Assert.IsFalse(view.Controls.Any(list => list.Count > 0));
		model.Message(Pi + "index.html", controls);
		CollectionAssert.AreEqual(Tabs, view.Controls[^1].ToArray());
		model.Message(Pi + "index.html", Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	[TestMethod]
	public void TheBrowserGoneRetiresTheModelOnceWhetherAFailedCallOrProcessFailedComesFirst()
	{
		var error = new InvalidOperationException("the browser ended");
		// ProcessFailed first: the failure that follows is the retired view's.
		SignInAndLoad();
		model.BrowserExited();
		view.BrowserExited = true;
		model.InstallFailed(error, model.SignIns);
		model.ScriptFailed(error, model.Generation);
		Assert.AreEqual(1, view.Gone);
		Assert.IsTrue(model.Closed);
		// The failure first, read from the process (Opus, Astra, review round 1: a timer decided it).
		var later = new View { BrowserExited = true };
		model = new PageModel(channel, later, TimeSpan.FromMilliseconds(1), false);
		model.Start();
		model.ScriptFailed(error, model.Generation);
		model.BrowserExited();
		model.InstallFailed(error, model.SignIns);
		Assert.AreEqual(1, later.Gone);
	}

	[TestMethod]
	public async Task AFailedScriptForAnEarlierDocumentIsDroppedAndACurrentFailureIsAskedAgainThenSignsIn()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		int sentTo = model.Generation;
		model.NavigationStarting(2, Link.ToString());
		model.ContentLoading(2, errorPage: false);
		model.ScriptFailed(new InvalidOperationException("gone with its document"), sentTo);
		// A sign-in since (the page's process ended): a script sent before it is the document before's (Astra, review
		// round 2).
		sentTo = model.Generation;
		model.RendererExited();
		model.ScriptFailed(new InvalidOperationException("gone with its document"), sentTo);
		await Settled();
		Assert.AreEqual(2, channel.Asked, "the renderer's sign-in only");
		Assert.AreEqual(0, view.Gone);
		// A current failure: the document is asked again with a new show (Opus, the Polish review); a second one for the
		// same document signs in again, which loads the page anew (Astra, the Polish review).
		var current = new InvalidOperationException("the current document's");
		model.NavigationStarting(3, LinkOf(2).ToString());
		model.ContentLoading(3, errorPage: false);
		model.NavigationCompleted(3, unreachable: false);
		long sequence = view.Sequence;
		model.ScriptFailed(current, model.Generation);
		Assert.AreEqual(sequence + 1, view.Sequence, "asked again");
		Assert.AreEqual(2, channel.Asked);
		var third = channel.Reached(3);
		model.ScriptFailed(current, model.Generation);
		// More failures before the recovery's sign-in started are its cause's: no end, no second sign-in (Opus, the
		// Polish re-review).
		model.ScriptFailed(current, model.Generation);
		model.InstallFailed(current, model.SignIns);
		await third.Task.WaitAsync(TimeSpan.FromSeconds(10));
		await Eventually(() => view.Navigated.Contains(LinkOf(3)));
		// Again before a page was shown: the app ends, no loop of sign-ins, through the view (Opus, the Polish
		// re-review: thrown into WebView2's handler, it was lost).
		model.InstallFailed(current, model.SignIns);
		CollectionAssert.AreEqual(new[] { current }, view.Ended);
		Assert.IsTrue(model.Closed, "it does nothing more meanwhile");
		// Shown since: a failure signs in again (a model of its own).
		Make();
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		var again = channel.Reached(2);
		model.InstallFailed(current, model.SignIns);
		await again.Task.WaitAsync(TimeSpan.FromSeconds(10));
		Assert.AreEqual(0, view.Ended.Count);
		// A closed model drops everything.
		await Eventually(() => view.Navigated.Contains(LinkOf(2)));
		model.Close();
		model.ScriptFailed(current, model.Generation);
		model.InstallFailed(current, model.SignIns);
		Assert.AreEqual(0, view.Ended.Count);
	}

	[TestMethod]
	public async Task AFailedInstallLoadsNothingAndTheWindowSignsInAgain()
	{
		// It fails for the first wait only.
		view.Installed.Enqueue(Task.FromException(new InvalidOperationException("the install failed")));
		model.Start();
		model.Measured();
		CollectionAssert.AreEqual(Array.Empty<Uri>(), view.Navigated);
		// The sign-in again installs anew (here it succeeds; failing again before a page was shown would end the app).
		await Eventually(() => view.Navigated.Contains(LinkOf(2)));
	}

	[TestMethod]
	public async Task AnInstallFinishingAfterANewerSignInLoadsNoOlderLink()
	{
		var installed = new TaskCompletionSource();
		view.Installed.Enqueue(installed.Task);
		SignInAndLoad();
		// The page's process ended under the install: the newer sign-in loads at once, the older one's wait ends later.
		model.RendererExited();
		installed.SetResult();
		// The loads go on where the test host runs continuations: maybe later, in the order they waited.
		await view.Loaded.Task.WaitAsync(TimeSpan.FromSeconds(10));
		await Settled();
		CollectionAssert.AreEqual(new[] { LinkOf(2) }, view.Navigated, "the newer sign-in's load only");
	}

	[TestMethod]
	public void AScriptANavigationAbortedIsTheNextDocumentsBusinessOrAskedAgainWhenNoneCame()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		// A change in flight when a navigation starts: WebView2 aborts it (Opus, the Polish review).
		model.NavigationStarting(2, Link.ToString());
		long sequence = view.Sequence;
		model.ScriptFailed(new OperationCanceledException("aborted"), model.Generation);
		Assert.AreEqual(sequence, view.Sequence, "nothing sent while the navigation is under way");
		// It ends as a download: the document stays, and is asked again.
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(sequence + 1, view.Sequence);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		// One that commits asks its own document; the failure is forgotten.
		model.NavigationStarting(3, Link.ToString());
		model.ScriptFailed(new OperationCanceledException("aborted"), model.Generation);
		model.ContentLoading(3, errorPage: false);
		sequence = view.Sequence;
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(sequence, view.Sequence);
	}

	[TestMethod]
	public async Task ASignInThatStartedWhileARecoveryWaitedIsTheRecovery()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		model.NavigationCompleted(1, unreachable: false);
		var failed = new InvalidOperationException("the current document's");
		model.InstallFailed(failed, model.SignIns);
		// The page's process ended: that sign-in loads the page anew (Opus, the Polish re-review: the recovery signed in
		// again).
		model.RendererExited();
		await Settled();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { LinkOf(1), LinkOf(2) }, view.Navigated);
	}

	[TestMethod]
	public void AfterThePagesProcessEndedTheOwnerLinkLoadsWithoutWaitingForAnInstall()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		// An install that cannot finish until a document loads (Astra, the Polish re-review: the window resized while
		// the page's process was gone).
		view.Installed.Enqueue(new TaskCompletionSource().Task);
		int before = model.SignIns;
		model.RendererExited();
		CollectionAssert.AreEqual(new[] { LinkOf(1), LinkOf(2) }, view.Navigated);
		// An install of the sign-in before failing now is that sign-in's: dropped.
		model.InstallFailed(new InvalidOperationException("the earlier sign-in's"), before);
		Assert.AreEqual(2, channel.Asked);
	}

	[TestMethod]
	public void AfterThePagesProcessEndedAnotherPiGetsANewWebView()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		// The Pi started again on another port: no script in place serves it (Opus, the Polish re-review).
		channel.Answer = _ => Task.FromResult(
			new PiConnection(new Uri("https://pi-stand-in.example:8443"), new Uri("https://pi-stand-in.example:8443/")));
		model.RendererExited();
		CollectionAssert.AreEqual(new[] { WebViewEnd.NoScriptInPlace }, view.Ends);
		CollectionAssert.AreEqual(new[] { LinkOf(1) }, view.Navigated);
	}

	[TestMethod]
	public void APageProcessThatEndedBeforeTheFirstScriptWasInPlaceGetsANewWebView()
	{
		// No script registered yet for the Pi (its first add under way): the document would start without
		// `window.piHost` and never say ready (Astra, the Polish re-review).
		view.Served = null;
		SignInAndLoad();
		model.RendererExited();
		CollectionAssert.AreEqual(new[] { WebViewEnd.NoScriptInPlace }, view.Ends);
	}

	[TestMethod]
	public async Task ARecoveryPendingWhenAPageComesOnScreenStillSignsIn()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		// A resize's install fails while the document loads; then the document says ready (Astra, the Polish
		// re-review: showing it repairs no script for the next document).
		model.InstallFailed(new InvalidOperationException("failed"), model.SignIns);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		await Eventually(() => channel.Asked == 2);
	}

	[TestMethod]
	public async Task APageProcessThatEndedWhileSignedOutIsDecidedByTheScriptInPlace()
	{
		// Waiting for a Pi when the page's process ended, then a resize (Opus, the Polish re-review: the load waited for
		// an install WebView2 held).
		var answer = new TaskCompletionSource<PiConnection>();
		channel.Answer = _ => answer.Task;
		model.Start();
		model.Measured();
		model.RendererExited();
		view.Installed.Enqueue(new TaskCompletionSource().Task);
		answer.SetResult(new PiConnection(Pi, LinkOf(1)));
		await Eventually(() => view.Navigated.Contains(LinkOf(1)));
		Assert.AreEqual(0, view.Gone);
	}

	[TestMethod]
	public async Task AFailedInstallTheLoadWaitedForSignsInAgain()
	{
		// Decided by the load itself, whichever sign-in the view tags the install's run with (Opus, the Polish
		// re-review: a run of the sign-in before was dropped and the load waited for good).
		var installed = new TaskCompletionSource();
		view.Installed.Enqueue(installed.Task);
		model.Start();
		model.Measured();
		installed.SetException(new InvalidOperationException("the run failed"));
		await Eventually(() => view.Navigated.Contains(LinkOf(2)));
	}

	[TestMethod]
	public async Task ARecoveryPendingWhileAPageStaysShownStillSignsIn()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.NavigationStarting(2, Link.ToString());
		model.InstallFailed(new InvalidOperationException("failed"), model.SignIns);
		// A download ends the navigation: the page stays shown, which is no new page (Astra, the Polish re-review).
		model.NavigationCompleted(2, unreachable: false);
		await Eventually(() => channel.Asked == 2);
	}

	[TestMethod]
	public void ThePagesProcessEndingAgainBeforeAPageWasShownEndsTheApp()
	{
		SignInAndLoad();
		model.RendererExited();
		// A page shown since: the next end signs in again.
		model.NavigationStarting(5, LinkOf(2).ToString());
		model.ContentLoading(5, errorPage: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.RendererExited();
		Assert.AreEqual(3, channel.Asked);
		// Again with none shown: no loop of sign-ins (Opus, the Polish re-review).
		model.RendererExited();
		Assert.AreEqual(1, view.Ended.Count);
		Assert.IsTrue(model.Closed);
	}

	[TestMethod]
	public void ThePageProcesssBudgetLastsAcrossWebViewsUntilAPageIsShown()
	{
		// The web view before saw its page's process end with no page shown since (replaced for want of a script, or its
		// browser ended after that sign-in): this one's page process ending before a page was shown ends the app
		// (Astra, the Polish re-reviews).
		var ended = new PageModel(channel, view, TimeSpan.FromMilliseconds(1), false);
		ended.Start();
		ended.RendererExited();
		// Its browser ends: retiring it changes nothing of what it carries.
		ended.BrowserExited();
		Assert.IsTrue(ended.PageProcessEndedUnshown);
		model = new PageModel(channel, view, TimeSpan.FromMilliseconds(1), ended.PageProcessEndedUnshown);
		SignInAndLoad();
		model.RendererExited();
		Assert.AreEqual(1, view.Ended.Count);
		// One whose page process did not end (its browser alone ended) leaves the budget whole: a browser's end neither
		// spends nor refunds it.
		Make();
		model = new PageModel(channel, view, TimeSpan.FromMilliseconds(1), false);
		SignInAndLoad();
		model.RendererExited();
		Assert.AreEqual(0, view.Ended.Count);
		Assert.IsTrue(model.PageProcessEndedUnshown);
	}

	[TestMethod]
	public void ARedirectIsNoNewNavigation()
	{
		// Navigation 1 is replaced by 2, then redirected: WebView2 raises it with 1's id (Astra, the Polish review).
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString());
		Assert.AreEqual(Navigation.Allow, model.Redirecting(LinkOf(5).ToString()));
		Assert.AreEqual(Navigation.OpenOutside, model.Redirecting("https://elsewhere.example/"));
		model.ContentLoading(2, errorPage: false);
		Assert.AreEqual(Loading(view.Sequence), model.State, "2 is still the latest");
	}

	[TestMethod]
	public void AClosedModelCancelsEveryNavigation()
	{
		SignInAndLoad();
		model.Close();
		Assert.AreEqual(Navigation.Cancel, model.NavigationStarting(5, Link.ToString()));
	}
}
