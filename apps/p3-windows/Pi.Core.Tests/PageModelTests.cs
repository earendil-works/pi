// The window's model of its page (PageModel.cs), driven as PageHost drives it, with WebView2's events in the orders
// WebView2 raises them: it signs in and loads the owner link once the window is measured; a channel that answers after
// the window closed, or whose own timeout ends a try, changes nothing more, or asks again (a close while it waits ends
// the asking); each commit and each page hello in the app's version is answered with the app's hello, and the page
// shown on a ready to the latest; a bye and a hello in another version cover and ask nothing; the page's appearance is
// followed, its answers about the pointer handed on and the pointer given again after each hello, a message that does
// not fit reported, a route dropped; a document a replaced navigation committed is the window's once the latest
// navigation ended without a document of its own (a download), in either order of that end and the commit, and shown on
// its answer to the hello it was asked, also once the latest failed, or when it answered before; once the page ended
// the handshake (a bye), nothing asks it again, not an adoption, a script missed nor a failure; as is one an earlier
// sign-in's navigation commits, but an error page is not; a document cut off before it said ready signs in once no
// navigation is under way, in either order of its failure and the end of a navigation away from it, and a Pi gone again
// before a page was shown is asked for after the wait for a Pi; the page's messages are taken from the Pi's origin
// only; only a person opens another app; a failed call into the web view is dropped for a closed model or a document a
// commit or a sign-in replaced, retires the model once when the browser process ended (before or after WebView2 said
// so), and otherwise signs in again; after the page's process ended the window signs in again and loads at once; each
// recovery is made once until a page is shown, across web views, then the app ends; a redirect is no new navigation.
// The work the model goes on with later runs on the test's own thread (TestThread), when the test drains it.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageModelTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly Uri Link = LinkOf(1);

	/// <summary>A document of the Pi, as WebView2 gives its address at the commit.</summary>
	static readonly string PiPage = Pi + "stand-in.html";

	/// <summary>The owner link of the <paramref name="signIn"/>-th sign-in.</summary>
	static Uri LinkOf(int signIn) => new($"https://pi-stand-in.example/stand-in.html?sign-in={signIn}");

	/// <summary>A navigation the page started (a script, or a link the page itself followed).</summary>
	static readonly NavigationCause ByPage = new(UserInitiated: false, Redirected: false);

	/// <summary>A link a person clicked.</summary>
	static readonly NavigationCause Click = new(UserInitiated: true, Redirected: false);

	/// <summary>The web view as the model sees it: what it was asked, recorded.</summary>
	sealed class View : IPageView
	{
		public bool BrowserGone { get; set; }

		/// <summary>How many times the web view was done (its browser ended).</summary>
		public int Gone { get; private set; }
		public List<WindowState> Shown { get; } = [];
		public List<Uri> Navigated { get; } = [];
		public Uri? Trusted { get; private set; }
		/// <summary>The number of the hello sent last: what a document there can answer.</summary>
		public long Sequence { get; private set; }
		/// <summary>The numbers of the hellos sent, in order.</summary>
		public List<long> Hellos { get; } = [];
		/// <summary>How many times the pointer was given again.</summary>
		public int GivenAgain { get; private set; }
		public List<PageMessage.Pointer> Answers { get; } = [];
		public List<Appearance> Followed { get; } = [];
		public List<string> Reports { get; } = [];
		/// <summary>What each load throws, the first load first; a load with none left loads.</summary>
		public Queue<Exception> LoadFailures { get; } = [];

		public void Show(WindowState state) => Shown.Add(state);

		public void Trust(Uri? origin) => Trusted = origin;

		/// <summary>What the model says each hello is sent to, while <see cref="Stamp"/> is set.</summary>
		public List<ScriptSent> Asked { get; } = [];

		/// <summary>
		/// What the model says a script sent now is sent to (its <c>Sending</c>), as PageHost takes it.
		/// </summary>
		public Func<ScriptSent>? Stamp { get; set; }

		/// <summary>The numbers the model took: one it took but never sent is never <see cref="Sequence"/>.</summary>
		long taken;

		public long? TakeNumber() => Trusted is null ? null : ++taken;

		public void SendHello(long number)
		{
			Sequence = number;
			Hellos.Add(number);
			if (Stamp is { } stamp) Asked.Add(stamp());
		}

		public void GiveAgain() => GivenAgain++;

		public void Answered(PageMessage.Pointer answer) => Answers.Add(answer);

		public void Follow(Appearance preference) => Followed.Add(preference);

		public void Report(string why) => Reports.Add(why);

		/// <summary>The addresses loaded, as the web view got them.</summary>
		public List<string> Addresses { get; } = [];

		public void Navigate(string link)
		{
			if (LoadFailures.TryDequeue(out var failure)) throw failure;
			Addresses.Add(link);
			Navigated.Add(new Uri(link));
		}

		/// <summary>The errors the app was ended with.</summary>
		public List<Exception> Ended { get; } = [];

		public void EndApp(Exception error) => Ended.Add(error);

		void IPageView.Gone() => Gone++;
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
	RecoveryBudget budget = null!;
	PageModel model = null!;

	/// <summary>A model of its own, with a view, a channel and a window's budget of their own.</summary>
	[TestInitialize]
	public void Make()
	{
		view = new View();
		channel = new Channel();
		budget = new RecoveryBudget();
		model = Next();
	}

	/// <summary>The model of a web view the window made next: the same window's budget and channel.</summary>
	PageModel Next() => new(channel, view, budget, TimeSpan.FromMilliseconds(1));

	/// <summary>Signs in, measured: the owner link loads as navigation 1, under way.</summary>
	void SignInAndLoad()
	{
		model.Start();
		model.Measured();
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(1, Link.ToString(), ByPage));
	}

	/// <summary>Signs in and shows navigation 1's document.</summary>
	void SignInAndShow()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	/// <summary>A script for the current document fails twice: the model signs in again from its next turn.</summary>
	void FailTwice(Exception error)
	{
		model.ScriptFailed(error, model.Sending);
		model.ScriptFailed(error, model.Sending);
	}

	/// <summary>A loading state: the window's document if <paramref name="counts"/>, the hello awaited.</summary>
	static WindowState Loading(bool counts, long? asked, bool navigating = false) =>
		new WindowState.Loading(Pi, counts, asked,
			navigating ? new NavigationState.UnderWay(false) : new NavigationState.None());

	static string Ready(long sequence) =>
		$$"""{"kind":"ready","version":{{HostBridge.Version}},"sequence":{{sequence}}}""";

	static string Message(string kind, string fields = "") =>
		$$"""{"kind":"{{kind}}","version":{{HostBridge.Version}}{{fields}}}""";

	[TestMethod]
	public void ItSignsInAndLoadsTheOwnerLinkOnceTheWindowIsMeasured()
	{
		model.Start();
		Assert.AreEqual(new WindowState.Measuring(Pi, Link), model.State);
		Assert.AreEqual(Pi, view.Trusted);
		CollectionAssert.AreEqual(Array.Empty<Uri>(), view.Navigated);
		model.Measured();
		CollectionAssert.AreEqual(new[] { Link }, view.Navigated);
		Assert.AreEqual(Loading(false, null, navigating: true), model.State);
		model.NavigationStarting(1, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		Assert.AreEqual(Loading(true, 1), model.State);
		CollectionAssert.AreEqual(new long[] { 1 }, view.Hellos, "asked with the app's hello");
		model.Message(Pi.ToString(), Ready(1));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	}

	[TestMethod]
	public void TheOwnerLinkLoadsWithItsEscapes()
	{
		// Opus, review round 5: loaded in its display form (Uri.ToString()), the link lost escapes (`%20` became a
		// space).
		const string escaped = "https://pi-stand-in.example/_p3/owner?t=a%2Bb%3D%26c%20d";
		channel.Answer = _ => Task.FromResult(new PiConnection(Pi, new Uri(escaped)));
		model.Start();
		model.Measured();
		CollectionAssert.AreEqual(new[] { escaped }, view.Addresses);
	}

	[TestMethod]
	public void AChannelAnswerAfterTheWindowClosedChangesNothing() => TestThread.Run(thread =>
	{
		var held = new TaskCompletionSource<PiConnection>();
		channel.Answer = _ => held.Task;
		model.Start();
		model.Measured();
		model.Close();
		held.SetResult(new PiConnection(Pi, Link));
		thread.Drain();
		Assert.AreEqual(new WindowState.SigningIn(), model.State);
		Assert.IsNull(view.Trusted);
		CollectionAssert.AreEqual(Array.Empty<Uri>(), view.Navigated);
	});

	[TestMethod]
	public void AChannelsOwnTimeoutIsNoPiAndTheModelAsksAgainUntilTheWindowCloses() => TestThread.Run(async thread =>
	{
		// The channel's own cancellation, not the window's (Opus, Astra, review round 1: it ended the asking).
		channel.Answer = _ => Task.FromException<PiConnection>(new OperationCanceledException());
		var twice = channel.Reached(2);
		model.Start();
		await twice.Task;
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		// Closed while it waits to ask again, or while the channel answers: no more asks after the one a wait that ended
		// before the close let go, no more states.
		int asked = channel.Asked;
		model.Close();
		thread.Drain();
		Assert.IsTrue(channel.Asked <= asked + 1, $"{channel.Asked} asks after {asked}");
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
	});

	[TestMethod]
	public void AChannelThatFailsAfterTheWindowClosedChangesNothing() => TestThread.Run(thread =>
	{
		var held = new TaskCompletionSource<PiConnection>();
		channel.Answer = _ => held.Task;
		model.Start();
		model.Close();
		held.SetException(new IOException("the pipe broke"));
		thread.Drain();
		Assert.AreEqual(new WindowState.SigningIn(), model.State);
		Assert.AreEqual(1, channel.Asked);
	});

	[TestMethod]
	public void ADocumentAReplacedNavigationLeftIsShownWhenTheLatestEndsWithoutADocumentInEitherOrder()
	{
		// Astra, review round 1: navigation 1 commits while 2 is the latest, then 2 ends as a download; 1's document
		// stayed covered for good at "loading: no document".
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		Assert.AreEqual(Loading(false, view.Sequence, navigating: true), model.State, "asked, not the window's");
		long first = view.Sequence;
		model.NavigationCompleted(2, unreachable: false);
		// Adopted, its ask kept: nothing asked anew (Astra, review of the migration, round 4).
		Assert.AreEqual(Loading(true, first), model.State, "the window's, its ask kept");
		CollectionAssert.AreEqual(new[] { first }, view.Hellos);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(first));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);

		// The download's end first, then the replaced navigation's commit.
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(Loading(false, null), model.State, "nothing to ask yet");
		int givenAgain = view.GivenAgain;
		model.ContentLoading(1, errorPage: false, PiPage);
		Assert.AreEqual(Loading(true, view.Sequence), model.State);
		// The window's at its commit, asked once by the commit's own hello (Astra, review of the migration, round 1: a
		// second hello and pointer right after it).
		CollectionAssert.AreEqual(new long[] { 1 }, view.Hellos);
		Assert.AreEqual(givenAgain + 1, view.GivenAgain);
		model.Message(Pi.ToString(), Ready(1));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	}

	[TestMethod]
	public void AReplacedNavigationsDocumentThatSaidReadyIsShownWhenTheLatestEndsWithoutADocumentFailedOrNot()
	{
		// Astra, review of the migration, round 3: its ready was dropped; the latest navigation failing then signed in
		// again and navigated away from a ready page, and its cancel asked the page once more.
		foreach (bool unreachable in new[] { true, false })
		{
			Make();
			SignInAndLoad();
			model.NavigationStarting(2, Link.ToString(), ByPage);
			model.ContentLoading(1, errorPage: false, PiPage);
			model.Message(Pi.ToString(), Ready(view.Sequence));
			model.NavigationCompleted(2, unreachable);
			Assert.AreEqual(new WindowState.Shown(Pi, false), model.State, $"unreachable: {unreachable}");
			Assert.AreEqual(1, view.Hellos.Count, $"asked once (unreachable: {unreachable})");
			Assert.AreEqual(1, channel.Asked, $"no sign-in (unreachable: {unreachable})");
		}
	}

	[TestMethod]
	public void AReplacedNavigationsDocumentIsAdoptedWhenTheLatestFailsBeforeItsReady()
	{
		// Astra, review of the migration, round 3: the latest navigation failing as if the Pi were gone signed in again
		// and navigated away from it.
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(2, unreachable: true);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.AreEqual(1, view.Hellos.Count, "adopted, its ask kept");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	}

	[TestMethod]
	public void AnAboutPageAReplacedNavigationLeftIsNoDocumentOfThePi()
	{
		// Astra, review of the migration, round 3: an `about:blank` the window let load was adopted when the latest
		// navigation failed, and the window stayed covered instead of signing in again.
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, "about:blank");
		model.NavigationCompleted(2, unreachable: true);
		Assert.AreEqual(2, channel.Asked, "signed in again");
		// Its own latest navigation's commit makes it no document of the window's either.
		Make();
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, "about:blank");
		Assert.AreEqual(Loading(false, view.Sequence, navigating: true), model.State);
	}

	[TestMethod]
	public void NothingAsksADocumentAgainOnceItSaidBye() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 4: adopting it at the latest navigation's end, a script it missed and a
		// failure heard after its bye each sent a hello it never asked for.
		SignInAndLoad();
		view.Stamp = () => model.Sending;
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		model.ScriptFailed(new OperationCanceledException("aborted"), view.Asked[^1]);
		model.Message(Pi.ToString(), Message("bye"));
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(Loading(true, null), model.State, "adopted, nothing asked");
		model.ScriptFailed(new InvalidOperationException("a change after the bye"), model.Sending);
		model.ScriptFailed(new InvalidOperationException("another"), model.Sending);
		thread.Drain();
		CollectionAssert.AreEqual(new long[] { 1 }, view.Hellos, "no hello since the commit's");
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		// Its bridge back (an apply of the plugin): its hello is answered, and the page shown on its ready.
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	});

	[TestMethod]
	public void TheDocumentBeforeASignInIsNotShownByItsReady() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 3: the owner link's load ended without a document, and the document of
		// the sign-in before, still there, said hello and ready.
		SignInAndShow();
		FailTwice(new InvalidOperationException("failed"));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "signed in again");
		model.NavigationStarting(2, LinkOf(2).ToString(), ByPage);
		model.NavigationCompleted(2, unreachable: false);
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Loading>(model.State, "covered");
	});

	[TestMethod]
	public void AnErrorPageIsNotAskedAgainButADocumentAnEarlierSignInsNavigationCommitsIsShown()
	{
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: true, PiPage);
		long sequence = view.Sequence;
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(Loading(false, sequence), model.State);
		Assert.AreEqual(sequence, view.Sequence, "no hello sent again");

		// Navigation 9 started before this sign-in, and commits on the Pi after the owner link's load ended without a
		// document: the window's, else it stayed covered for good (Astra, review of the migration, round 2).
		Make();
		SignInAndLoad();
		model.NavigationCompleted(1, unreachable: false);
		model.ContentLoading(9, errorPage: false, PiPage);
		Assert.AreEqual(Loading(true, view.Sequence), model.State);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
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
			model.ContentLoading(1, errorPage: false, PiPage);
			model.NavigationStarting(2, Link.ToString(), ByPage);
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
		model.NavigationStarting(3, Link.ToString(), ByPage);
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void TheLatestNavigationFailingAsIfThePiWereGoneWithNoDocumentSignsIn()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: true, PiPage);
		model.NavigationCompleted(1, unreachable: true);
		Assert.AreEqual(2, channel.Asked);
		// Cancelled: no sign of a Pi gone.
		Make();
		SignInAndLoad();
		model.NavigationCompleted(1, unreachable: false);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void APiGoneAgainBeforeAPageWasShownIsAskedForAfterTheWait() => TestThread.Run(async thread =>
	{
		// Astra, review round 3: each failed load asked for a fresh owner link at once.
		SignInAndLoad();
		model.ContentLoading(1, errorPage: true, PiPage);
		model.NavigationCompleted(1, unreachable: true);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "the first time at once");
		model.NavigationStarting(2, LinkOf(2).ToString(), ByPage);
		model.ContentLoading(2, errorPage: true, PiPage);
		var third = channel.Reached(3);
		model.NavigationCompleted(2, unreachable: true);
		// Before the test's thread runs anything the wait's timer queued (Opus, Astra, the fixes' review: a drain here
		// raced the 1 ms wait).
		Assert.AreEqual(2, channel.Asked, "again: not at once");
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		await third.Task;
		CollectionAssert.AreEqual(new[] { LinkOf(1), LinkOf(2), LinkOf(3) }, view.Navigated, "after the wait");
	});

	[TestMethod]
	public void OnlyAPersonOpensAnotherApp()
	{
		// Opus, review round 2: the rule lived in PageHost's handlers, where no test reached it.
		SignInAndShow();
		var elsewhere = new Uri("https://elsewhere.example/");
		var state = model.State;
		Assert.AreEqual(new Navigation.Cancel(), model.NavigationStarting(5, elsewhere.ToString(), ByPage), "a script");
		Assert.AreEqual(
			new Navigation.Cancel(),
			model.NavigationStarting(1, elsewhere.ToString(), new NavigationCause(UserInitiated: true, Redirected: true)),
			"a redirect of a click");
		Assert.AreEqual(new Navigation.Cancel(), model.NewWindow(elsewhere.ToString(), userInitiated: false));
		Assert.AreEqual(state, model.State, "nothing started");
		var opened = new Navigation.OpenOutside(elsewhere);
		Assert.AreEqual(opened, model.NavigationStarting(6, elsewhere.ToString(), Click));
		Assert.AreEqual(opened, model.NewWindow(elsewhere.ToString(), userInitiated: true));
		Assert.AreEqual(state, model.State, "the window stays");
	}

	[TestMethod]
	public void TheBrowserGoneFirstRetiresTheModelAndTheFailureAfterIsTheRetiredViews()
	{
		SignInAndLoad();
		model.BrowserExited();
		view.BrowserGone = true;
		model.ScriptFailed(new InvalidOperationException("the browser ended"), model.Sending);
		Assert.AreEqual(1, view.Gone);
		Assert.IsTrue(model.Closed);
	}

	[TestMethod]
	public void AFailedCallBeforeTheBrowserSaidItEndedRetiresTheModelOnce()
	{
		// Read from the process (Opus, Astra, review round 1: a timer decided it).
		view.BrowserGone = true;
		model.Start();
		model.ScriptFailed(new InvalidOperationException("the browser ended"), model.Sending);
		model.BrowserExited();
		Assert.AreEqual(1, view.Gone);
	}

	[TestMethod]
	public void ALoadRefusedWithTheBrowserGoneRetiresTheModel()
	{
		view.BrowserGone = true;
		view.LoadFailures.Enqueue(new InvalidOperationException("the browser ended"));
		model.Start();
		model.Measured();
		Assert.AreEqual(1, view.Gone);
		Assert.AreEqual(0, view.Ended.Count);
	}

	[TestMethod]
	public void ARefusedLoadSignsInAgain() => TestThread.Run(thread =>
	{
		// Here the second load goes through; refused again before a page was shown, the app would end.
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		CollectionAssert.AreEqual(Array.Empty<Uri>(), view.Navigated);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { LinkOf(2) }, view.Navigated);
	});

	[TestMethod]
	public void AFailedScriptForADocumentACommitOrASignInReplacedIsDropped() => TestThread.Run(thread =>
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		var sentTo = model.Sending;
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.ScriptFailed(new InvalidOperationException("gone with its document"), sentTo);
		// A sign-in since (the page's process ended): a script sent before it is the document before's (Astra, review
		// round 2).
		sentTo = model.Sending;
		model.RendererExited();
		model.ScriptFailed(new InvalidOperationException("gone with its document"), sentTo);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "the renderer's sign-in only");
		Assert.AreEqual(0, view.Gone);
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void ACurrentFailureIsAskedAgainThenSignsInOnce() => TestThread.Run(thread =>
	{
		// The document is asked again with a new hello (Opus, the Polish review); a second failure for the same document
		// signs in again, which loads the page anew (Astra, the Polish review).
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		var current = new InvalidOperationException("the current document's");
		long sequence = view.Sequence;
		model.ScriptFailed(current, model.Sending);
		Assert.AreEqual(sequence + 1, view.Sequence, "asked again");
		model.ScriptFailed(current, model.Sending);
		// More failures before the recovery's sign-in started are its cause's: no end, no second sign-in (Opus, the
		// Polish re-review).
		model.ScriptFailed(current, model.Sending);
		Assert.AreEqual(1, channel.Asked, "from the model's next turn");
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { LinkOf(1), LinkOf(2) }, view.Navigated);
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void AnOlderFailureTheRecoveryHelloSupersededSignsNothingIn() => TestThread.Run(thread =>
	{
		// Astra, review round 5: two changes in flight; the first one's failure was answered by a fresh hello the page
		// said ready to, and the second, older failure then signed in again and replaced the healthy page.
		SignInAndShow();
		view.Stamp = () => model.Sending;
		var first = model.Sending;
		var second = model.Sending;
		model.ScriptFailed(new InvalidOperationException("the first change"), first);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.ScriptFailed(new InvalidOperationException("the second change"), second);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "the page stays");
		// The recovery hello's own failure is the document's.
		model.ScriptFailed(new InvalidOperationException("the hello"), view.Asked[^1]);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
	});

	[TestMethod]
	public void AnOlderFailureTheRecoveryHelloSupersededSendsNothingAcrossADownload() => TestThread.Run(thread =>
	{
		// Astra, the fixes' review of round 5: a navigation's free hello came before the check, and its failure would
		// have reloaded the page. The older failures come during a download and after one.
		SignInAndShow();
		view.Stamp = () => model.Sending;
		var first = model.Sending;
		var second = model.Sending;
		var third = model.Sending;
		model.ScriptFailed(new InvalidOperationException("the first change"), first);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		int asked = view.Asked.Count;
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ScriptFailed(new InvalidOperationException("the second change"), second);
		model.NavigationCompleted(2, unreachable: false);
		model.NavigationStarting(3, Link.ToString(), ByPage);
		model.NavigationCompleted(3, unreachable: false);
		model.ScriptFailed(new InvalidOperationException("the third change"), third);
		thread.Drain();
		Assert.AreEqual(asked, view.Asked.Count, "no hello sent");
		Assert.AreEqual(1, channel.Asked);
	});

	[TestMethod]
	public void AFailureAnyLaterHelloSupersededSignsNothingIn() => TestThread.Run(thread =>
	{
		// Astra, review round 6: the document's retry spent, a change sent during a download and one after it; the first
		// one's failure got a free hello, which carried the second one's values and was answered, and the second one's
		// failure then signed in again.
		SignInAndShow();
		model.ScriptFailed(new InvalidOperationException("a failure"), model.Sending);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		var during = model.Sending;
		model.NavigationCompleted(2, unreachable: false);
		var after = model.Sending;
		long sequence = view.Sequence;
		model.ScriptFailed(new InvalidOperationException("the change during the download"), during);
		Assert.AreEqual(sequence + 1, view.Sequence, "a fresh hello");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.ScriptFailed(new InvalidOperationException("the change after it"), after);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no new owner link");
		CollectionAssert.AreEqual(new[] { LinkOf(1) }, view.Navigated);
	});

	[TestMethod]
	public void AHelloSentSinceAnswersAMissedScriptToo() => TestThread.Run(thread =>
	{
		// Astra, the fixes' review of round 6: navigation 2 commits while 3 is under way and its hello fails (missed); 3
		// ends as a download and the hello that asks 2's document again is answered; the next download sent one more.
		SignInAndShow();
		view.Stamp = () => model.Sending;
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationStarting(3, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.ScriptFailed(new OperationCanceledException("aborted"), view.Asked[^1]);
		model.NavigationCompleted(3, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		int asked = view.Asked.Count;
		model.NavigationStarting(4, Link.ToString(), ByPage);
		model.NavigationCompleted(4, unreachable: false);
		thread.Drain();
		Assert.AreEqual(asked, view.Asked.Count, "no hello for a script the hello since answered");
	});

	[TestMethod]
	public void ARecoveryANewDocumentOvertookIsDropped() => TestThread.Run(thread =>
	{
		// Astra, review round 7: the document's script and its retry failed, and before the queued sign-in ran a new
		// document committed with its own hello; the sign-in then spent an owner link and navigated away from it.
		SignInAndShow();
		FailTwice(new InvalidOperationException("the first document's"));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		CollectionAssert.AreEqual(new[] { LinkOf(1) }, view.Navigated);
		// The dropped recovery spent nothing: the new document's own failure, before it was shown, still gets one (Astra,
		// the fixes' review of round 7: the app ended instead).
		model.NavigationCompleted(2, unreachable: false);
		FailTwice(new InvalidOperationException("the new document's"));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "a sign-in again");
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void ARecoveryADocumentThatBecameTheWindowsByItsReadyOvertookIsDropped() => TestThread.Run(thread =>
	{
		// Opus, review of the migration, round 3: a replaced navigation's document said ready while the latest was under
		// way, and the recovery queued for the document before still signed in and navigated away from it.
		SignInAndShow();
		FailTwice(new InvalidOperationException("the first document's"));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationStarting(3, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	});

	[TestMethod]
	public void ARecoveryTheDocumentsBridgeStartingAgainOvertookIsDropped() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 5: the document's scripts failed twice, then its bridge said bye and
		// hello (an apply of the plugin) and got the current values; the recovery still signed in and navigated away.
		SignInAndShow();
		FailTwice(new InvalidOperationException("the document's"));
		model.Message(Pi.ToString(), Message("bye"));
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		model.Message(Pi.ToString(), Ready(view.Sequence));
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
		// Its own failures since still recover.
		FailTwice(new InvalidOperationException("again"));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
	});

	[TestMethod]
	public void AScriptsRecoveryIsDroppedOnceAnotherDocumentCommitted() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 6: the failed scripts' document was replaced by a document of a
		// replaced navigation, not the window's yet, and the recovery ran before its ready, navigating away from it and
		// from the latest navigation under way.
		SignInAndShow();
		FailTwice(new InvalidOperationException("the first document's"));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationStarting(3, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		CollectionAssert.AreEqual(new[] { LinkOf(1) }, view.Navigated);
	});

	[TestMethod]
	public void ARecoveryOfAScriptWhoseHandshakeThePageEndedIsDropped() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 5: the page's bridge removed (a bye) or of another version, and the
		// recovery queued before still signed in; the page stays covered until the person reloads (ERNDL-1474, 5).
		foreach (string ending in new[] { Message("bye"), "{\"kind\":\"hello\",\"version\":2}" })
		{
			Make();
			SignInAndShow();
			FailTwice(new InvalidOperationException("the document's"));
			model.Message(Pi.ToString(), ending);
			thread.Drain();
			Assert.AreEqual(1, channel.Asked, $"no sign-in: {ending}");
			Assert.IsInstanceOfType<WindowState.Loading>(model.State, ending);
		}
	});

	[TestMethod]
	public void ARefusedLoadSignsInAgainWhateverThePageThereSays() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 5: a load's failure is no handshake's: the old page there saying hello
		// does not drop its recovery.
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { LinkOf(2) }, view.Navigated);
	});

	[TestMethod]
	public void ANewDocumentsFailureReplacesTheRecoveryStillPendingForTheOneBefore() => TestThread.Run(thread =>
	{
		// Astra, the fixes' re-review of round 7: document A fails twice, B commits and fails twice before A's recovery
		// ran; one recovery signs in (B's), and the app does not end.
		SignInAndShow();
		FailTwice(new InvalidOperationException("A's"));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.NavigationCompleted(2, unreachable: false);
		FailTwice(new InvalidOperationException("B's"));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "one sign-in again");
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void ARecoveryADocumentAReplacedNavigationLeftOvertookIsDropped() => TestThread.Run(thread =>
	{
		// Astra, the fixes' review of round 7: navigation 2 commits while 3 is under way, 3 ends as a download, and 2's
		// document becomes the window's (then through a fresh hello, now adopted with its ask); the recovery queued
		// before still navigated away from it.
		SignInAndShow();
		FailTwice(new InvalidOperationException("the first document's"));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationStarting(3, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.NavigationCompleted(3, unreachable: false);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
	});

	[TestMethod]
	public void AFailureAgainBeforeAPageWasShownEndsTheApp() => TestThread.Run(thread =>
	{
		// No loop of sign-ins; the app ends through the view (Opus, the Polish re-review: thrown into WebView2's
		// handler, it was lost).
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		FailTwice(new InvalidOperationException("the first"));
		thread.Drain();
		model.NavigationStarting(2, LinkOf(2).ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.NavigationCompleted(2, unreachable: false);
		var again = new InvalidOperationException("again");
		FailTwice(again);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { again }, view.Ended);
		Assert.IsTrue(model.Closed, "it does nothing more meanwhile");
	});

	[TestMethod]
	public void AFailureAfterAPageWasShownSignsInAgain() => TestThread.Run(thread =>
	{
		SignInAndShow();
		FailTwice(new InvalidOperationException("the first"));
		thread.Drain();
		model.NavigationStarting(2, LinkOf(2).ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.NavigationCompleted(2, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		FailTwice(new InvalidOperationException("another, after a page was shown"));
		thread.Drain();
		Assert.AreEqual(3, channel.Asked);
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void AClosedModelDropsEveryFailure() => TestThread.Run(thread =>
	{
		SignInAndShow();
		model.Close();
		FailTwice(new InvalidOperationException("after the close"));
		thread.Drain();
		Assert.AreEqual(1, channel.Asked);
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void AScriptANavigationAbortedIsTheNextDocumentsBusinessOrAskedAgainWhenNoneCame()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		// A change in flight when a navigation starts: WebView2 aborts it (Opus, the Polish review).
		model.NavigationStarting(2, Link.ToString(), ByPage);
		long sequence = view.Sequence;
		model.ScriptFailed(new OperationCanceledException("aborted"), model.Sending);
		Assert.AreEqual(sequence, view.Sequence, "nothing sent while the navigation is under way");
		// It ends as a download: the document stays, and is asked again.
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(sequence + 1, view.Sequence);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		// One that commits asks its own document; the failure is forgotten.
		model.NavigationStarting(3, Link.ToString(), ByPage);
		model.ScriptFailed(new OperationCanceledException("aborted"), model.Sending);
		model.ContentLoading(3, errorPage: false, PiPage);
		sequence = view.Sequence;
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(sequence, view.Sequence);
	}

	[TestMethod]
	public void ADocumentDownloadsLeftIsAskedAgainForFreeInEveryOrderAndOnlyItsOwnFailuresSignIn() =>
		TestThread.Run(thread =>
		{
			// Astra, review round 2: the second aborted script spent the document's retry and reloaded a healthy page.
			// The script is sent before the download starts or while it is under way, and its failure comes before the
			// download's end or after it (Astra, the fixes' reviews); each case twice.
			SignInAndShow();
			ulong download = 1;
			foreach (bool sentDuring in new[] { false, true, false, true })
			{
				foreach (bool failureFirst in new[] { true, false })
				{
					download++;
					var before = model.Sending;
					model.NavigationStarting(download, Link.ToString(), ByPage);
					var sent = sentDuring ? model.Sending : before;
					long sequence = view.Sequence;
					if (failureFirst) model.ScriptFailed(new OperationCanceledException("aborted"), sent);
					model.NavigationCompleted(download, unreachable: false);
					if (!failureFirst) model.ScriptFailed(new OperationCanceledException("aborted"), sent);
					Assert.AreEqual(sequence + 1, view.Sequence, $"a fresh hello after download {download}");
					model.Message(Pi.ToString(), Ready(view.Sequence));
					Assert.IsInstanceOfType<WindowState.Shown>(model.State);
				}
			}
			thread.Drain();
			Assert.AreEqual(1, channel.Asked, "no sign-in");
			// That hello failing is the document's own failure: asked again once, then a sign-in.
			FailTwice(new InvalidOperationException("the hello failed"));
			thread.Drain();
			Assert.AreEqual(2, channel.Asked);
		});

	[TestMethod]
	public void ACommitsOwnHelloFailingIsTheDocumentsFailure() => TestThread.Run(thread =>
	{
		// Astra, the fixes' reviews: sent before the state machine heard of the commit, the hello was stamped as sent
		// during the navigation, and its failure got a free retry.
		SignInAndLoad();
		view.Stamp = () => model.Sending;
		model.ContentLoading(1, errorPage: false, PiPage);
		var failed = new InvalidOperationException("the hello failed");
		model.ScriptFailed(failed, view.Asked[^1]);
		Assert.AreEqual(2, view.Asked.Count, "asked again once");
		model.ScriptFailed(failed, view.Asked[^1]);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "then a sign-in");
	});

	[TestMethod]
	public void ASignInThatStartedWhileARecoveryWaitedIsTheRecovery() => TestThread.Run(thread =>
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		FailTwice(new InvalidOperationException("the current document's"));
		// The page's process ended: that sign-in loads the page anew (Opus, the Polish re-review: the recovery signed
		// in again).
		model.RendererExited();
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { LinkOf(1), LinkOf(2) }, view.Navigated);
	});

	[TestMethod]
	public void ARecoveryPendingWhenAPageComesOnScreenOrStaysShownStillSignsIn() => TestThread.Run(thread =>
	{
		// The document's script fails twice while it loads; then it says ready (Astra, the Polish re-review: showing it
		// repairs nothing the failure broke).
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		FailTwice(new InvalidOperationException("failed"));
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		// Shown already: a download ends a navigation and the page stays shown, which is no new page (Astra, the Polish
		// re-review).
		Make();
		SignInAndShow();
		FailTwice(new InvalidOperationException("failed"));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationCompleted(2, unreachable: false);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
	});

	[TestMethod]
	public void ThePagesProcessEndingAgainBeforeAPageWasShownEndsTheApp()
	{
		SignInAndLoad();
		model.RendererExited();
		// A page shown since: the next end signs in again.
		model.NavigationStarting(5, LinkOf(2).ToString(), ByPage);
		model.ContentLoading(5, errorPage: false, PiPage);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.RendererExited();
		Assert.AreEqual(3, channel.Asked);
		// Again with none shown: no loop of sign-ins (Opus, the Polish re-review).
		model.RendererExited();
		Assert.AreEqual(1, view.Ended.Count);
		Assert.IsTrue(model.Closed);
	}

	[TestMethod]
	public void ThePagesProcessEndingAgainInTheNextWebViewBeforeAPageWasShownEndsTheApp()
	{
		// Opus, Astra, review round 2: the limits lived in two layers. The page's process ended, then the browser.
		SignInAndLoad();
		model.RendererExited();
		model.BrowserExited();
		model = Next();
		SignInAndLoad();
		model.RendererExited();
		Assert.AreEqual(1, view.Ended.Count);
	}

	[TestMethod]
	public void ASignInAgainSpentInOneWebViewStaysSpentInTheNext() => TestThread.Run(thread =>
	{
		// Astra, review round 2: a spent sign-in retry did not survive a replacement. The retry is spent once its sign-in
		// started (a recovery that never ran spends nothing: Astra, the fixes' review of round 7).
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		FailTwice(new InvalidOperationException("failed"));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "the sign-in again");
		model.BrowserExited();
		model = Next();
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		var again = new InvalidOperationException("failed again");
		FailTwice(again);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { again }, view.Ended);
	});

	[TestMethod]
	public void BrowsersEndingInALoopEndTheAppAndAPageShownGivesTheReplacementBack()
	{
		// The browser ending again in the next web view before a page was shown ends the app; a page shown between gives
		// the replacement back.
		SignInAndLoad();
		model.BrowserExited();
		model = Next();
		SignInAndShow();
		model.BrowserExited();
		model = Next();
		SignInAndLoad();
		model.BrowserExited();
		Assert.AreEqual(2, view.Gone);
		Assert.IsInstanceOfType<AppEndException>(view.Ended.Single());
	}

	[TestMethod]
	public void AfterThePagesProcessEndedTheWindowSignsInAgainAndLoadsAtOnce()
	{
		// Nothing is put in the page before its own scripts run any more, so nothing is waited for (Astra, the Polish
		// re-review: the load waited for an install WebView2 held after the process ended).
		SignInAndShow();
		model.RendererExited();
		CollectionAssert.AreEqual(new[] { LinkOf(1), LinkOf(2) }, view.Navigated);
		Assert.AreEqual(0, view.Gone);
		model.NavigationStarting(2, LinkOf(2).ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	[TestMethod]
	public void APageHelloIsAnsweredWithTheAppsHelloAndCoversUntilItsReady()
	{
		SignInAndShow();
		long before = view.Sequence;
		int again = view.GivenAgain;
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"dark\""));
		Assert.AreEqual(before + 1, view.Sequence, "answered with a new number");
		Assert.AreEqual(Loading(true, before + 1), model.State);
		Assert.AreEqual(again + 1, view.GivenAgain, "the pointer given again after the hello");
		CollectionAssert.AreEqual(new[] { Appearance.Dark }, view.Followed);
		model.Message(Pi.ToString(), Ready(before));
		Assert.AreEqual(Loading(true, before + 1), model.State, "a ready to the hello before");
		model.Message(Pi.ToString(), Ready(before + 1));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	}

	[TestMethod]
	public void AByeOrAHelloInAnotherVersionCoversAndAsksNothing()
	{
		foreach (string message in new[] { Message("bye"), "{\"kind\":\"hello\",\"version\":2}" })
		{
			Make();
			SignInAndShow();
			long sequence = view.Sequence;
			int again = view.GivenAgain;
			model.Message(Pi.ToString(), message);
			Assert.AreEqual(Loading(true, null), model.State, message);
			Assert.AreEqual(sequence, view.Sequence, $"nothing asked: {message}");
			Assert.AreEqual(again + 1, view.GivenAgain, $"the pointer given again: {message}");
			// The leaving document's ready counts for nothing; only one to a later hello does.
			model.Message(Pi.ToString(), Ready(sequence));
			Assert.AreEqual(Loading(true, null), model.State, message);
			model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
			model.Message(Pi.ToString(), Ready(view.Sequence));
			Assert.IsInstanceOfType<WindowState.Shown>(model.State, message);
		}
	}

	[TestMethod]
	public void TheWindowFollowsTheAppearanceTakesThePointersAnswersAndReportsWhatDoesNotFit()
	{
		SignInAndShow();
		model.Message(Pi.ToString(), Message("appearance", ",\"preference\":\"light\""));
		model.Message(Pi.ToString(), Message("appearance", ",\"preference\":\"system\""));
		CollectionAssert.AreEqual(new[] { Appearance.Light, Appearance.System }, view.Followed);
		model.Message(Pi.ToString(), Message("pointer", ",\"sequence\":3,\"ask\":7,\"control\":null"));
		CollectionAssert.AreEqual(new[] { new PageMessage.Pointer(3, 7, null) }, view.Answers);
		var state = model.State;
		// A route, which the app does not speak, is dropped; a kind the spec does not name is ignored quietly; a known
		// kind that does not fit is reported, and changes nothing.
		model.Message(Pi.ToString(), Message("route", ",\"key\":\"/\",\"title\":\"\",\"entry\":\"push\""));
		model.Message(Pi.ToString(), Message("controls", ",\"sequence\":1,\"controls\":[]"));
		Assert.AreEqual(0, view.Reports.Count);
		model.Message(Pi.ToString(), Message("ready", ",\"sequence\":-1"));
		Assert.AreEqual(1, view.Reports.Count);
		Assert.AreEqual(state, model.State);
	}

	[TestMethod]
	public void ThePagesMessagesAreTakenFromThePisOriginOnly()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		string[] elsewhere = ["about:blank", "https://elsewhere.example/", "https://pi-stand-in.example:444/"];
		foreach (string source in elsewhere)
		{
			model.Message(source, Ready(view.Sequence));
			model.Message(source, Message("pointer", ",\"sequence\":1,\"ask\":1,\"control\":null"));
			model.Message(source, Message("hello", ",\"appearance\":\"dark\""));
			model.Message(source, Message("ready", ",\"sequence\":-1"));
		}
		Assert.AreEqual(Loading(true, view.Sequence), model.State);
		Assert.AreEqual(0, view.Answers.Count + view.Followed.Count + view.Reports.Count);
		model.Message(Pi + "stand-in.html", Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	[TestMethod]
	public void ARedirectIsNoNewNavigation()
	{
		// Navigation 1 is replaced by 2, then redirected: WebView2 raises it with 1's id (Astra, the Polish review).
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		var redirect = new NavigationCause(UserInitiated: false, Redirected: true);
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(1, LinkOf(5).ToString(), redirect));
		model.ContentLoading(2, errorPage: false, PiPage);
		Assert.AreEqual(Loading(true, view.Sequence), model.State, "2 is still the latest");
	}

	[TestMethod]
	public void AClosedModelCancelsEveryNavigation()
	{
		SignInAndLoad();
		model.Close();
		Assert.AreEqual(new Navigation.Cancel(), model.NavigationStarting(5, Link.ToString(), Click));
		Assert.AreEqual(new Navigation.Cancel(), model.NewWindow("https://elsewhere.example/", userInitiated: true));
	}
}
