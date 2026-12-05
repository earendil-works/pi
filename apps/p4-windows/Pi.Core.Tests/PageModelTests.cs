// The window's model of its page (PageModel.cs), driven as PageHost drives it, with WebView2's events in the orders
// WebView2 raises them. Signing in: the channel answers the Pi's origin and the sign-in's document opens; the sign-in
// kept there is checked once its navigation settled and the root loads once the window is measured; none kept or one
// refused redeems an owner link (its token as written, only a link of the window's Pi with one), a refused link once
// more with a fresh one (its own token posted), then the window waits; a failed check or redemption, a sign-in's
// document that brings no document of the Pi or whose load is refused waits for the Pi and spends no recovery; a
// document of the Pi committed or a hello while measuring is owed the app's hello; while the sign-in's document opens
// nothing else loads, and later nothing goes back to it; a document that holds no sign-in is signed out, its messages
// ignored, and Sign in signs in anew; a check of the page that fails brings no event, and one another commit followed
// counts for nothing; each load forgets the navigations before it; an effect's result after the window closed or a
// sign-in started since counts for nothing; a channel that answers after the window closed, or whose own timeout ends a
// try, changes nothing more, or asks again (a close while it waits ends the asking). The page: each commit and each
// page hello in the app's version is answered with the app's hello, and the page shown on a ready to the latest; a bye
// and a hello in another version cover and ask nothing; the page's appearance is followed, its answers about the
// pointer handed on and the pointer given again after each hello, a message that does not fit reported, a route
// dropped; a document a replaced navigation committed stays when the latest navigation ended without a document of its
// own (a download), in either order of that end and the commit, and is shown on its answer to the hello it was asked,
// also once the latest failed, or when it answered before; once the page ended the handshake (a bye), nothing asks it
// again, not a navigation's end, a script missed nor a failure; one an earlier navigation commits is shown too, an
// error page or an `about:` page never; a document cut off before it said ready signs in once no navigation is under
// way, in either order of its failure and the end of a navigation away from it, and a Pi gone again before a page was
// shown is asked for after the wait for a Pi; the page's messages are taken from the Pi's origin only, once signed in;
// only a person opens another app; a failed script is dropped for a closed model, a document a commit or a sign-in
// replaced, or one a later hello superseded, retires the model once when the browser process ended (before or after
// WebView2 said so), and otherwise is given again with a fresh hello through the retries' state machine
// (RetryStateTests: each transition), in the orders WebView2 raises the events, and never signs in; a refused load of
// the root signs in again, unless a document of the Pi loaded meanwhile; after the page's process ended the window
// signs in again and loads at once (while a sign-in is under way, that goes on, nothing spent); each recovery that
// signs in or replaces the web view is made once until a page is shown, across web views, then the app ends; a redirect
// is no new navigation. The work the model goes on with later runs on the test's own thread (TestThread), when the test
// drains it.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageModelTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");

	/// <summary>The sign-in's document, as the model loads it and WebView2 gives its address.</summary>
	static readonly string SignInDocument = PageSignIn.Address(Pi);

	/// <summary>The Pi's root, as the model loads it.</summary>
	static readonly string Root = "https://pi-stand-in.example/";

	/// <summary>A document of the Pi, as WebView2 gives its address at the commit.</summary>
	static readonly string PiPage = Pi + "stand-in.html";

	/// <summary>The owner link of the <paramref name="n"/>-th ask, in p4's form.</summary>
	static Uri LinkOf(int n) => new($"https://pi-stand-in.example/_p4/sign-in/owner/#{n}");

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
		/// <summary>The addresses loaded, as the web view got them.</summary>
		public List<string> Navigated { get; } = [];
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
		/// <summary>What each load of the root throws, the first load first; a load with none left loads.</summary>
		public Queue<Exception> LoadFailures { get; } = [];
		/// <summary>What each load of the sign-in's document throws, likewise.</summary>
		public Queue<Exception> OpenFailures { get; } = [];

		/// <summary>The scripts the model ran in the page, in order.</summary>
		public List<string> Scripts { get; } = [];

		/// <summary>
		/// How the page answers each script: by default as a page whose kept sign-in is valid and that holds it.
		/// </summary>
		public Func<string, Task<string>> Answer { get; set; } = script => Task.FromResult(script switch
		{
			_ when script == PageSignIn.Check(Pi) => "valid",
			_ when script == PageSignIn.SignedInPage(Pi) => "signed in",
			_ => "kept",
		});

		public void Show(WindowState state) => Shown.Add(state);

		public void Trust(Uri? origin) => Trusted = origin;

		/// <summary>Each hello as the model says it was sent (<see cref="Stamp"/>), to fail it.</summary>
		public List<ScriptStamp> Asked { get; } = [];

		/// <summary>The model's <c>Stamp</c>, taken as PageHost takes it when the hello's script is sent.</summary>
		public Func<long, ScriptStamp> Stamp { get; set; } = null!;

		/// <summary>The numbers taken, for the hellos and the test's changes (<c>Change</c>), as the bridge's.</summary>
		long taken;

		/// <summary>Takes the next number, as the bridge does for a hello or a change: none while not trusted.</summary>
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

		public void Navigate(string address)
		{
			var failures = address == SignInDocument ? OpenFailures : LoadFailures;
			if (failures.TryDequeue(out var failure)) throw failure;
			Navigated.Add(address);
		}

		public Task<string> EvaluateAsync(string script)
		{
			Scripts.Add(script);
			return Answer(script);
		}

		/// <summary>The errors the app was ended with.</summary>
		public List<Exception> Ended { get; } = [];

		public void EndApp(Exception error) => Ended.Add(error);

		void IPageView.Gone() => Gone++;
	}

	/// <summary>A channel that answers as <see cref="Answer"/> says, counting the asks and the owner links.</summary>
	sealed class Channel : IPiChannel
	{
		/// <summary>The Pi's origin for each ask.</summary>
		public Func<CancellationToken, Task<Uri>> Answer { get; set; } = _ => Task.FromResult(Pi);

		/// <summary>A fresh owner link for each ask, as p4's: the n-th one is <see cref="LinkOf"/>(n).</summary>
		public Func<int, Task<Uri>> Link { get; set; } = n => Task.FromResult(LinkOf(n));

		public int Asked => asked;

		int asked;

		/// <summary>How many owner links were asked for.</summary>
		public int Links { get; private set; }

		/// <summary>Done once the channel was asked <paramref name="times"/> times.</summary>
		public TaskCompletionSource Reached(int times)
		{
			reached = (times, new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously));
			return reached.Value.Done;
		}

		(int Times, TaskCompletionSource Done)? reached;

		public string Key => "C:\\STAND-INS\\ONE";

		public Task<Uri> ConnectAsync(CancellationToken cancellation)
		{
			int now = Interlocked.Increment(ref asked);
			if (reached is { } wanted && now >= wanted.Times) wanted.Done.TrySetResult();
			return Answer(cancellation);
		}

		public Task<Uri> OwnerLinkAsync(CancellationToken cancellation) => Link(++Links);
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

	/// <summary>
	/// The sign-in's document loads as navigation <paramref name="id"/>: it starts, commits and ends, and the sign-in
	/// kept there is checked.
	/// </summary>
	void Open(ulong id)
	{
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(id, SignInDocument, ByPage));
		model.ContentLoading(id, errorPage: false, SignInDocument);
		model.NavigationCompleted(id, unreachable: false);
	}

	/// <summary>
	/// Signs in, measured, with the sign-in's document as navigation 100: the root loads as navigation 1, under way.
	/// </summary>
	void SignInAndLoad()
	{
		model.Start();
		model.Measured();
		Open(100);
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(1, Root, ByPage));
	}

	/// <summary>Signs in and shows navigation 1's document.</summary>
	void SignInAndShow()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, Root);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	/// <summary>Signs in, measured, and the root's load is refused at once.</summary>
	void SignInRefused(Exception refusal)
	{
		view.LoadFailures.Enqueue(refusal);
		model.Start();
		model.Measured();
		Open(100);
	}

	/// <summary>A loading state: a document of the Pi there unless not <paramref name="document"/>.</summary>
	static WindowState Loading(long? asked, bool navigating = false, bool document = true) =>
		new WindowState.Loading(Pi, document, false, asked,
			navigating ? new NavigationState.UnderWay(false) : new NavigationState.None());

	static WindowState Shown(long asked) => new WindowState.Shown(Pi, asked, false);

	static string Ready(long sequence) =>
		$$"""{"kind":"ready","version":{{HostBridge.Version}},"sequence":{{sequence}}}""";

	static string Message(string kind, string fields = "") =>
		$$"""{"kind":"{{kind}}","version":{{HostBridge.Version}}{{fields}}}""";

	/// <summary>Of the scripts run, how many redeemed a link.</summary>
	int Redemptions => view.Scripts.Count(script => script.Contains("/_p4/sign-in/owner/", StringComparison.Ordinal));

	[TestMethod]
	public void ItChecksTheSignInKeptAndLoadsTheRootOnceTheWindowIsMeasured()
	{
		model.Start();
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
		CollectionAssert.AreEqual(new[] { SignInDocument }, view.Navigated);
		Assert.IsNull(view.Trusted, "the bridge speaks with no document while signing in");
		Open(100);
		CollectionAssert.AreEqual(new[] { PageSignIn.Check(Pi) }, view.Scripts);
		Assert.AreEqual(new WindowState.Measuring(Pi, false), model.State);
		Assert.AreEqual(Pi, view.Trusted);
		model.Measured();
		CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
		Assert.AreEqual(0, channel.Links, "a valid sign-in kept: no owner link");
		model.NavigationStarting(1, Root, ByPage);
		model.ContentLoading(1, errorPage: false, Root);
		Assert.AreEqual(Loading(1), model.State);
		CollectionAssert.AreEqual(new long[] { 1 }, view.Hellos, "asked with the app's hello");
		Assert.AreEqual(PageSignIn.SignedInPage(Pi), view.Scripts[^1], "asked whether it holds a sign-in");
		model.Message(Pi.ToString(), Ready(1));
		Assert.AreEqual(Shown(1), model.State);
	}

	[TestMethod]
	public void NoSignInKeptOrARefusedOneRedeemsAnOwnerLinkWithItsTokenAsWritten()
	{
		foreach (string check in new[] { "none", "refused" })
		{
			Make();
			// Opus, review round 5 of the migration: the link loaded in its display form lost its escapes.
			const string escaped = "https://pi-stand-in.example/_p4/sign-in/owner/#a%2Bb%3D%26c%20d";
			channel.Link = _ => Task.FromResult(new Uri(escaped));
			view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? check : "kept");
			SignInAndLoad();
			Assert.AreEqual(1, channel.Links, check);
			string redeem = view.Scripts[1];
			Assert.AreEqual(PageSignIn.Redeem(Pi, "a%2Bb%3D%26c%20d"), redeem, check);
			StringAssert.Contains(redeem, "\"a%2Bb%3D%26c%20d\"", check);
			CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated, check);
		}
	}

	[TestMethod]
	public void AnOwnerLinkOfAnotherPiOrWithoutATokenIsNeverPosted() => TestThread.Run(thread =>
	{
		// Opus, Astra, sign-in review round 1: the Pi moved to another port between the two asks, and its link's token
		// was posted to the origin the window had.
		string[] links =
			["https://pi-stand-in.example:8443/_p4/sign-in/owner/#t", "https://pi-stand-in.example/_p4/sign-in/owner/"];
		foreach (string link in links)
		{
			Make();
			view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? "none" : "kept");
			channel.Link = _ => Task.FromResult(new Uri(link));
			model.Start();
			Open(100);
			Assert.AreEqual(0, Redemptions, link);
			Assert.AreEqual(new WindowState.WaitingForPi(), model.State, link);
		}
		thread.Drain();
	});

	[TestMethod]
	public void APagesCheckCountsOnlyForItsOwnDocument()
	{
		// Astra, sign-in review round 1: document A's late "signed out" (read before another window kept a sign-in) put
		// document B, committed since, in signed out, which nothing of B lifted.
		SignInAndLoad();
		var first = new TaskCompletionSource<string>();
		view.Answer = script => script == PageSignIn.SignedInPage(Pi) ? first.Task : Task.FromResult("valid");
		model.ContentLoading(1, errorPage: false, Root);
		view.Answer = _ => Task.FromResult("signed in");
		model.NavigationStarting(2, Root, ByPage);
		model.ContentLoading(2, errorPage: false, Root);
		model.NavigationCompleted(2, unreachable: false);
		first.SetResult("signed out");
		Assert.AreEqual(Loading(view.Sequence), model.State);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(Shown(view.Sequence), model.State);
	}

	[TestMethod]
	public void EachLoadForgetsTheNavigationsBeforeIt() => TestThread.Run(thread =>
	{
		// Astra, sign-in review round 1: no test pinned either load's forgetting. The root's load: the sign-in's
		// document's navigation ending again before the root's starts ends no wait.
		model.Start();
		model.Measured();
		Open(100);
		model.NavigationCompleted(100, unreachable: false);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State, "the root's load still under way");
		// The sign-in's document's load: a navigation of the page before, still pending, holds no check back.
		Make();
		SignInAndShow();
		model.NavigationStarting(50, PiPage, ByPage);
		model.RendererExited();
		Open(200);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State, "checked, the root loads");
		thread.Drain();
	});

	[TestMethod]
	public void ARefusedOwnerLinkIsRedeemedOnceMoreWithAFreshOneThenTheWindowWaitsForThePi() =>
		TestThread.Run(async thread =>
		{
			var answers = new Queue<string>(["refused", "refused"]);
			view.Answer = script => Task.FromResult(
				script == PageSignIn.Check(Pi) ? "none" : answers.TryDequeue(out var next) ? next : "kept");
			model.Start();
			model.Measured();
			var again = channel.Reached(2);
			Open(100);
			Assert.AreEqual(2, channel.Links, "a fresh link once more");
			Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
			Assert.AreEqual(1, channel.Asked);
			// After the wait the window signs in anew; this time the link is kept.
			await again.Task;
			thread.Drain();
			Open(200);
			Assert.AreEqual(3, channel.Links);
			Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
			Assert.AreEqual(0, view.Ended.Count);
		});

	[TestMethod]
	public void ARefusedOwnerLinksTokenIsNeverPostedAgain()
	{
		// Astra, sign-in review round 4: the twice-refused test showed a second link asked for, not its token posted.
		var answers = new Queue<string>(["refused", "kept"]);
		view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? "none" : answers.Dequeue());
		model.Start();
		model.Measured();
		Open(100);
		CollectionAssert.AreEqual(
			new[] { PageSignIn.Check(Pi), PageSignIn.Redeem(Pi, "1"), PageSignIn.Redeem(Pi, "2") }, view.Scripts);
		Assert.AreEqual(1, channel.Asked, "no sign-in anew");
		CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated);
	}

	[TestMethod]
	public void AFailedCheckOrRedemptionWaitsForThePi() => TestThread.Run(thread =>
	{
		Func<string, Task<string>>[] failures =
		[
			_ => Task.FromResult("failed"),
			_ => Task.FromException<string>(new InvalidOperationException("the document went away")),
			script => Task.FromResult(script == PageSignIn.Check(Pi) ? "none" : "failed"),
			script => script == PageSignIn.Check(Pi)
				? Task.FromResult("none")
				: Task.FromException<string>(new InvalidOperationException("no answer")),
		];
		foreach (var failure in failures)
		{
			Make();
			view.Answer = failure;
			model.Start();
			model.Measured();
			Open(100);
			Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		}
		// The channel gives no owner link.
		Make();
		view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? "none" : "kept");
		channel.Link = _ => Task.FromException<Uri>(new IOException("the pipe broke"));
		model.Start();
		Open(100);
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		Assert.AreEqual(0, Redemptions);
		thread.Drain();
	});

	[TestMethod]
	public void ASignInsDocumentThatBringsNoDocumentOfThePiWaitsForThePiAndSpendsNoRecovery() =>
		TestThread.Run(async thread =>
		{
			// An error page (no Pi there), a load WebView2 refuses, and a load that ends with no commit: each waits for
			// the Pi, again and again, never ending the app.
			model.Start();
			model.NavigationStarting(100, SignInDocument, ByPage);
			model.ContentLoading(100, errorPage: true, SignInDocument);
			model.NavigationCompleted(100, unreachable: true);
			Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
			view.OpenFailures.Enqueue(new InvalidOperationException("refused"));
			view.OpenFailures.Enqueue(new InvalidOperationException("refused again"));
			var third = channel.Reached(4);
			await third.Task;
			thread.Drain();
			Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
			model.NavigationStarting(200, SignInDocument, ByPage);
			model.NavigationCompleted(200, unreachable: false);
			Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
			Assert.AreEqual(0, view.Ended.Count);
			Assert.AreEqual(0, view.Scripts.Count, "nothing checked");
		});

	[TestMethod]
	public void TheSignInsDocumentIsCheckedOnlyOnceNoNavigationMayStillCommit()
	{
		// The sign-in's document committed by navigation 100, while another load of it (101) is under way, ending
		// without a commit after 100 ended.
		model.Start();
		model.NavigationStarting(100, SignInDocument, ByPage);
		model.ContentLoading(100, errorPage: false, SignInDocument);
		model.NavigationStarting(101, SignInDocument, ByPage);
		model.NavigationCompleted(100, unreachable: false);
		Assert.AreEqual(new WindowState.Opening(Pi, true), model.State, "101 may still commit");
		model.NavigationCompleted(101, unreachable: false);
		Assert.AreEqual(new WindowState.Measuring(Pi, false), model.State);
		CollectionAssert.AreEqual(new[] { PageSignIn.Check(Pi) }, view.Scripts);
	}

	[TestMethod]
	public void WhileTheSignInsDocumentOpensNothingElseLoadsAndLaterNothingGoesBackToIt()
	{
		model.Start();
		foreach (string elsewhere in new[] { Root, PiPage, "about:blank", "https://elsewhere.example/" })
			Assert.AreEqual(new Navigation.Cancel(), model.NavigationStarting(5, elsewhere, Click), elsewhere);
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
		Open(100);
		model.Measured();
		model.NavigationStarting(1, Root, ByPage);
		model.ContentLoading(1, errorPage: false, Root);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		var shown = model.State;
		// Back from the root (Alt+Left) would land on the sign-in's document, which never says ready.
		Assert.AreEqual(new Navigation.Cancel(), model.NavigationStarting(2, SignInDocument, ByPage));
		Assert.AreEqual(shown, model.State, "nothing started");
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(3, PiPage, ByPage));
	}

	[TestMethod]
	public void ADocumentOfThePiCommittedOrAHelloWhileMeasuringIsOwedTheAppsHello()
	{
		model.Start();
		Open(100);
		Assert.AreEqual(new WindowState.Measuring(Pi, false), model.State);
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		Assert.AreEqual(new WindowState.Measuring(Pi, true), model.State);
		CollectionAssert.AreEqual(Array.Empty<long>(), view.Hellos, "no values to say it with yet");
		model.Measured();
		CollectionAssert.AreEqual(new long[] { 1 }, view.Hellos, "said once measured");
		CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated);
		Assert.AreEqual(Loading(1, navigating: true, document: false), model.State);
		// A document of the Pi committed meanwhile, as WebView2 tells it; an error page owes nothing (Opus, sign-in
		// review round 5: only the table test pinned the commit).
		foreach (bool errorPage in new[] { false, true })
		{
			Make();
			model.Start();
			Open(100);
			model.NavigationStarting(7, PiPage, ByPage);
			model.ContentLoading(7, errorPage, PiPage);
			model.NavigationCompleted(7, unreachable: false);
			Assert.AreEqual(new WindowState.Measuring(Pi, !errorPage), model.State, $"error page: {errorPage}");
		}
	}

	[TestMethod]
	public void ADocumentThatHoldsNoSignInIsSignedOutAndSignInSignsInAnew()
	{
		SignInAndShow();
		// The page forgot its sign-in (p4 refused it), and the person reloads.
		view.Answer = script => Task.FromResult(script == PageSignIn.SignedInPage(Pi) ? "signed out"
			: script == PageSignIn.Check(Pi) ? "none" : "kept");
		model.NavigationStarting(2, Root, ByPage);
		model.ContentLoading(2, errorPage: false, Root);
		Assert.AreEqual(new WindowState.SignedOut(Pi), model.State);
		Assert.IsNull(view.Trusted, "the bridge speaks with no signed-out page");
		model.NavigationCompleted(2, unreachable: false);
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		model.Message(Pi.ToString(), Ready(view.LatestNumber + 1));
		Assert.AreEqual(new WindowState.SignedOut(Pi), model.State, "nothing of the page moves it");
		Assert.AreEqual(1, channel.Asked);
		// Sign in: a sign-in at once, which redeems an owner link (none kept).
		model.SignIn();
		Assert.AreEqual(2, channel.Asked);
		Open(200);
		Assert.AreEqual(1, channel.Links);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
	}

	[TestMethod]
	public void ACheckOfThePageThatFailsBringsNoEvent()
	{
		// No event at all, not one the table leaves unchanged (Astra, sign-in review round 4).
		SignInAndLoad();
		var check = new TaskCompletionSource<string>();
		view.Answer = _ => check.Task;
		model.ContentLoading(1, errorPage: false, Root);
		int shown = view.Shown.Count;
		check.SetException(new InvalidOperationException("the document went away"));
		Assert.AreEqual(shown, view.Shown.Count);
		Assert.AreEqual(Loading(1, navigating: false), model.State);
		model.Message(Pi.ToString(), Ready(1));
		Assert.AreEqual(Shown(1), model.State);
	}

	[TestMethod]
	public void AnEffectsResultAfterTheWindowClosedOrASignInStartedSinceCountsForNothing()
	{
		// The check held while the window closes.
		var check = new TaskCompletionSource<string>();
		view.Answer = _ => check.Task;
		model.Start();
		model.Measured();
		Open(100);
		model.Close();
		check.SetResult("valid");
		Assert.AreEqual(new WindowState.Checking(Pi), model.State);
		CollectionAssert.AreEqual(new[] { SignInDocument }, view.Navigated);
		// The owner link held while the window closes: its token goes into no script (Astra, sign-in review round 2).
		Make();
		var link = new TaskCompletionSource<Uri>();
		channel.Link = _ => link.Task;
		view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? "none" : "kept");
		model.Start();
		Open(100);
		model.Close();
		link.SetResult(LinkOf(1));
		Assert.AreEqual(0, Redemptions);
		Assert.AreEqual(new WindowState.Redeeming(Pi, false), model.State);
		// The redemption's answer held while the window closes: nothing loads (Opus, sign-in review round 3).
		Make();
		var kept = new TaskCompletionSource<string>();
		view.Answer = script => script == PageSignIn.Check(Pi) ? Task.FromResult("none") : kept.Task;
		model.Start();
		model.Measured();
		Open(100);
		model.Close();
		kept.SetResult("kept");
		Assert.AreEqual(new WindowState.Redeeming(Pi, false), model.State);
		CollectionAssert.AreEqual(new[] { SignInDocument }, view.Navigated);
		// A page's check held while the window closes (its web view replaced: the window shows the next one's states):
		// its "signed out" shows nothing (Opus, sign-in review round 3).
		Make();
		SignInAndLoad();
		var holds = new TaskCompletionSource<string>();
		view.Answer = script => script == PageSignIn.SignedInPage(Pi) ? holds.Task : Task.FromResult("valid");
		model.ContentLoading(1, errorPage: false, Root);
		model.Close();
		int shown = view.Shown.Count;
		holds.SetResult("signed out");
		Assert.AreEqual(Loading(view.Sequence), model.State);
		Assert.AreEqual(shown, view.Shown.Count);
		// A page's check held while its document is cut off and the window signs in again (the page's process still
		// there): its late answer is the document before's. Before any document commits since, so the sign-in alone tells
		// it apart (Astra, sign-in review rounds 5 and 10): no event.
		Make();
		SignInAndLoad();
		var page = new TaskCompletionSource<string>();
		view.Answer = script => script == PageSignIn.SignedInPage(Pi) ? page.Task : Task.FromResult("valid");
		model.ContentLoading(1, errorPage: false, Root);
		model.NavigationCompleted(1, unreachable: true);
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State, "signed in again");
		int told = view.Shown.Count;
		page.SetResult("signed out");
		Assert.AreEqual(told, view.Shown.Count);
		Open(200);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
	}

	[TestMethod]
	public void AChannelAnswerAfterTheWindowClosedChangesNothing() => TestThread.Run(thread =>
	{
		var held = new TaskCompletionSource<Uri>();
		channel.Answer = _ => held.Task;
		model.Start();
		model.Measured();
		model.Close();
		held.SetResult(Pi);
		thread.Drain();
		Assert.AreEqual(new WindowState.Connecting(), model.State);
		Assert.IsNull(view.Trusted);
		CollectionAssert.AreEqual(Array.Empty<string>(), view.Navigated);
	});

	[TestMethod]
	public void AChannelsOwnTimeoutIsNoPiAndTheModelAsksAgainUntilTheWindowCloses() => TestThread.Run(async thread =>
	{
		// The channel's own cancellation, not the window's (Opus, Astra, review round 1: it ended the asking).
		channel.Answer = _ => Task.FromException<Uri>(new OperationCanceledException());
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
		var held = new TaskCompletionSource<Uri>();
		channel.Answer = _ => held.Task;
		model.Start();
		model.Close();
		held.SetException(new IOException("the pipe broke"));
		thread.Drain();
		Assert.AreEqual(new WindowState.Connecting(), model.State);
		Assert.AreEqual(1, channel.Asked);
	});

	[TestMethod]
	public void ADocumentAReplacedNavigationLeftIsShownWhenTheLatestEndsWithoutADocumentInEitherOrder()
	{
		// Astra, review round 1: navigation 1 commits while 2 is the latest, then 2 ends as a download; 1's document
		// stayed covered for good at "loading: no document".
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		Assert.AreEqual(Loading(view.Sequence, navigating: true), model.State, "asked, the latest still under way");
		long first = view.Sequence;
		model.NavigationCompleted(2, unreachable: false);
		// Its ask kept: nothing asked anew (Astra, review of the migration, round 4).
		Assert.AreEqual(Loading(first), model.State, "its ask kept");
		CollectionAssert.AreEqual(new[] { first }, view.Hellos);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(first));
		Assert.AreEqual(Shown(first), model.State);

		// The download's end first, then the replaced navigation's commit.
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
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
		Assert.AreEqual(Shown(1), model.State);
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
			model.NavigationStarting(2, PiPage, ByPage);
			model.ContentLoading(1, errorPage: false, PiPage);
			model.Message(Pi.ToString(), Ready(view.Sequence));
			model.NavigationCompleted(2, unreachable);
			Assert.AreEqual(Shown(view.Sequence), model.State, $"unreachable: {unreachable}");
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
		model.NavigationStarting(2, PiPage, ByPage);
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(2, unreachable: true);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.AreEqual(1, view.Hellos.Count, "its ask kept");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(Shown(view.Sequence), model.State);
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
			model.NavigationStarting(2, PiPage, ByPage);
			model.NavigationCompleted(2, unreachable: true);
			Assert.AreEqual(1, channel.Asked, $"navigation 1 may still commit (commits: {commits})");
			if (commits) model.ContentLoading(1, errorPage: false, PiPage);
			model.NavigationCompleted(1, unreachable: !commits);
			thread.Drain();
			Assert.AreEqual(commits ? 1 : 2, channel.Asked, $"commits: {commits}");
		}
		// The same holds a refused load's sign-in back: the root refused, A and B (both started after it) pending. A
		// document of the Pi from A keeps the page; an `about:` page from A, its end still to come, signs in at its
		// commit (Astra, the fix review of round 9).
		foreach (bool piDocument in new[] { true, false })
		{
			Make();
			SignInRefused(new InvalidOperationException("refused"));
			model.NavigationStarting(2, PiPage, ByPage);
			model.NavigationStarting(3, PiPage, ByPage);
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
			model.NavigationStarting(2, PiPage, ByPage);
			model.NavigationStarting(3, PiPage, ByPage);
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
			Assert.AreEqual(Shown(view.Sequence), model.State, $"commits: {commits}");
		}
	}

	[TestMethod]
	public void AnAboutPageAReplacedNavigationLeftIsNoDocumentOfThePi()
	{
		// Astra, review of the migration, round 3: an `about:blank` the window let load was kept when the latest
		// navigation failed, and the window stayed covered instead of signing in again.
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
		model.ContentLoading(1, errorPage: false, "about:blank");
		model.NavigationCompleted(2, unreachable: true);
		// Navigation 1 committed: it can bring no document of the Pi any more, ended or not (Astra, the fix review of
		// round 9: the sign-in waited for its end).
		Assert.AreEqual(2, channel.Asked, "signed in again");
		// The other order: the latest fails first, then navigation 1 commits the `about:` page, its end still to come.
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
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
		model.NavigationStarting(2, PiPage, ByPage);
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
		Assert.AreEqual(Shown(view.Sequence), model.State);
	});

	[TestMethod]
	public void TheDocumentBeforeASignInIsNotShownByItsReady() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 3: the root's load ended without a document, and the document of the
		// sign-in before, still there, said hello and ready.
		SignInAndShow();
		model.RendererExited();
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "signed in again");
		// Its messages while signing in are not even taken.
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
		Open(200);
		model.NavigationStarting(2, Root, ByPage);
		model.NavigationCompleted(2, unreachable: false);
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Loading>(model.State, "covered");
	});

	[TestMethod]
	public void AnErrorPageIsNotAskedAgainButADocumentAnEarlierNavigationCommitsIsShown()
	{
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
		model.ContentLoading(1, errorPage: true, PiPage);
		long sequence = view.Sequence;
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(Loading(sequence, document: false), model.State);
		Assert.AreEqual(sequence, view.Sequence, "no hello sent again");
		Fail(view.Asked[^1]);
		Assert.AreEqual(sequence, view.Sequence, "nor for a failure: it has no handshake");

		// Navigation 9 started before the root's load, and commits on the Pi after the root's load ended without a
		// document: the window's, else it stayed covered for good (Astra, review of the migration, round 2).
		Make();
		SignInAndLoad();
		model.NavigationCompleted(1, unreachable: false);
		model.ContentLoading(9, errorPage: false, PiPage);
		Assert.AreEqual(Loading(view.Sequence), model.State);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(Shown(view.Sequence), model.State);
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
			model.NavigationStarting(2, PiPage, ByPage);
		}

		Begin();
		model.NavigationCompleted(1, unreachable: true);
		Assert.AreEqual(1, channel.Asked, "navigation 2 is under way");
		Assert.IsTrue(((WindowState.Loading)model.State).CutOff);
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
		model.NavigationStarting(3, PiPage, ByPage);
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
		// Astra, review round 3: each failed load signed in again at once.
		SignInAndLoad();
		model.ContentLoading(1, errorPage: true, PiPage);
		model.NavigationCompleted(1, unreachable: true);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "the first time at once");
		Open(200);
		model.NavigationStarting(2, Root, ByPage);
		model.ContentLoading(2, errorPage: true, PiPage);
		var third = channel.Reached(3);
		model.NavigationCompleted(2, unreachable: true);
		// Before the test's thread runs anything the wait's timer queued (Opus, Astra, the fixes' review: a drain here
		// raced the 1 ms wait).
		Assert.AreEqual(2, channel.Asked, "again: not at once");
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		await third.Task;
		CollectionAssert.AreEqual(
			new[] { SignInDocument, Root, SignInDocument, Root, SignInDocument }, view.Navigated, "after the wait");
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
		// The sign-in's document, and the root.
		view.BrowserGone = true;
		view.OpenFailures.Enqueue(new InvalidOperationException("the browser ended"));
		model.Start();
		Assert.AreEqual(1, view.Gone);
		Make();
		view.BrowserGone = true;
		SignInRefused(new InvalidOperationException("the browser ended"));
		Assert.AreEqual(1, view.Gone);
		Assert.AreEqual(0, view.Ended.Count);
	}

	[TestMethod]
	public void ARefusedLoadSignsInAgain() => TestThread.Run(thread =>
	{
		// Here the second load goes through; refused again before a page was shown, the app would end.
		SignInRefused(new InvalidOperationException("refused"));
		CollectionAssert.AreEqual(new[] { SignInDocument }, view.Navigated);
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		Open(200);
		CollectionAssert.AreEqual(new[] { SignInDocument, SignInDocument, Root }, view.Navigated);
	});

	[TestMethod]
	public void AFailedScriptForADocumentACommitOrASignInReplacedIsDropped() => TestThread.Run(thread =>
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		var sentTo = Change();
		model.NavigationStarting(2, PiPage, ByPage);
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
		model.NavigationStarting(2, PiPage, ByPage);
		int hellos = view.Hellos.Count;
		Fail(Change());
		Assert.AreEqual(hellos, view.Hellos.Count, "nothing sent while the navigation is under way");
		// It ends as a download: the document stays, and is asked again.
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(hellos + 1, view.Hellos.Count);
		// One that commits asks its own document; the failure is forgotten.
		model.NavigationStarting(3, PiPage, ByPage);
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
			model.NavigationStarting(download, PiPage, ByPage);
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
			model.NavigationStarting(download, PiPage, ByPage);
			Fail(Change());
			model.NavigationCompleted(download, unreachable: false);
			model.Message(Pi.ToString(), Ready(view.Sequence));
		}
		Assert.AreEqual(5, view.Hellos.Count);
		Fail(Change());
		Assert.AreEqual(6, view.Hellos.Count, "the retry");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		// A failure heard only after the navigation that aborted it ended is asked again at once.
		model.NavigationStarting(6, PiPage, ByPage);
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
		model.NavigationStarting(2, PiPage, ByPage);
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
		model.NavigationStarting(2, PiPage, ByPage);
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
		model.NavigationStarting(2, PiPage, ByPage);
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
		model.NavigationStarting(3, PiPage, ByPage);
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
		model.NavigationStarting(4, PiPage, ByPage);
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
		model.NavigationStarting(2, PiPage, ByPage);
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
		model.NavigationStarting(2, PiPage, ByPage);
		Fail(Change());
		model.NavigationStarting(3, PiPage, ByPage);
		int hellos = view.Hellos.Count;
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(hellos, view.Hellos.Count, "nothing while the latest is under way");
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(hellos + 1, view.Hellos.Count, "asked once none is");
		// The page's own hello meanwhile was answered: it carried what the script did.
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.NavigationStarting(4, PiPage, ByPage);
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
		SignInRefused(new InvalidOperationException("refused"));
		model.NavigationStarting(2, PiPage, ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// Loaded, then a download under way when the sign-in again would run: dropped all the same (Astra, the
		// re-review of round 7's fixes: it navigated away).
		Make();
		SignInRefused(new InvalidOperationException("refused"));
		model.NavigationStarting(2, PiPage, ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		model.NavigationStarting(3, PiPage, ByPage);
		thread.Drain();
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		// One an earlier navigation committed: no navigation is under way (the refused one never started), so it is the
		// page to show.
		Make();
		SignInRefused(new InvalidOperationException("refused"));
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
			SignInRefused(new InvalidOperationException("refused"));
			model.NavigationStarting(2, PiPage, ByPage);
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
		SignInRefused(new InvalidOperationException("refused"));
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { SignInDocument, SignInDocument }, view.Navigated);
	});

	[TestMethod]
	public void ARefusedLoadAgainBeforeAPageWasShownEndsTheApp() => TestThread.Run(thread =>
	{
		// No loop of sign-ins; the app ends through the view (Opus, the Polish re-review: thrown into WebView2's handler,
		// it was lost).
		var again = new InvalidOperationException("refused again");
		SignInRefused(new InvalidOperationException("refused"));
		view.LoadFailures.Enqueue(again);
		thread.Drain();
		Open(200);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { again }, view.Ended);
		Assert.IsTrue(model.Closed, "it does nothing more meanwhile");
	});

	[TestMethod]
	public void ASignInThatStartedWhileARefusedLoadsRecoveryWaitedIsTheRecovery() => TestThread.Run(thread =>
	{
		// The page's process ended meanwhile: that sign-in loads the page anew (Opus, the Polish re-review: the recovery
		// signed in again).
		SignInRefused(new InvalidOperationException("refused"));
		model.RendererExited();
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
		Open(200);
		CollectionAssert.AreEqual(new[] { SignInDocument, SignInDocument, Root }, view.Navigated);
		// That sign-in's own navigation ending without a document signs nothing in for the refusal before.
		model.NavigationStarting(2, Root, ByPage);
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
		Open(200);
		model.NavigationStarting(5, Root, ByPage);
		model.ContentLoading(5, errorPage: false, Root);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.RendererExited();
		Assert.AreEqual(3, channel.Asked);
		// While that sign-in is under way it goes on, and nothing is spent (Opus, sign-in review round 4: the recovery
		// was spent on a sign-in the table did not start).
		model.RendererExited();
		Assert.AreEqual(0, view.Ended.Count);
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
		// Again with none shown, the page loading: no loop of sign-ins (Opus, the Polish re-review).
		Open(300);
		model.RendererExited();
		Assert.AreEqual(1, view.Ended.Count);
		Assert.IsTrue(model.Closed);
	}

	[TestMethod]
	public void ThePagesProcessEndingWhileTheSignInChecksFailsTheCheckAndTheWindowWaits() => TestThread.Run(thread =>
	{
		// Opus, sign-in review round 6: no navigation is under way while checking, and the script, which never answers
		// here, fails at the process's end (RendererCalls); the table waits for the Pi, nothing spent. The wait is long,
		// so the drain sees the window waiting, not asking again (Astra, round 7).
		model = new PageModel(channel, view, budget, TimeSpan.FromHours(1));
		view.Answer = _ => new TaskCompletionSource<string>().Task;
		model.Start();
		Open(100);
		model.RendererExited();
		thread.Drain();
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		Assert.IsTrue(budget.Spend(new Recovery.PageProcessEnded()), "not spent");
	});

	[TestMethod]
	public void NoScriptGoesToAPageProcessThatEndedUntilANewNavigationCommits() => TestThread.Run(async thread =>
	{
		// Astra, sign-in review rounds 8 and 9: the sign-in's document's navigation started before the process ended;
		// a redirect of it (WebView2 tells it with its own id) and its late commit are no new process: the check is never
		// made, fails, and the window waits; the next sign-in's navigation brings one, and its check is made.
		model.Start();
		model.Measured();
		model.NavigationStarting(100, SignInDocument, ByPage);
		model.RendererExited();
		var redirect = new NavigationCause(UserInitiated: false, Redirected: true);
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(100, SignInDocument, redirect));
		model.ContentLoading(100, errorPage: false, SignInDocument);
		model.NavigationCompleted(100, unreachable: false);
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		Assert.AreEqual(0, view.Scripts.Count, "never made");
		await channel.Reached(2).Task;
		thread.Drain();
		Open(200);
		CollectionAssert.AreEqual(new[] { PageSignIn.Check(Pi) }, view.Scripts);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
	});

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
		SignInRefused(new InvalidOperationException("refused"));
		thread.Drain();
		Assert.AreEqual(2, channel.Asked, "the sign-in again");
		model.BrowserExited();
		model = Next();
		var again = new InvalidOperationException("refused again");
		SignInRefused(again);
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
		// re-review: the load waited for an install WebView2 held after the process ended); the sign-in kept is reused.
		SignInAndShow();
		model.RendererExited();
		CollectionAssert.AreEqual(new[] { SignInDocument, Root, SignInDocument }, view.Navigated);
		Assert.AreEqual(0, view.Gone);
		Open(200);
		CollectionAssert.AreEqual(new[] { SignInDocument, Root, SignInDocument, Root }, view.Navigated);
		Assert.AreEqual(0, channel.Links, "no owner link");
		model.NavigationStarting(2, Root, ByPage);
		model.ContentLoading(2, errorPage: false, Root);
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
		Assert.AreEqual(Shown(before + 1), model.State);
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
		model.NavigationStarting(2, PiPage, ByPage);
		var redirect = new NavigationCause(UserInitiated: false, Redirected: true);
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(1, Root + "elsewhere", redirect));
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
		Assert.AreEqual(new Navigation.Cancel(), model.NavigationStarting(5, PiPage, Click));
		Assert.AreEqual(new Navigation.Cancel(), model.NewWindow("https://elsewhere.example/", userInitiated: true));
	}
}
