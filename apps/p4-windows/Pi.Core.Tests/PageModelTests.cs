// The window's model of its page (PageModel.cs), driven as PageHost drives it, with WebView2's events in the orders
// WebView2 raises them: it signs in and loads the owner link once the window is measured; a channel that answers after
// the window closed, or whose own timeout ends a try, changes nothing more, or asks again (a close while it waits ends
// the asking); each commit and each page hello in the app's version is answered with the app's hello, and the page
// shown on a ready to the latest; a bye and a hello in another version cover and ask nothing; the page's appearance is
// followed, its answers about the pointer handed on and the pointer given again after each hello, a message that does
// not fit reported, a route dropped; a document a replaced navigation committed stays when the latest navigation ended
// without a document of its own (a download), in either order of that end and the commit, and is shown on its answer to
// the hello it was asked, also once the latest failed, or when it answered before; once the page ended the handshake (a
// bye), nothing asks it again, not a navigation's end, a script missed nor a failure; one an earlier sign-in's
// navigation commits is shown too, an error page or an `about:` page never; a document cut off before it said ready
// signs in once no navigation is under way, in either order of its failure and the end of a navigation away from it,
// and a Pi gone again before a page was shown is asked for after the wait for a Pi; the page's messages are taken from
// the Pi's origin only; only a person opens another app; a failed script is dropped for a closed model, a document a
// commit or a sign-in replaced, or one a later hello superseded, retires the model once when the browser process ended
// (before or after WebView2 said so), and otherwise is given again with a fresh hello through the retries' state
// machine (RetryStateTests: each transition), in the orders WebView2 raises the events, and never signs in; a refused
// load signs in again, unless a document of the Pi loaded meanwhile; after the page's process ended the window signs in
// again and loads at once; each recovery that signs in or replaces the web view is made once until a page is shown,
// across web views, then the app ends; a redirect is no new navigation. The work the model goes on with later runs on
// the test's own thread (TestThread), when the test drains it.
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

		/// <summary>Each hello as the model says it was sent (<see cref="Stamp"/>), to fail it.</summary>
		public List<ScriptStamp> Asked { get; } = [];

		/// <summary>The model's <c>Stamp</c>, taken as PageHost takes it when the hello's script is sent.</summary>
		public Func<long, ScriptStamp> Stamp { get; set; } = null!;

		/// <summary>The numbers taken, for the hellos and the test's changes (<c>Change</c>), as the bridge's.</summary>
		long taken;

		/// <summary>Takes the next number, as the bridge does for a hello or a change: none while signed out.</summary>
		public long? TakeNumber() => Trusted is null ? null : ++taken;

		public long LatestNumber => taken;

		public long? SendHello()
		{
			if (TakeNumber() is not { } number) return null;
			Sequence = number;
			Hellos.Add(number);
			Asked.Add(Stamp(number));
			return number;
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
		/// <summary>A fresh owner link for each ask, as p4's: the n-th ask's is <see cref="LinkOf"/>(n).</summary>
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
		view.Stamp = number => model.Stamp(number);
		channel = new Channel();
		budget = new RecoveryBudget();
		model = Next();
	}

	/// <summary>
	/// A change of the values the bridge sends now, with a number of its own, as the model hears of it.
	/// </summary>
	ScriptStamp Change() => model.Stamp(view.TakeNumber()!.Value);

	/// <summary>
	/// The script stamped <paramref name="called"/> failed now: its failure stamped as the test hears it.
	/// </summary>
	void Fail(ScriptStamp called) => model.ScriptFailed(called, model.Stamp(called.Number));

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

	/// <summary>A loading state: a document of the Pi there unless not <paramref name="document"/>.</summary>
	static WindowState Loading(long? asked, bool navigating = false, bool document = true) =>
		new WindowState.Loading(Pi, document, asked,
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
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
		model.NavigationStarting(1, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		Assert.AreEqual(Loading(1), model.State);
		CollectionAssert.AreEqual(new long[] { 1 }, view.Hellos, "asked with the app's hello");
		model.Message(Pi.ToString(), Ready(1));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	}

	[TestMethod]
	public void TheOwnerLinkLoadsWithItsEscapes()
	{
		// Opus, review round 5: loaded in its display form (Uri.ToString()), the link lost escapes (`%20` became a
		// space).
		const string escaped = "https://pi-stand-in.example/_p4/sign-in/owner/#a%2Bb%3D%26c%20d";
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
		Assert.AreEqual(Loading(view.Sequence, navigating: true), model.State, "asked, the latest still under way");
		long first = view.Sequence;
		model.NavigationCompleted(2, unreachable: false);
		// Its ask kept: nothing asked anew (Astra, review of the migration, round 4).
		Assert.AreEqual(Loading(first), model.State, "its ask kept");
		CollectionAssert.AreEqual(new[] { first }, view.Hellos);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(first));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);

		// The download's end first, then the replaced navigation's commit.
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(
			Loading(null, navigating: true, document: false), model.State, "nothing asked; navigation 1 may commit");
		int givenAgain = view.GivenAgain;
		model.ContentLoading(1, errorPage: false, PiPage);
		Assert.AreEqual(Loading(view.Sequence), model.State);
		// Asked once, by the commit's own hello (Astra, review of the migration, round 1: a second hello and pointer
		// right after it).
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
	public void AReplacedNavigationsDocumentStaysWhenTheLatestFailsBeforeItsReady()
	{
		// Astra, review of the migration, round 3: the latest navigation failing as if the Pi were gone signed in again
		// and navigated away from it.
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(2, unreachable: true);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.AreEqual(1, view.Hellos.Count, "its ask kept");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(new WindowState.Shown(Pi, false), model.State);
	}

	[TestMethod]
	public void AReplacedNavigationHoldsBackSignInOnlyWhileItCanStillCommit() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 9: A and B start, B fails as if the Pi were gone with no commit, and A's
		// document of the Pi commits after: the sign-in at B's end navigated away from it.
		foreach (bool commits in new[] { true, false })
		{
			Make();
			SignInAndLoad();
			model.NavigationStarting(2, Link.ToString(), ByPage);
			model.NavigationCompleted(2, unreachable: true);
			Assert.AreEqual(1, channel.Asked, $"navigation 1 may still commit (commits: {commits})");
			if (commits) model.ContentLoading(1, errorPage: false, PiPage);
			model.NavigationCompleted(1, unreachable: !commits);
			thread.Drain();
			Assert.AreEqual(commits ? 1 : 2, channel.Asked, $"commits: {commits}");
		}
		// The same holds a refused load's sign-in back: the owner link refused, A and B (both started after it) pending.
		// A document of the Pi from A keeps the page; an `about:` page from A, its end still to come, signs in at its
		// commit (Astra, the fix review of round 9).
		foreach (bool piDocument in new[] { true, false })
		{
			Make();
			view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
			model.Start();
			model.Measured();
			model.NavigationStarting(2, Link.ToString(), ByPage);
			model.NavigationStarting(3, Link.ToString(), ByPage);
			model.NavigationCompleted(3, unreachable: false);
			thread.Drain();
			Assert.AreEqual(1, channel.Asked, $"navigation 2 may still commit (Pi document: {piDocument})");
			model.ContentLoading(2, errorPage: false, piDocument ? PiPage : "about:blank");
			thread.Drain();
			Assert.AreEqual(piDocument ? 1 : 2, channel.Asked, $"Pi document: {piDocument}");
			if (!piDocument) continue;
			model.Message(Pi.ToString(), Ready(view.Sequence));
			Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		}
	});

	[TestMethod]
	public void AReadyKeptIsShownOnlyOnceNoNavigationMayStillCommit()
	{
		// Astra, review of the migration, round 10: document C asked, A and B start, C says ready, B ends as a download
		// while A may still commit: C was shown at B's end, and covered again at A's commit.
		foreach (bool commits in new[] { false, true })
		{
			Make();
			SignInAndLoad();
			model.ContentLoading(1, errorPage: false, PiPage);
			model.NavigationCompleted(1, unreachable: false);
			long c = view.Sequence;
			model.NavigationStarting(2, Link.ToString(), ByPage);
			model.NavigationStarting(3, Link.ToString(), ByPage);
			model.Message(Pi.ToString(), Ready(c));
			model.NavigationCompleted(3, unreachable: false);
			Assert.IsInstanceOfType<WindowState.Loading>(model.State, $"2 may still commit (commits: {commits})");
			if (commits)
			{
				// Its document is the window's to ask: C's ready counts no more.
				model.ContentLoading(2, errorPage: false, PiPage);
				Assert.AreEqual(Loading(view.Sequence), model.State);
				model.Message(Pi.ToString(), Ready(view.Sequence));
			}
			else
			{
				// Cancelled: C stays, and its ready kept shows it.
				model.NavigationCompleted(2, unreachable: false);
			}
			Assert.AreEqual(new WindowState.Shown(Pi, false), model.State, $"commits: {commits}");
		}
	}

	[TestMethod]
	public void AnAboutPageAReplacedNavigationLeftIsNoDocumentOfThePi()
	{
		// Astra, review of the migration, round 3: an `about:blank` the window let load was kept when the latest
		// navigation failed, and the window stayed covered instead of signing in again.
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, "about:blank");
		model.NavigationCompleted(2, unreachable: true);
		// Navigation 1 committed: it can bring no document of the Pi any more, ended or not (Astra, the fix review of
		// round 9: the sign-in waited for its end).
		Assert.AreEqual(2, channel.Asked, "signed in again");
		// The other order: the latest fails first, then navigation 1 commits the `about:` page, its end still to come.
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.NavigationCompleted(2, unreachable: true);
		Assert.AreEqual(1, channel.Asked, "navigation 1 may still commit a document of the Pi");
		model.ContentLoading(1, errorPage: false, "about:blank");
		Assert.AreEqual(2, channel.Asked, "signed in again at its commit");
		// Committed by the latest navigation, it is no document of the Pi either: asked, never heard.
		Make();
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, "about:blank");
		Assert.AreEqual(Loading(view.Sequence, document: false), model.State, "no navigation may still commit");
	}

	[TestMethod]
	public void NothingAsksADocumentAgainOnceItSaidBye() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 4: the latest navigation's end, a script it missed and a failure heard
		// after its bye each sent a hello it never asked for.
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		Fail(view.Asked[^1]);
		model.Message(Pi.ToString(), Message("bye"));
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(Loading(null), model.State, "nothing asked");
		Fail(Change());
		Fail(Change());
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
		model.RendererExited();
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
		Assert.AreEqual(Loading(sequence, document: false), model.State);
		Assert.AreEqual(sequence, view.Sequence, "no hello sent again");
		Fail(view.Asked[^1]);
		Assert.AreEqual(sequence, view.Sequence, "nor for a failure: it has no handshake");

		// Navigation 9 started before this sign-in, and commits on the Pi after the owner link's load ended without a
		// document: the window's, else it stayed covered for good (Astra, review of the migration, round 2).
		Make();
		SignInAndLoad();
		model.NavigationCompleted(1, unreachable: false);
		model.ContentLoading(9, errorPage: false, PiPage);
		Assert.AreEqual(Loading(view.Sequence), model.State);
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
		Fail(model.Stamp(1));
		Assert.AreEqual(1, view.Gone);
		Assert.IsTrue(model.Closed);
	}

	[TestMethod]
	public void AFailedCallBeforeTheBrowserSaidItEndedRetiresTheModelOnce()
	{
		// Read from the process (Opus, Astra, review round 1: a timer decided it).
		view.BrowserGone = true;
		model.Start();
		Fail(model.Stamp(1));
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
		var sentTo = Change();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		int hellos = view.Hellos.Count;
		Fail(sentTo);
		// A sign-in since (the page's process ended): a script sent before it is the document before's (Astra, review
		// round 2).
		sentTo = Change();
		model.RendererExited();
		Fail(sentTo);
		thread.Drain();
		Assert.AreEqual(hellos, view.Hellos.Count, "nothing asked");
		Assert.AreEqual(2, channel.Asked, "the renderer's sign-in only");
		Assert.AreEqual(0, view.Gone);
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void AFailedScriptIsAnsweredWithOneFreshHelloAndNeverSignsIn() => TestThread.Run(thread =>
	{
		// The owner, round 7 of the migration's review: a script's failure signed in again, and each round found another
		// order in which that navigated away from a page that was fine; a fresh hello carries everything a script
		// carries, and a page that still does not answer is the cover's fallback's (ERNDL-1474, section 5).
		SignInAndShow();
		Fail(Change());
		Assert.AreEqual(2, view.Hellos.Count, "a fresh hello");
		Assert.IsInstanceOfType<WindowState.Shown>(model.State, "still shown");
		// Its own failure ends the asking, also for what fails after it: no loop.
		Fail(view.Asked[^1]);
		Fail(Change());
		thread.Drain();
		Assert.AreEqual(2, view.Hellos.Count);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.AreEqual(0, view.Ended.Count);
		// A hello of the page's own (its bridge started again) is answered, and a failure since gets its fresh hello.
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		Fail(Change());
		Assert.AreEqual(4, view.Hellos.Count);
		// Still covered while it does not answer: never shown by a timer, never signed in again.
		model.Message(Pi.ToString(), Message("bye"));
		Fail(Change());
		thread.Drain();
		Assert.AreEqual(4, view.Hellos.Count, "the page ended the handshake: nothing asked");
		Assert.AreEqual(1, channel.Asked);
	});

	[TestMethod]
	public void AFailureALaterHelloOrChangeSupersededAsksNothingButAChangeReplacesNoHello()
	{
		// A change failed while a hello went out after it (Astra, review of the migration, round 7: an older values'
		// failure reloaded the page).
		SignInAndShow();
		var older = Change();
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		int hellos = view.Hellos.Count;
		Fail(older);
		Assert.AreEqual(hellos, view.Hellos.Count);
		// A change failed while the next reached the page: its ready shows it, with nothing sent between (Astra, the
		// fixes' review of round 7: a hello then waited for its own ready, and its failure left the page covered).
		var five = Change();
		var six = Change();
		Fail(five);
		Assert.AreEqual(hellos, view.Hellos.Count);
		model.Message(Pi.ToString(), Ready(six.Number));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// A change carries no handshake: a hello failed before it is asked again.
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		var hello = view.Asked[^1];
		Change();
		Fail(hello);
		Assert.AreEqual(hellos + 2, view.Hellos.Count);
	}

	[TestMethod]
	public void AScriptANavigationAbortedIsTheNextDocumentsBusinessOrAskedAgainWhenNoneCame()
	{
		SignInAndShow();
		// A change in flight when a navigation starts: WebView2 aborts it (Opus, the Polish review).
		model.NavigationStarting(2, Link.ToString(), ByPage);
		int hellos = view.Hellos.Count;
		Fail(Change());
		Assert.AreEqual(hellos, view.Hellos.Count, "nothing sent while the navigation is under way");
		// It ends as a download: the document stays, and is asked again.
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(hellos + 1, view.Hellos.Count);
		// One that commits asks its own document; the failure is forgotten.
		model.NavigationStarting(3, Link.ToString(), ByPage);
		Fail(Change());
		model.ContentLoading(3, errorPage: false, PiPage);
		hellos = view.Hellos.Count;
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(hellos, view.Hellos.Count);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void EveryScriptANavigationAbortedIsAskedAgainCoveredOrShown()
	{
		// Opus, the fixes' review of round 7: an aborted script took the one retry, and a second abort in the same
		// document left it covered. Here each abort hits the hello sent for the one before.
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		foreach (ulong download in new ulong[] { 2, 3 })
		{
			// Sent before the navigation started, heard while it is under way: nothing sent now, it would be aborted too.
			model.NavigationStarting(download, Link.ToString(), ByPage);
			int hellos = view.Hellos.Count;
			Fail(view.Asked[^1]);
			Assert.AreEqual(hellos, view.Hellos.Count);
			model.NavigationCompleted(download, unreachable: false);
		}
		Assert.AreEqual(3, view.Hellos.Count, "asked again after each");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// Shown: each aborted change is asked again once the page answered the hello before, and a change failing for
		// the document still gets its hello.
		foreach (ulong download in new ulong[] { 4, 5 })
		{
			model.NavigationStarting(download, Link.ToString(), ByPage);
			Fail(Change());
			model.NavigationCompleted(download, unreachable: false);
			model.Message(Pi.ToString(), Ready(view.Sequence));
		}
		Assert.AreEqual(5, view.Hellos.Count);
		Fail(Change());
		Assert.AreEqual(6, view.Hellos.Count, "the retry");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		// A failure heard only after the navigation that aborted it ended is asked again at once.
		model.NavigationStarting(6, Link.ToString(), ByPage);
		var aborted = Change();
		model.NavigationCompleted(6, unreachable: false);
		Fail(aborted);
		Assert.AreEqual(7, view.Hellos.Count);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void AFailureHeardAfterAReadyThatCoversItAsksNothing()
	{
		// Astra, the re-review of the explicit machine: the retry failed, a later change reached the page, and its ready
		// came before the retry's failure was heard; that failure sent another hello.
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		Fail(Change());
		var retry = view.Asked[^1];
		var four = Change();
		model.Message(Pi.ToString(), Ready(four.Number));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		Fail(retry);
		Assert.AreEqual(2, view.Hellos.Count, "no hello since the retry");
		// A later change's failure still counts.
		Fail(Change());
		Assert.AreEqual(3, view.Hellos.Count);
		// A ready above anything sent covers no later document's hello (Astra, the re-review of the explicit machine:
		// document A said ready 6 when 4 was the last number; document B's hello 6 failed and was dropped).
		model.Message(Pi.ToString(), Ready(view.LatestNumber + 5));
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.NavigationCompleted(2, unreachable: false);
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		int hellos = view.Hellos.Count;
		Fail(view.Asked[^1]);
		Assert.AreEqual(hellos + 1, view.Hellos.Count, "document B's failed hello gets the retry");
	}

	[TestMethod]
	public void ARetryThatFailedBeforeANavigationStartedIsNoAbort()
	{
		// Astra, the fix review of round 8: the retry failed at once, a download started before its failure was heard,
		// and the download was taken for its cause: another hello at its end, instead of the stop.
		SignInAndShow();
		Fail(Change());
		var retry = view.Asked[^1];
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ScriptFailed(retry, retry);
		int hellos = view.Hellos.Count;
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(hellos, view.Hellos.Count, "stopped");
	}

	[TestMethod]
	public void AnAbortSpendsNoRetryAndAnOwedHandshakeOutlivesALaterChange()
	{
		// Astra, the review of the explicit machine: the hello sent in place of an aborted one was taken for the retry,
		// and its first failure for the document stopped the asking.
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		model.NavigationStarting(2, Link.ToString(), ByPage);
		Fail(view.Asked[^1]);
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(2, view.Hellos.Count, "in place of the aborted one");
		Fail(view.Asked[^1]);
		Assert.AreEqual(3, view.Hellos.Count, "the first failure for the document: the retry");
		Fail(view.Asked[^1]);
		Assert.AreEqual(3, view.Hellos.Count, "the retry failed: stopped");
		// The page's hello and a download aborting its answer and a change, while a later change goes out: the page still
		// gets a hello (Astra, the same review: the later change superseded both).
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		var hello = view.Asked[^1];
		model.NavigationStarting(3, Link.ToString(), ByPage);
		var change = Change();
		Fail(hello);
		Fail(change);
		Change();
		int hellos = view.Hellos.Count;
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(hellos + 1, view.Hellos.Count);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// A change sent while a download is under way, aborted by it, is no failure for the document either: the hello in
		// its place is plain, and its own failure still gets the retry.
		model.NavigationStarting(4, Link.ToString(), ByPage);
		Fail(Change());
		model.NavigationCompleted(4, unreachable: false);
		Fail(view.Asked[^1]);
		Assert.AreEqual(hellos + 3, view.Hellos.Count, "in its place, then the retry");
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void WhatTheRetryLeftOwedIsGivenOnceThePageAnswersItAndASupersededFailureNever()
	{
		// Astra, the re-review of round 7's fixes: a change that failed while the retry was on its way was dropped, and
		// the page kept the values before; in the other order of the two callbacks it was given.
		foreach (bool readyFirst in new[] { false, true })
		{
			Make();
			SignInAndShow();
			Fail(Change());
			long retry = view.Sequence;
			var after = Change();
			if (readyFirst) model.Message(Pi.ToString(), Ready(retry));
			Fail(after);
			if (!readyFirst)
			{
				Assert.AreEqual(2, view.Hellos.Count, "nothing while the retry is unanswered");
				model.Message(Pi.ToString(), Ready(retry));
			}
			Assert.AreEqual(3, view.Hellos.Count, $"given (ready first: {readyFirst})");
			// Answered with those values or later: owed nothing more.
			model.Message(Pi.ToString(), Ready(view.Sequence));
			Assert.AreEqual(3, view.Hellos.Count);
		}
		// A change that failed during a download while a later one reached the page: nothing owed at the download's end,
		// and the later one's ready shows the page (Astra, the same re-review).
		Make();
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		model.NavigationStarting(2, Link.ToString(), ByPage);
		var five = Change();
		Fail(five);
		var six = Change();
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(1, view.Hellos.Count);
		model.Message(Pi.ToString(), Ready(six.Number));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	[TestMethod]
	public void AScriptANavigationAbortedIsAskedAgainOnlyOnceNoneIsUnderWayAndNoHelloWentMeanwhile()
	{
		SignInAndShow();
		// A replaced navigation's end: the latest is still under way, and would abort the hello too.
		model.NavigationStarting(2, Link.ToString(), ByPage);
		Fail(Change());
		model.NavigationStarting(3, Link.ToString(), ByPage);
		int hellos = view.Hellos.Count;
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(hellos, view.Hellos.Count, "nothing while the latest is under way");
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(hellos + 1, view.Hellos.Count, "asked once none is");
		// The page's own hello meanwhile was answered: it carried what the script did.
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.NavigationStarting(4, Link.ToString(), ByPage);
		Fail(Change());
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		hellos = view.Hellos.Count;
		model.NavigationCompleted(4, unreachable: false);
		Assert.AreEqual(hellos, view.Hellos.Count, "no hello more");
	}

	[TestMethod]
	public void ACommitsOwnHelloFailingIsAskedOnceAgain() => TestThread.Run(thread =>
	{
		// Astra, the fixes' reviews: sent before the state machine heard of the commit, the hello was stamped as sent
		// during the navigation, and its failure got a free retry.
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		Fail(view.Asked[^1]);
		Assert.AreEqual(2, view.Asked.Count, "asked again once");
		Fail(view.Asked[^1]);
		thread.Drain();
		Assert.AreEqual(2, view.Asked.Count, "then left to the fallback");
		Assert.AreEqual(1, channel.Asked, "no sign-in");
	});

	[TestMethod]
	public void AClosedModelDropsEveryFailure() => TestThread.Run(thread =>
	{
		SignInAndShow();
		model.Close();
		int hellos = view.Hellos.Count;
		Fail(Change());
		thread.Drain();
		Assert.AreEqual(hellos, view.Hellos.Count);
		Assert.AreEqual(1, channel.Asked);
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void ARefusedLoadsSignInIsDroppedOnceAnotherNavigationBroughtADocumentOfThePi() => TestThread.Run(thread =>
	{
		// Astra, the fixes' review of round 7: the sign-in again navigated away from a document of the Pi another
		// navigation committed meanwhile.
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// Loaded, then a download under way when the sign-in again would run: dropped all the same (Astra, the
		// re-review of round 7's fixes: it navigated away).
		Make();
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.NavigationStarting(3, Link.ToString(), ByPage);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		// One an earlier sign-in's navigation committed: no navigation is under way (the refused one never started), so
		// it is the page to show.
		Make();
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		model.ContentLoading(9, errorPage: false, PiPage);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// An earlier navigation's document of the Pi commits while a later one is under way: decided at that one's end
		// (Astra, review of the migration, round 8: the sign-in again navigated away from it meanwhile).
		foreach (bool earlierDocument in new[] { true, false })
		{
			Make();
			view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
			model.Start();
			model.Measured();
			model.NavigationStarting(2, Link.ToString(), ByPage);
			if (earlierDocument) model.ContentLoading(1, errorPage: false, PiPage);
			thread.Drain();
			Assert.AreEqual(1, channel.Asked, $"nothing while it is under way (earlier document: {earlierDocument})");
			model.NavigationCompleted(2, unreachable: false);
			thread.Drain();
			// Left with no document of the Pi, the window signs in again.
			Assert.AreEqual(earlierDocument ? 1 : 2, channel.Asked, $"earlier document: {earlierDocument}");
		}
		// The document before merely saying hello cancels nothing either.
		Make();
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { LinkOf(2) }, view.Navigated);
	});

	[TestMethod]
	public void ARefusedLoadAgainBeforeAPageWasShownEndsTheApp() => TestThread.Run(thread =>
	{
		// No loop of sign-ins; the app ends through the view (Opus, the Polish re-review: thrown into WebView2's handler,
		// it was lost).
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		var again = new InvalidOperationException("refused again");
		view.LoadFailures.Enqueue(again);
		model.Start();
		model.Measured();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { again }, view.Ended);
		Assert.IsTrue(model.Closed, "it does nothing more meanwhile");
	});

	[TestMethod]
	public void ASignInThatStartedWhileARefusedLoadsRecoveryWaitedIsTheRecovery() => TestThread.Run(thread =>
	{
		// The page's process ended meanwhile: that sign-in loads the page anew (Opus, the Polish re-review: the recovery
		// signed in again).
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		model.RendererExited();
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { LinkOf(2) }, view.Navigated);
		// That sign-in's own navigation ending without a document signs nothing in for the refusal before.
		model.NavigationStarting(2, LinkOf(2).ToString(), ByPage);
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
		// Astra, review round 2: a spent sign-in retry did not survive a replacement.
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Start();
		model.Measured();
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "the sign-in again");
		model.BrowserExited();
		model = Next();
		var again = new InvalidOperationException("refused again");
		view.LoadFailures.Enqueue(again);
		model.Start();
		model.Measured();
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
		Assert.AreEqual(Loading(before + 1), model.State);
		Assert.AreEqual(again + 1, view.GivenAgain, "the pointer given again after the hello");
		CollectionAssert.AreEqual(new[] { Appearance.Dark }, view.Followed);
		model.Message(Pi.ToString(), Ready(before));
		Assert.AreEqual(Loading(before + 1), model.State, "a ready to the hello before");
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
			Assert.AreEqual(Loading(null), model.State, message);
			Assert.AreEqual(sequence, view.Sequence, $"nothing asked: {message}");
			Assert.AreEqual(again + 1, view.GivenAgain, $"the pointer given again: {message}");
			// The leaving document's ready counts for nothing; only one to a later hello does.
			model.Message(Pi.ToString(), Ready(sequence));
			Assert.AreEqual(Loading(null), model.State, message);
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
		Assert.AreEqual(Loading(view.Sequence), model.State);
		Assert.AreEqual(0, view.Answers.Count + view.Followed.Count + view.Reports.Count);
		model.Message(Pi + "stand-in.html", Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	[TestMethod]
	public void ARedirectIsNoNewNavigation()
	{
		// Navigation 1 is replaced by 2, then redirected: WebView2 raises it with 1's id (Astra, the Polish review). 2 is
		// still the latest: its failure as if the Pi were gone, with no document, signs in once 1 ended too (Astra, the
		// fix review of round 10: the test no longer told a redirect taken for a new navigation).
		SignInAndLoad();
		model.NavigationStarting(2, Link.ToString(), ByPage);
		var redirect = new NavigationCause(UserInitiated: false, Redirected: true);
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(1, LinkOf(5).ToString(), redirect));
		model.NavigationCompleted(2, unreachable: true);
		Assert.AreEqual(1, channel.Asked, "1 may still commit");
		model.NavigationCompleted(1, unreachable: false);
		Assert.AreEqual(2, channel.Asked, "2, the latest, failed: signed in again");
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
