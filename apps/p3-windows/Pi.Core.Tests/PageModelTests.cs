// The window's model of its page (PageModel.cs), driven as PageHost drives it, with WebView2's events in the orders
// WebView2 raises them: it signs in and loads the owner link once the window is measured; a channel that answers after
// the window closed, or whose own timeout ends a try, changes nothing more, or asks again (a close while it waits ends
// the asking); a document a replaced navigation committed is asked again once the latest navigation ended without a
// document of its own (a download), in either order of that end and the commit, and shown on its answer, but an error
// page or an earlier sign-in's document is not; a document cut off before it said ready signs in once no navigation is
// under way, in either order of its failure and the end of a navigation away from it; the page's messages are taken
// from the Pi's origin only; a failed call into the web view is dropped for a closed model or a replaced document,
// retires the model once when the browser process ended (before or after WebView2 said so), and ends the app
// otherwise; a failed install loads nothing.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageModelTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly Uri Link = new("https://pi-stand-in.example/index.html?sign-in=1");
	static readonly CssRect[] Tabs = [new(100, 8, 80, 28)];

	/// <summary>The web view as the model sees it: what it was asked, recorded.</summary>
	sealed class View : IPageView
	{
		public bool BrowserExited { get; set; }
		public List<WindowState> Shown { get; } = [];
		public List<IReadOnlyList<CssRect>> Controls { get; } = [];
		public List<Uri> Navigated { get; } = [];
		public Uri? Trusted { get; private set; }
		public long Sequence { get; private set; }
		public int Gone { get; private set; }
		public Task Installed { get; set; } = Task.CompletedTask;

		public void Show(WindowState state) => Shown.Add(state);

		void IPageView.Controls(IReadOnlyList<CssRect> controls) => Controls.Add(controls);

		public void Trust(Uri? origin) => Trusted = origin;

		public long? AskForReady() => Trusted is null ? null : ++Sequence;

		public Task InstalledAsync() => Installed;

		/// <summary>Done at the first load.</summary>
		public TaskCompletionSource Loaded { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

		public void Navigate(Uri link)
		{
			lock (Navigated) Navigated.Add(link);
			Loaded.TrySetResult();
		}

		void IPageView.Gone() => Gone++;
	}

	/// <summary>A channel that answers as <see cref="Answer"/> says, counting the asks.</summary>
	sealed class Channel : IPiChannel
	{
		public Func<CancellationToken, Task<PiConnection>> Answer { get; set; } =
			_ => Task.FromResult(new PiConnection(Pi, Link));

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
		model = new PageModel(channel, view, TimeSpan.FromMilliseconds(1));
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
		model.InstallFailed(error);
		model.ScriptFailed(error, model.Commits);
		Assert.AreEqual(1, view.Gone);
		Assert.IsTrue(model.Closed);
		// The failure first, read from the process (Opus, Astra, review round 1: a timer decided it).
		var later = new View { BrowserExited = true };
		model = new PageModel(channel, later, TimeSpan.FromMilliseconds(1));
		model.Start();
		model.ScriptFailed(error, model.Commits);
		model.BrowserExited();
		model.InstallFailed(error);
		Assert.AreEqual(1, later.Gone);
	}

	[TestMethod]
	public void AFailedScriptForAReplacedDocumentIsDroppedAndAnyOtherFailureEndsTheApp()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false);
		int sentTo = model.Commits;
		model.NavigationStarting(2, Link.ToString());
		model.ContentLoading(2, errorPage: false);
		model.ScriptFailed(new InvalidOperationException("gone with its document"), sentTo);
		Assert.AreEqual(0, view.Gone);
		var current = new InvalidOperationException("no failure WebView2 documents");
		Assert.AreSame(
			current, Assert.Throws<InvalidOperationException>(() => model.ScriptFailed(current, model.Commits)));
		Assert.AreSame(current, Assert.Throws<InvalidOperationException>(() => model.InstallFailed(current)));
		// A closed model drops everything.
		model.Close();
		model.ScriptFailed(current, model.Commits);
		model.InstallFailed(current);
	}

	[TestMethod]
	public void AFailedInstallLoadsNothing()
	{
		view.Installed = Task.FromException(new InvalidOperationException("the browser ended"));
		view.BrowserExited = true;
		model.Start();
		model.Measured();
		CollectionAssert.AreEqual(Array.Empty<Uri>(), view.Navigated);
	}

	[TestMethod]
	public async Task AnInstallFinishingAfterANewerSignInLoadsNoOlderLink()
	{
		var installed = new TaskCompletionSource();
		view.Installed = installed.Task;
		SignInAndLoad();
		// The page's process ended under the install: a newer sign-in waits for the same install.
		model.RendererExited();
		installed.SetResult();
		// The loads go on where the test host runs continuations: maybe later, in the order they waited.
		await view.Loaded.Task.WaitAsync(TimeSpan.FromSeconds(10));
		await Settled();
		CollectionAssert.AreEqual(new[] { Link }, view.Navigated, "the newer sign-in's load only");
	}

	[TestMethod]
	public void AClosedModelCancelsEveryNavigation()
	{
		SignInAndLoad();
		model.Close();
		Assert.AreEqual(Navigation.Cancel, model.NavigationStarting(5, Link.ToString()));
	}
}
