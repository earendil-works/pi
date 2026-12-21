// The window's model of its page (PageModel.cs), driven as PageHost drives it, with WebView2's events in the orders
// WebView2 raises them; the table's own rows are WindowStateTests' and the shared traces ConformanceTests'. Signing in:
// the channel answers the Pi's origin and the sign-in's document opens; the sign-in kept there is checked once its
// navigation settled and the route loads once the window is measured; none kept or one refused redeems an owner link
// (its token as written, only a link of the window's Pi with one), a refused link once more with a fresh one (its own
// token posted), then the fallback; a failed check or redemption waits for the Pi, and a sign-in's document that brings
// no document of the Pi or whose load is refused waits once, then the fallback; a document of the Pi committed or a
// hello while measuring is owed the app's hello; while the sign-in's document opens nothing else loads, and later
// nothing goes back to it; a page's `signedOut` counts only from a document of the Pi there (from the Pi's origin, in
// the app's version; with a field more reported), and Sign in signs in anew; each load forgets the navigations before
// it; an effect's result after the window closed or a sign-in started since counts for nothing; a channel that answers
// after the window closed, or whose own timeout ends a try, changes nothing more, or asks again. The page: each commit
// and each page hello in the app's version is answered with the app's hello, and the page shown on a ready to the
// latest; a bye and a hello in another version cover and ask nothing; the page's appearance is followed, its answers
// about the pointer handed on and the pointer given again after each hello, a message that does not fit reported, a
// route dropped; a document a replaced navigation committed stays when the latest navigation ended without a document
// of its own (a download), in either order, and is shown on its answer to the hello it was asked; one an earlier
// navigation commits is shown too, an error page or an `about:` page never; a document cut off before it said ready,
// or the latest navigation failing with no document of the Pi, loses the Pi once no navigation may still commit; the
// page's messages are taken from the Pi's origin only, once signed in; only a person opens another app; a redirect is
// no new navigation. The bridge's scripts: a failure counts only for a script sent since the latest hello, which gets
// one fresh hello (owed while a navigation is under way), and `Delivered` only for the latest hello; a closed model
// drops every failure. Recovery (ERNDL-1185): the page's process ended reloads the page in place (its route while the
// sign-in's document is still there), never a sign-in; the browser gone hands the table to a new web view (its
// `WindowStart`), which goes on from it; a refused load of the route, as a lost Pi, waits for the Pi once; a second
// failure before a page was shown is the fallback, whose Reload signs in with the kept sign-in and loads the route;
// 8 s in loading offer Show anyway over a document of the Pi, which shows it without the bridge until its next hello.
// The work the model goes on with later runs on the test's own thread (TestThread), when the test drains it, and its
// waits on the test's clock (TestClock), when the test fires them.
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

	/// <summary>A route of the Pi with a query and a fragment.</summary>
	const string Route = "/stand-in.html?view=a#b";

	/// <summary>The route's document, as WebView2 gives its address.</summary>
	static readonly string RoutePage = "https://pi-stand-in.example" + Route;

	/// <summary>The owner link of the <paramref name="n"/>-th ask, in Pi Roam's form.</summary>
	static Uri LinkOf(int n) => new($"https://pi-stand-in.example/_pi-roam/sign-in/owner/#{n}");

	/// <summary>A navigation the page started (a script, or a link the page itself followed).</summary>
	static readonly NavigationCause ByPage = new(UserInitiated: false, Redirected: false);

	/// <summary>A link a person clicked.</summary>
	static readonly NavigationCause Click = new(UserInitiated: true, Redirected: false);

	/// <summary>The web view as the model sees it: what it was asked, recorded.</summary>
	sealed class View : IPageView
	{
		public bool BrowserGone { get; set; }

		/// <summary>The document there, as WebView2's source: set by the test at a commit (<c>Commit</c>).</summary>
		public string? Address { get; set; }

		/// <summary>Where each next web view starts, in order: one for each time this one was done.</summary>
		public List<WindowStart> Replaced { get; } = [];
		/// <summary>The addresses loaded, as the web view got them.</summary>
		public List<string> Navigated { get; } = [];
		/// <summary>How many times the document there was reloaded in place.</summary>
		public int Reloaded { get; private set; }
		public Uri? Trusted { get; private set; }
		/// <summary>Whether the bridge speaks, as told each time it changed.</summary>
		public List<bool> Spoken { get; } = [];
		/// <summary>The number of the hello sent last: what a document there can answer.</summary>
		public long Sequence { get; private set; }
		/// <summary>The numbers of the hellos sent, in order.</summary>
		public List<long> Hellos { get; } = [];
		/// <summary>How many times the pointer was given again.</summary>
		public int GivenAgain { get; private set; }
		public List<PageMessage.Pointer> Answers { get; } = [];
		public List<Appearance> Followed { get; } = [];
		public List<string> Reports { get; } = [];
		/// <summary>What each load of the route throws, the first load first; a load with none left loads.</summary>
		public Queue<Exception> LoadFailures { get; } = [];
		/// <summary>What each load of the sign-in's document throws, likewise.</summary>
		public Queue<Exception> OpenFailures { get; } = [];

		/// <summary>The scripts the model ran in the page, in order.</summary>
		public List<string> Scripts { get; } = [];

		/// <summary>
		/// How the page answers each script: by default as a page whose kept sign-in is valid.
		/// </summary>
		public Func<string, Task<string>> Answer { get; set; } = script => Task.FromResult(script switch
		{
			_ when script == PageSignIn.Check(Pi) => "valid",
			_ => "kept",
		});

		/// <summary>Called with each state the window shows, as a call may raise an event inside it.</summary>
		public Action? Showing { get; set; }

		public void Show(WindowState state) => Showing?.Invoke();

		public void Trust(Uri? origin) => Trusted = origin;

		bool speaks = true;

		public void Speak(bool speaks)
		{
			this.speaks = speaks;
			Spoken.Add(speaks);
		}

		/// <summary>The numbers taken, for the hellos and the test's changes (<c>Change</c>), as the bridge's.</summary>
		long taken;

		/// <summary>
		/// Takes the next number, as the bridge does for a hello or a change: none while not trusted or silent.
		/// </summary>
		public long? TakeNumber() => Trusted is null || !speaks ? null : ++taken;

		/// <summary>Called inside each hello sent, as a call may raise an event inside it.</summary>
		public Action? Sending { get; set; }

		public long? SendHello()
		{
			if (TakeNumber() is not { } number) return null;
			Sequence = number;
			Hellos.Add(number);
			Sending?.Invoke();
			return number;
		}

		/// <summary>Called each time the pointer is given again, as a view's call may raise an event inside it.</summary>
		public Action? GivingAgain { get; set; }

		public void GiveAgain()
		{
			GivenAgain++;
			GivingAgain?.Invoke();
		}

		public void Answered(PageMessage.Pointer answer) => Answers.Add(answer);

		public void Follow(Appearance preference) => Followed.Add(preference);

		public void Report(string why) => Reports.Add(why);

		/// <summary>
		/// Called inside each load, as WebView2 may raise its navigation's start before the call returns.
		/// </summary>
		public Action<string>? Navigating { get; set; }

		/// <summary>Called inside a load WebView2 refuses, before it throws.</summary>
		public Action? Refusing { get; set; }

		public void Navigate(string address)
		{
			var failures = address == SignInDocument ? OpenFailures : LoadFailures;
			if (failures.TryDequeue(out var failure))
			{
				Refusing?.Invoke();
				throw failure;
			}
			Navigated.Add(address);
			Navigating?.Invoke(address);
		}

		/// <summary>What the next in-place reload throws (none: it reloads).</summary>
		public Exception? ReloadFailure { get; set; }

		public void Reload()
		{
			if (ReloadFailure is { } failure)
			{
				ReloadFailure = null;
				Refusing?.Invoke();
				throw failure;
			}
			Reloaded++;
		}

		/// <summary>How many times the navigations under way were stopped.</summary>
		public int Stopped { get; private set; }

		/// <summary>What the next stop throws (none: it stops).</summary>
		public Exception? StopFailure { get; set; }

		/// <summary>Called inside each stop, before it stops or throws.</summary>
		public Action? Stopping { get; set; }

		public void Stop()
		{
			Stopping?.Invoke();
			if (StopFailure is { } failure) throw failure;
			Stopped++;
		}

		public Task<string> EvaluateAsync(string script)
		{
			Scripts.Add(script);
			return Answer(script);
		}

		/// <summary>The errors the app was ended with.</summary>
		public List<Exception> Ended { get; } = [];

		public void EndApp(Exception error) => Ended.Add(error);

		public void Gone(WindowStart next) => Replaced.Add(next);
	}

	/// <summary>A channel that answers as <see cref="Answer"/> says, counting the asks and the owner links.</summary>
	sealed class Channel : IPiChannel
	{
		/// <summary>The Pi's origin for each ask.</summary>
		public Func<CancellationToken, Task<Uri>> Answer { get; set; } = _ => Task.FromResult(Pi);

		/// <summary>A fresh owner link for each ask, as Pi Roam's: the n-th one is <see cref="LinkOf"/>(n).</summary>
		public Func<int, Task<Uri>> Link { get; set; } = n => Task.FromResult(LinkOf(n));

		public int Asked => asked;

		int asked;

		/// <summary>How many owner links were asked for.</summary>
		public int Links { get; private set; }

		public string Key => "C:\\STAND-INS\\ONE";

		public Task<Uri> ConnectAsync(CancellationToken cancellation)
		{
			Interlocked.Increment(ref asked);
			return Answer(cancellation);
		}

		public Task<Uri> OwnerLinkAsync(CancellationToken cancellation) => Link(++Links);
	}

	View view = null!;
	Channel channel = null!;
	PageModel model = null!;

	/// <summary>The model's clock: its waits (a second, 5 s, 8 s) end only when the test fires them.</summary>
	TestClock clock = null!;

	/// <summary>The test's last model goes quiet, its waits with it.</summary>
	[TestCleanup]
	public void Close() => model.Close();

	/// <summary>
	/// A model of its own, with a view, a channel and a clock of their own, on the app's times, in a window just opened.
	/// </summary>
	[TestInitialize]
	public void Make()
	{
		// The model before goes quiet, its waits with it.
		model?.Close();
		view = new View();
		channel = new Channel();
		clock = new TestClock();
		model = Next(WindowStart.Opened());
	}

	/// <summary>The wait for a Pi ends: the window asks the channel again.</summary>
	void Waited(TestThread thread)
	{
		clock.Fire(PageTimes.App.AskAgain);
		thread.Drain();
	}

	/// <summary>The model of a web view starting from <paramref name="start"/>, on the same window's channel.</summary>
	PageModel Next(WindowStart start) => new(channel, view, start, PageTimes.App with { Clock = clock });

	/// <summary>
	/// The model of the web view the window made after this one's browser ended (its last start), with a view of its
	/// own.
	/// </summary>
	void Replace()
	{
		var start = view.Replaced[^1];
		view = new View();
		model = Next(start);
	}

	/// <summary>A change of the values the bridge sends now, with a number of its own: the number.</summary>
	long Change() => view.TakeNumber()!.Value;

	/// <summary>The bridge's script with the values numbered <paramref name="number"/> failed, heard now.</summary>
	void Fail(long number) => model.ScriptFailed(number);

	/// <summary>The latest hello's script ran, heard now.</summary>
	void Deliver() => model.Delivered(view.Sequence);

	/// <summary>
	/// The navigation <paramref name="id"/> commits <paramref name="uri"/> (an error page if
	/// <paramref name="errorPage"/>), the web view's address now.
	/// </summary>
	void Commit(ulong id, string uri, bool errorPage = false)
	{
		view.Address = uri;
		model.SourceChanged(newDocument: true);
		model.ContentLoading(id, errorPage, uri);
	}

	/// <summary>
	/// The sign-in's document loads as navigation <paramref name="id"/>: it starts, commits and ends, and the sign-in
	/// kept there is checked.
	/// </summary>
	void Open(ulong id)
	{
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(id, SignInDocument, ByPage));
		Commit(id, SignInDocument);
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

	/// <summary>Signs in and shows navigation 1's document, <paramref name="uri"/>.</summary>
	void SignInAndShow(string? uri = null)
	{
		SignInAndLoad();
		Commit(1, uri ?? Root);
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
		new WindowState.Loading(
			Pi, document, navigating ? new NavigationState.UnderWay(false) : new NavigationState.None())
		{
			Asked = asked,
		};

	static WindowState Shown(long asked) => new WindowState.Shown(Pi, asked);

	/// <summary>Whether the window lost the Pi and waits for it.</summary>
	bool Waiting => model.State is WindowState.WaitingForPi;

	static string Ready(long sequence) =>
		$$"""{"kind":"ready","version":{{HostBridge.Version}},"sequence":{{sequence}}}""";

	static string Message(string kind, string fields = "") =>
		$$"""{"kind":"{{kind}}","version":{{HostBridge.Version}}{{fields}}}""";

	/// <summary>
	/// The page's <c>signedOut</c> in answer to the app's <c>hello</c> numbered <paramref name="sequence"/>.
	/// </summary>
	static string SignedOut(long sequence) => Message("signedOut", $",\"sequence\":{sequence}");

	/// <summary>A page's hello in the app's version.</summary>
	static readonly string PageHello = Message("hello", ",\"appearance\":\"system\"");

	/// <summary>Of the scripts run, how many redeemed a link.</summary>
	int Redemptions => view.Scripts.Count(script => script.Contains("/sign-in/owner/", StringComparison.Ordinal));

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
		CollectionAssert.AreEqual(
			new[] { PageSignIn.Check(Pi) }, view.Scripts, "only the sign-in's check: none in the page");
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
			const string escaped = "https://pi-stand-in.example/_pi-roam/sign-in/owner/#a%2Bb%3D%26c%20d";
			channel.Link = _ => Task.FromResult(new Uri(escaped));
			view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? check : "kept");
			SignInAndLoad();
			Assert.AreEqual(1, channel.Links, check);
			string redeem = view.Scripts[1];
			Assert.AreEqual(PageSignIn.Redeem(Pi, "/_pi-roam/sign-in/owner/", "a%2Bb%3D%26c%20d"), redeem, check);
			StringAssert.Contains(redeem, "\"a%2Bb%3D%26c%20d\"", check);
			CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated, check);
		}
	}

	[TestMethod]
	public void AnOwnerLinksTokenIsPostedToTheLinksOwnPath()
	{
		// The token goes where the link points, not to a fixed path: Pi Roam serves its owner's route under the old
		// `/_p4/` too.
		channel.Link = _ => Task.FromResult(new Uri("https://pi-stand-in.example/_pi-roam/sign-in/owner/#t"));
		view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? "none" : "kept");
		SignInAndLoad();
		Assert.AreEqual(PageSignIn.Redeem(Pi, "/_pi-roam/sign-in/owner/", "t"), view.Scripts[1]);
		CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated);
	}

	[TestMethod]
	public void AnOwnerLinkOfAnotherPiOrWithoutATokenIsNeverPosted() => TestThread.Run(thread =>
	{
		// Opus, Astra, sign-in review round 1: the Pi moved to another port between the two asks, and its link's token
		// was posted to the origin the window had.
		string[] links =
		[
			"https://pi-stand-in.example:8443/_pi-roam/sign-in/owner/#t",
			"https://pi-stand-in.example/_pi-roam/sign-in/owner/",
		];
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
	public void ASignedOutCountsOnlyFromADocumentOfThePiThatIsThere()
	{
		// The root's load under way, nothing committed: a late signedOut is the document before's.
		SignInAndLoad();
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
		// An error page there: none either.
		model.ContentLoading(1, errorPage: true, Root);
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		Assert.AreEqual(Loading(view.Sequence, navigating: false, document: false), model.State);
		// The document of the Pi loading, asked: signed out, before its ready.
		model.NavigationStarting(2, Root, ByPage);
		model.ContentLoading(2, errorPage: false, Root);
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		Assert.AreEqual(new WindowState.SignedOut(Pi), model.State);
		// From another origin, or in another version: nothing.
		Make();
		SignInAndShow();
		model.Message("https://elsewhere.example/", SignedOut(view.Sequence));
		model.Message(Pi.ToString(), $$"""{"kind":"signedOut","version":2,"sequence":{{view.Sequence}}}""");
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// With a field more: reported, nothing more.
		model.Message(Pi.ToString(), Message("signedOut", $",\"sequence\":{view.Sequence},\"why\":\"x\""));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		Assert.AreEqual(1, view.Reports.Count);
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
		model.SignIn();
		Open(200);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State, "checked, the root loads");
		thread.Drain();
	});

	[TestMethod]
	public void ARefusedOwnerLinkIsRedeemedOnceMoreWithAFreshOneThenTheFallbackWhoseReloadSignsInAnew()
	{
		var answers = new Queue<string>(["refused", "refused"]);
		view.Answer = script => Task.FromResult(
			script == PageSignIn.Check(Pi) ? "none" : answers.TryDequeue(out var next) ? next : "kept");
		model.Start();
		model.Measured();
		Open(100);
		Assert.AreEqual(2, channel.Links, "a fresh link once more");
		Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.SignInRefused, false), model.State);
		Assert.AreEqual(1, channel.Asked);
		// Reload: the window signs in anew; this time the link is kept.
		model.SignIn();
		Open(200);
		Assert.AreEqual(3, channel.Links);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
		Assert.AreEqual(0, view.Ended.Count);
	}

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
			new[]
			{
				PageSignIn.Check(Pi), PageSignIn.Redeem(Pi, "/_pi-roam/sign-in/owner/", "1"),
				PageSignIn.Redeem(Pi, "/_pi-roam/sign-in/owner/", "2"),
			},
			view.Scripts);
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
	public void ASignInsDocumentThatBringsNoDocumentOfThePiWaitsForThePiOnceThenTheFallback() =>
		TestThread.Run(thread =>
		{
			// An error page (no Pi there), then a load WebView2 refuses: the fallback, never ending the app; after its
			// Reload, a load that ends with no commit waits again.
			model.Start();
			model.NavigationStarting(100, SignInDocument, ByPage);
			model.ContentLoading(100, errorPage: true, SignInDocument);
			model.NavigationCompleted(100, unreachable: true);
			Assert.IsTrue(Waiting);
			view.OpenFailures.Enqueue(new InvalidOperationException("refused"));
			Waited(thread);
			Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.Unreachable, false), model.State);
			model.SignIn();
			Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
			model.NavigationStarting(200, SignInDocument, ByPage);
			model.NavigationCompleted(200, unreachable: false);
			Assert.IsTrue(Waiting);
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
	public void ASignedOutAfterTheLatestHellosByeOrAForeignHelloCountsOnlyWithTheAppsNextHello()
	{
		// Told by number, as ready (ERNDL-1474, section 6): a bye or a hello in another version drops the latest hello,
		// so a signedOut answering it is the leaving page's; the page's next hello asks anew, and one answering that
		// counts.
		foreach (string? before in new[] { null, Message("bye"), "{\"kind\":\"hello\",\"version\":2}" })
		{
			Make();
			SignInAndShow();
			long latest = view.Sequence;
			if (before is not null)
			{
				model.Message(Pi.ToString(), before);
				model.Message(Pi.ToString(), SignedOut(latest));
				Assert.IsInstanceOfType<WindowState.Loading>(model.State, before);
				model.Message(Pi.ToString(), PageHello);
				Assert.IsTrue(view.Sequence > latest, before);
			}
			model.Message(Pi.ToString(), SignedOut(view.Sequence));
			Assert.AreEqual(new WindowState.SignedOut(Pi), model.State, before ?? "shown");
		}
	}

	[TestMethod]
	public void ALateSignedOutOfTheDocumentBeforeCountsForNothingAfterTheNextDocumentsCommit()
	{
		// The document before answers the hello before the commit; heard after the next document's commit, which the
		// app asked with a newer hello, it counts for nothing (the earlier known limit), and the new document's own
		// does.
		SignInAndShow();
		long before = view.Sequence;
		model.NavigationStarting(2, Root, ByPage);
		model.ContentLoading(2, errorPage: false, Root);
		model.NavigationCompleted(2, unreachable: false);
		Assert.IsTrue(view.Sequence > before);
		model.Message(Pi.ToString(), SignedOut(before));
		Assert.AreEqual(Loading(view.Sequence), model.State);
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		Assert.AreEqual(new WindowState.SignedOut(Pi), model.State);
	}

	[TestMethod]
	public void APageThatSaysSignedOutIsCoveredAndSignInSignsInAnew()
	{
		SignInAndShow();
		// Signed out (Pi Roam's Sign out reloads the page with no sign-in): its hello, the app's, then signedOut and
		// ready.
		view.Answer = script => Task.FromResult(script == PageSignIn.Check(Pi) ? "none" : "kept");
		model.NavigationStarting(2, Root, ByPage);
		model.ContentLoading(2, errorPage: false, Root);
		model.NavigationCompleted(2, unreachable: false);
		model.Message(Pi.ToString(), Message("hello", ",\"appearance\":\"system\""));
		int scripts = view.Scripts.Count;
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		Assert.AreEqual(new WindowState.SignedOut(Pi), model.State);
		Assert.AreEqual(scripts, view.Scripts.Count, "no script for it");
		Assert.IsNull(view.Trusted, "the bridge speaks with no signed-out page");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(
			new WindowState.SignedOut(Pi), model.State, "its ready, untrusted while signed out, keeps the cover");
		Assert.AreEqual(1, channel.Asked);
		// Sign in: a sign-in at once, which redeems an owner link (none kept).
		model.SignIn();
		Assert.AreEqual(2, channel.Asked);
		Open(200);
		Assert.AreEqual(1, channel.Links);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
	}

	[TestMethod]
	public void AnEffectsResultAfterTheWindowClosedCountsForNothing()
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
	public void AChannelsOwnTimeoutIsNoPiAndTheModelAsksAgainUntilTheWindowCloses() => TestThread.Run(thread =>
	{
		// The channel's own cancellation, not the window's (Opus, Astra, review round 1: it ended the asking).
		channel.Answer = _ => Task.FromException<Uri>(new OperationCanceledException());
		model.Start();
		thread.Drain();
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		Waited(thread);
		Assert.AreEqual(2, channel.Asked, "asked again");
		Assert.AreEqual(new WindowState.WaitingForPi(), model.State);
		// Closed while it waits to ask again: no more asks, no more states.
		model.Close();
		Assert.AreEqual(0, clock.Waiting(PageTimes.App.AskAgain), "the wait ended with it");
		thread.Drain();
		Assert.AreEqual(2, channel.Asked);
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
	public void AReplacedNavigationHoldsBackLosingThePiOnlyWhileItCanStillCommit()
	{
		// Astra, review of the migration, round 9: A and B start, B fails as if the Pi were gone with no commit, and A's
		// document of the Pi commits after: the sign-in at B's end navigated away from it.
		foreach (bool commits in new[] { true, false })
		{
			Make();
			SignInAndLoad();
			model.NavigationStarting(2, PiPage, ByPage);
			model.NavigationCompleted(2, unreachable: true);
			Assert.IsFalse(Waiting, $"navigation 1 may still commit (commits: {commits})");
			if (commits) model.ContentLoading(1, errorPage: false, PiPage);
			model.NavigationCompleted(1, unreachable: !commits);
			Assert.AreEqual(!commits, Waiting, $"commits: {commits}");
		}
	}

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
		Assert.IsTrue(Waiting, "the Pi lost");
		// The other order: the latest fails first, then navigation 1 commits the `about:` page, its end still to come.
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
		model.NavigationCompleted(2, unreachable: true);
		Assert.IsFalse(Waiting, "navigation 1 may still commit a document of the Pi");
		model.ContentLoading(1, errorPage: false, "about:blank");
		Assert.IsTrue(Waiting, "lost at its commit");
		// Committed by the latest navigation, it is no document of the Pi either: asked, never heard.
		Make();
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, "about:blank");
		Assert.AreEqual(Loading(view.Sequence, document: false), model.State, "no navigation may still commit");
	}

	[TestMethod]
	public void TheDocumentBeforeASignInIsNotShownByItsReady() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 3: the root's load ended without a document, and the document of the
		// sign-in before, still there, said hello and ready.
		SignInAndShow();
		model.SignIn();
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
	public void ADocumentCutOffBeforeItSaidReadyLosesThePiOnceNoNavigationIsUnderWayInEitherOrder()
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
		Assert.IsFalse(Waiting, "navigation 2 is under way");
		Assert.IsTrue(((WindowState.Loading)model.State).CutOff);
		model.NavigationCompleted(2, unreachable: false);
		Assert.IsTrue(Waiting, "the failure first");

		Begin();
		model.NavigationCompleted(2, unreachable: false);
		Assert.IsFalse(Waiting);
		model.NavigationCompleted(1, unreachable: true);
		Assert.IsTrue(Waiting, "the end of navigation 2 first");

		// It said ready meanwhile: shown, and its navigation's failure cuts nothing off, before or later.
		Begin();
		model.NavigationCompleted(1, unreachable: true);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.NavigationCompleted(2, unreachable: false);
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// Covered again by a hello in another version: a later end finds nothing cut off (Astra, Opus, review of the
		// numbers, round 4: the failure stayed recorded).
		model.Message(Pi.ToString(), $$"""{"kind":"hello","version":{{HostBridge.Version + 1}}}""");
		model.NavigationStarting(3, PiPage, ByPage);
		model.NavigationCompleted(3, unreachable: false);
		Assert.IsInstanceOfType<WindowState.Loading>(model.State);
	}

	[TestMethod]
	public void TheLatestNavigationFailingAsIfThePiWereGoneWithNoDocumentLosesThePi()
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: true, PiPage);
		model.NavigationCompleted(1, unreachable: true);
		Assert.IsTrue(Waiting);
		// Cancelled: no sign of a Pi gone.
		Make();
		SignInAndLoad();
		model.NavigationCompleted(1, unreachable: false);
		Assert.IsFalse(Waiting);
	}

	[TestMethod]
	public void APiLostIsWaitedForOnceAndItsRouteLoadedThenTheFallbackWhoseReloadSignsIn() =>
		TestThread.Run(thread =>
		{
			// Astra, review round 3: each failed load signed in again at once. The route the page was on is loaded after
			// the sign-in (owner, 2026-12-04).
			SignInAndShow();
			model.NavigationStarting(2, RoutePage, ByPage);
			Commit(2, RoutePage, errorPage: true);
			model.NavigationCompleted(2, unreachable: true);
			Assert.IsTrue(Waiting);
			Assert.AreEqual(Route, model.Machine.Route);
			Assert.AreEqual(1, channel.Asked, "after the wait");
			Waited(thread);
			Open(200);
			CollectionAssert.AreEqual(new[] { SignInDocument, Root, SignInDocument, RoutePage }, view.Navigated);
			// Lost again before a page was shown: the fallback, with no document for Show anyway.
			model.NavigationStarting(3, RoutePage, ByPage);
			Commit(3, RoutePage, errorPage: true);
			model.NavigationCompleted(3, unreachable: true);
			Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.Unreachable, false), model.State);
			Assert.AreEqual(2, channel.Asked);
			// Its Reload signs in at once, and loads the route.
			model.SignIn();
			Open(300);
			Assert.AreEqual(RoutePage, view.Navigated[^1]);
			Assert.AreEqual(0, channel.Links);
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
	public void TheBrowserGoneHandsTheTableToANewWebViewThatLoadsTheRouteAndAgainBeforeAPageIsTheFallback()
	{
		SignInAndShow(RoutePage);
		model.BrowserExited();
		Assert.IsTrue(model.Closed);
		var start = view.Replaced.Single();
		Assert.AreEqual(new WindowMachine(Loading(null, navigating: true, document: false), true, Route), start.Machine);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Load(Pi, Route) }, start.Effects.ToArray());
		// A failure of its scripts after it is the web view's gone, as is its browser's end said again.
		view.BrowserGone = true;
		Fail(1);
		model.BrowserExited();
		Assert.AreEqual(1, view.Replaced.Count);
		// The next web view loads the route: no sign-in.
		Replace();
		model.Measured();
		model.Start();
		Assert.AreEqual(Pi, view.Trusted);
		CollectionAssert.AreEqual(new[] { RoutePage }, view.Navigated);
		Assert.AreEqual(1, channel.Asked);
		model.NavigationStarting(1, RoutePage, ByPage);
		Commit(1, RoutePage);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		Assert.IsFalse(model.Machine.Recovered, "a page shown");
		// Shown since: the browser ending again makes another web view; again before a page was shown, the fallback,
		// with no document for Show anyway and no new web view until the person's Reload (the shared rows: a browser
		// that ends at each start waits for the person).
		model.BrowserExited();
		Replace();
		model.Start();
		CollectionAssert.AreEqual(new[] { RoutePage }, view.Navigated);
		model.BrowserExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed, Document: false });
		Assert.IsTrue(model.Machine.WebViewGone);
		Assert.AreEqual(0, view.Replaced.Count, "none made yet");
		Assert.IsFalse(model.Closed, "the window's events still go to its table");
		// The fallback names the Pi, yet the bridge trusts none in the dead web view, and its late address is no route
		// (Opus, Astra, the follow-up's review round 2).
		Assert.IsNull(view.Trusted);
		view.Address = Pi + "w/other";
		Assert.IsTrue(model.SignIn(), "Reload");
		var next = view.Replaced.Single();
		Assert.AreEqual(new WindowMachine(new WindowState.Connecting(), false, Route), next.Machine);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Ask() }, next.Effects.ToArray());
		Replace();
		model.Start();
		Assert.AreEqual(2, channel.Asked);
		Assert.AreEqual(0, view.Ended.Count, "the app goes on");
	}

	[TestMethod]
	public void ANewWebViewGoesOnWithTheSignInOrTheMeasurementTheWindowWasIn()
	{
		// Signing in: the new web view signs in anew.
		model.Start();
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
		model.BrowserExited();
		Assert.AreEqual(new WindowMachine(new WindowState.Connecting(), true, null), view.Replaced.Single().Machine);
		Replace();
		model.Start();
		Assert.AreEqual(2, channel.Asked);
		CollectionAssert.AreEqual(new[] { SignInDocument }, view.Navigated);
		// Measuring: nothing loaded yet; the web view is noted gone, and the measurement makes the new one, which loads
		// the route.
		Open(100);
		Assert.AreEqual(new WindowState.Measuring(Pi, false), model.State);
		model.BrowserExited();
		Assert.AreEqual(0, view.Replaced.Count, "none made yet");
		model.Measured();
		CollectionAssert.AreEqual(
			new WindowEffect[] { new WindowEffect.Load(Pi, "/") }, view.Replaced.Single().Effects.ToArray());
		Replace();
		model.Measured();
		model.Start();
		CollectionAssert.AreEqual(new[] { Root }, view.Navigated);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
	}

	[TestMethod]
	public void AFailedScriptOrARefusedLoadWithTheBrowserGoneIsTheBrowserGoneOnce()
	{
		// Read from the process, before WebView2 said so (Opus, Astra, review round 1: a timer decided it).
		SignInAndShow();
		view.BrowserGone = true;
		int hellos = view.Hellos.Count;
		Fail(Change());
		Assert.AreEqual(1, view.Replaced.Count, "the failure: the browser's end");
		Assert.AreEqual(hellos, view.Hellos.Count);
		model.BrowserExited();
		Assert.AreEqual(1, view.Replaced.Count, "WebView2's word after it: nothing more");
		// A hello's delivery the first word after the browser's end (Astra, the recovery's review round 15).
		Make();
		SignInAndShow(RoutePage);
		view.BrowserGone = true;
		Deliver();
		Assert.IsTrue(model.Closed);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Load(Pi, Route) },
			view.Replaced.Single().Effects.ToArray());
		model.BrowserExited();
		Assert.AreEqual(1, view.Replaced.Count);
		// A load refused: the sign-in's document, and the route (Astra, the recovery's review round 8: the browser found
		// gone at the sign-in's commit, the route's load never ran).
		Make();
		view.BrowserGone = true;
		view.OpenFailures.Enqueue(new InvalidOperationException("the browser ended"));
		model.Start();
		Assert.AreEqual(1, view.Replaced.Count);
		Make();
		model.Start();
		Open(100);
		Assert.AreEqual(new WindowState.Measuring(Pi, false), model.State);
		view.LoadFailures.Enqueue(new InvalidOperationException("the browser ended"));
		view.Refusing = () => view.BrowserGone = true;
		model.Measured();
		Assert.AreEqual(0, view.LoadFailures.Count, "the route's load refused");
		CollectionAssert.AreEqual(
			new WindowEffect[] { new WindowEffect.Load(Pi, "/") }, view.Replaced.Single().Effects.ToArray());
		Assert.AreEqual(1, channel.Asked, "no sign-in");
	}

	[TestMethod]
	public void TheBrowserFoundGoneAtTheFirstMeasurementIsItsEndWhileMeasuring()
	{
		// Astra, the recovery's review round 17: the measurement, heard before WebView2 said the browser ended, began the
		// route's load in the dead browser, whose refusal found it gone while loading: the fallback, with a recovery
		// spent before. Measuring, the browser's end notes the web view gone, and the measurement makes the next one,
		// which loads the route.
		model.Start();
		model.BrowserExited();
		Replace();
		model.Start();
		Open(100);
		Assert.AreEqual(new WindowMachine(new WindowState.Measuring(Pi, false), true, null), model.Machine);
		view.BrowserGone = true;
		model.Measured();
		Assert.AreEqual(0, view.Navigated.Count(address => address == Root), "nothing loaded in the dead browser");
		var start = view.Replaced.Single();
		Assert.AreEqual(new WindowMachine(Loading(null, navigating: true, document: false), true, null), start.Machine);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Load(Pi, "/") }, start.Effects.ToArray());
		Replace();
		model.Measured();
		model.Start();
		CollectionAssert.AreEqual(new[] { Root }, view.Navigated);
	}

	[TestMethod]
	public void ARecoveryInOneWebViewCountsInTheNext()
	{
		// Opus, Astra, review round 2: the limits lived in two layers. The page's process ended, then the browser.
		// The page's process ended, then the browser before a page was shown, also across a web view: the fallback.
		SignInAndLoad();
		model.BrowserExited();
		Replace();
		model.Start();
		model.RendererExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed }, "the recovery spent");
		Assert.AreEqual(0, view.Reloaded);
		model.BrowserExited();
		Assert.IsTrue(model.Machine.WebViewGone);
		Assert.AreEqual(0, view.Replaced.Count, "the person's Reload makes the next web view");
		Make();
		SignInAndLoad();
		model.RendererExited();
		model.BrowserExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed });
		// The Pi lost, then the browser while the window waits for it (the wait on the test's clock, never over).
		Make();
		SignInRefused(new InvalidOperationException("refused"));
		Assert.IsTrue(Waiting);
		model.BrowserExited();
		Assert.AreEqual(new WindowState.Fallback(null, FallbackReason.Crashed, false), model.State);
		Assert.IsTrue(model.Machine.WebViewGone);
	}

	[TestMethod]
	public void ASignInStepsScriptFailedByTheBrowsersEndIsOneRecoveryInEitherOrder() => TestThread.Run(thread =>
	{
		// Astra, the recovery's review round 1: the check's failure was a lost Pi, and the browser's end after it the
		// second recovery, the fallback. The check, and the redemption; the script's failure first, or WebView2's event.
		foreach (bool redeem in new[] { false, true })
		{
			foreach (bool failureFirst in new[] { true, false })
			{
				string what = $"redeem: {redeem}, the failure first: {failureFirst}";
				Make();
				var held = new TaskCompletionSource<string>();
				view.Answer = script => redeem && script == PageSignIn.Check(Pi) ? Task.FromResult("none") : held.Task;
				model.Start();
				Open(100);
				view.BrowserGone = true;
				if (!failureFirst) model.BrowserExited();
				held.SetException(new InvalidOperationException("the browser ended"));
				thread.Drain();
				model.BrowserExited();
				var start = view.Replaced.Single();
				Assert.AreEqual(new WindowMachine(new WindowState.Connecting(), true, null), start.Machine, what);
				CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Ask() }, start.Effects.ToArray(), what);
			}
		}
	});

	[TestMethod]
	public void ALateCommitOfANavigationFromBeforeThePagesProcessEndedIsNoDocumentOfThePi()
	{
		// Astra, the recovery's review round 1: the reload's navigation, started before the process ended again,
		// committed after the fallback and offered Show anyway over a page that was gone.
		SignInAndShow();
		model.RendererExited();
		model.NavigationStarting(2, Root, ByPage);
		model.RendererExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed, Document: false });
		Commit(2, Root);
		Assert.IsFalse(model.State.OffersShowAnyway, "its document went with the process");
		// A navigation since brings a process: its document is the Pi's.
		model.NavigationStarting(3, PiPage, ByPage);
		Commit(3, PiPage);
		Assert.IsTrue(model.State.OffersShowAnyway);
	}

	[TestMethod]
	public void ANavigationStartedInsideItsLoadKeepsTheEffectsAfterIt()
	{
		// Astra, the recovery's review round 8: the start, heard inside the route's load, moved nothing, yet the hello
		// owed after the load was dropped as stale. A row stops only at a load refused at once.
		model.Start();
		Open(100);
		model.Message(Pi.ToString(), PageHello);
		view.Navigating = address => model.NavigationStarting(1, address, ByPage);
		model.Measured();
		CollectionAssert.AreEqual(new long[] { 1 }, view.Hellos, "the owed hello");
	}

	[TestMethod]
	public void ARefusalHeardAfterTheBrowsersEndInsideTheCallChangesNothingMore()
	{
		// Astra, the recovery's review round 9: the browser's end heard inside the refused load retired the model, and
		// the refusal then moved the retired table and its view.
		model.Start();
		Open(100);
		view.LoadFailures.Enqueue(new InvalidOperationException("the browser ended"));
		view.Refusing = () =>
		{
			view.BrowserGone = true;
			model.BrowserExited();
		};
		model.Measured();
		Assert.AreSame(view.Replaced.Single().Machine, model.Machine);
	}

	[TestMethod]
	public void ShowAnywayPressedAsTheDocumentGoesShowsNothing()
	{
		// Astra, the recovery's review rounds 9 and 10: the web view's address had moved to a new document
		// (`about:blank`, an error page of the Pi), its commit not heard yet, and Show anyway showed it and gave the
		// recovery back. Pressed while the Pi's page is still there, a navigation under way or a move within the
		// document, it shows it.
		foreach (string? next in new[] { "about:blank", PiPage + "?failing", null })
		{
			Make();
			SignInAndLoad();
			Commit(1, PiPage);
			Fail(view.Sequence);
			Fail(view.Sequence);
			Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.NotReady, true), model.State);
			model.NavigationStarting(2, next ?? PiPage, ByPage);
			view.Address = next ?? PiPage + "#moved";
			model.SourceChanged(newDocument: next is not null);
			Assert.IsTrue(model.ShowAnyway(), "the press is spent");
			Assert.AreEqual(next is null, model.State is WindowState.Shown, next ?? "a move within the document");
		}
		// The new document never commits: it is not coming once no navigation may still commit, and the page there is
		// shown anyway then (Astra, round 16: unpinned).
		Make();
		SignInAndLoad();
		Commit(1, PiPage);
		Fail(view.Sequence);
		Fail(view.Sequence);
		model.NavigationStarting(2, PiPage + "?a", ByPage);
		model.NavigationStarting(3, PiPage + "?b", ByPage);
		view.Address = PiPage + "?b";
		model.SourceChanged(newDocument: true);
		model.NavigationCompleted(2, unreachable: false);
		model.ShowAnyway();
		Assert.IsInstanceOfType<WindowState.Fallback>(model.State, "3 may still commit");
		model.NavigationCompleted(3, unreachable: false);
		model.ShowAnyway();
		Assert.IsInstanceOfType<WindowState.Shown>(model.State, "none may: the page there");
	}

	[TestMethod]
	public void APageOfThePiUnderTheAppsOwnPathsIsShownAnyway() => TestThread.Run(thread =>
	{
		// Opus, Astra, the recovery's review round 10: offered over Pi Roam's invite page, Show anyway did nothing (the
		// check took it for no page of the Pi, as a route it is not).
		SignInAndShow();
		const string invite = "https://pi-stand-in.example/_pi-roam/sign-in/invite/x";
		model.NavigationStarting(2, invite, Click);
		Commit(2, invite);
		model.NavigationCompleted(2, unreachable: false);
		clock.Fire(PageTimes.App.SlowAfter);
		clock.Fire(PageTimes.App.SlowAfter);
		thread.Drain();
		Assert.IsTrue(model.State.OffersShowAnyway);
		model.ShowAnyway();
		Assert.AreEqual(new WindowState.Shown(Pi, null), model.State);
	});

	[TestMethod]
	public void ARefusalOfALoadALaterOneReplacedInsideTheCallCountsForNothing()
	{
		// Astra, the recovery's review round 10: the page's process's end heard inside the route's refused load reloaded
		// it, and the refusal then took the reload for the refused load: the fallback.
		model.Start();
		Open(100);
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		view.Refusing = () =>
		{
			view.Refusing = null;
			model.RendererExited();
		};
		model.Measured();
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State, "the reload under way");
		model.NavigationStarting(1, Root, ByPage);
		Commit(1, Root);
		model.NavigationCompleted(1, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void TheBrowsersEndHeardAgainInsideItsOwnTransitionIsOne()
	{
		// Astra, the recovery's review round 11: a navigation's end raised inside the browser's end's first effect found
		// the browser gone and took it again: the recovery spent twice, the fallback handed over with no load.
		SignInAndShow(RoutePage);
		view.BrowserGone = true;
		view.GivingAgain = () => model.NavigationCompleted(9, unreachable: false);
		model.BrowserExited();
		var start = view.Replaced.Single();
		Assert.AreEqual(new WindowMachine(Loading(null, navigating: true, document: false), true, Route), start.Machine);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Load(Pi, Route) }, start.Effects.ToArray());
	}

	[TestMethod]
	public void ANavigationStartHeardInsideTheBrowsersEndIsCancelledAndTheHandOverStays()
	{
		// Astra, the recovery's review round 12: a start allowed inside the browser's end's first effect moved the table,
		// and the new web view was never made.
		SignInAndShow();
		view.BrowserGone = true;
		Navigation? decided = null;
		view.GivingAgain = () => decided = model.NavigationStarting(3, PiPage, ByPage);
		model.BrowserExited();
		Assert.AreEqual(new Navigation.Cancel(), decided);
		CollectionAssert.AreEqual(
			new WindowEffect[] { new WindowEffect.Load(Pi, "/") }, view.Replaced.Single().Effects.ToArray());
	}

	[TestMethod]
	public void AnEventInsideAnEffectLeavesTheRowsLoadToRun()
	{
		// Astra, the recovery's review round 12: the old navigation's end, heard inside the crash's giving the pointer
		// again, settled the reload before it began, and the reload was dropped: a slow cover over a dead page.
		// Failed as if the Pi were gone, it took the reload for a second failure: the fallback (round 13).
		foreach (bool unreachable in new[] { false, true })
		{
			Make();
			SignInAndLoad();
			Commit(1, PiPage);
			model.NavigationStarting(2, PiPage, ByPage);
			model.Message(Pi.ToString(), Ready(view.Sequence));
			view.GivingAgain = () =>
			{
				view.GivingAgain = null;
				model.NavigationCompleted(2, unreachable);
			};
			model.RendererExited();
			Assert.AreEqual(1, view.Reloaded, $"reloaded in place (unreachable: {unreachable})");
			model.NavigationStarting(3, PiPage, ByPage);
			Commit(3, PiPage);
			model.NavigationCompleted(3, unreachable: false);
			model.Message(Pi.ToString(), Ready(view.Sequence));
			Assert.IsInstanceOfType<WindowState.Shown>(model.State, $"unreachable: {unreachable}");
			Assert.AreEqual(1, channel.Asked, "no sign-in");
		}
	}

	[TestMethod]
	public void TheFallbackAfterASecondCrashFollowsThePagesNavigation()
	{
		// Astra, the recovery's review round 14: the second crash forgot the navigations too, so the fallback never saw
		// the page's navigation end and never asked the hello its failed script owed.
		SignInAndShow();
		model.RendererExited();
		model.NavigationStarting(2, PiPage, ByPage);
		Commit(2, PiPage);
		model.NavigationStarting(3, PiPage, ByPage);
		Fail(view.Sequence);
		model.RendererExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed, Navigating: true });
		int hellos = view.Hellos.Count;
		model.NavigationCompleted(3, unreachable: false);
		Assert.IsTrue(model.State is WindowState.Fallback
		{
			Reason: FallbackReason.Crashed, Document: false, Navigating: false, Retry: Retry.Asking,
		});
		Assert.AreEqual(hellos + 1, view.Hellos.Count, "the hello owed");
	}

	[TestMethod]
	public void AHelloSentInsideAnotherHellosCallIsTheLatest()
	{
		// Astra, the recovery's review round 13: the outer hello's number, recorded after the call, replaced the inner's,
		// and a ready to the outer one would have shown the new document.
		SignInAndLoad();
		view.Sending = () =>
		{
			view.Sending = null;
			model.NavigationStarting(2, PiPage, ByPage);
			Commit(2, PiPage);
		};
		Commit(1, PiPage);
		CollectionAssert.AreEqual(new long[] { 1, 2 }, view.Hellos);
		model.Message(Pi.ToString(), Ready(1));
		Assert.IsInstanceOfType<WindowState.Loading>(model.State, "a ready to the hello before");
		model.Message(Pi.ToString(), Ready(2));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
	}

	[TestMethod]
	public void ASignedOutHeardDuringANavigationAwayWaitsForItsEnd()
	{
		// Astra, the recovery's review round 11: the old document's signedOut, heard after the next one's address and
		// before its commit, signed the window out, and the next document could not undo it. The shared rule (ERNDL-1474,
		// from the macOS app): kept until the navigation ends; the commit drops it, and the next one is asked at its
		// commit: signed in, it is shown; signed out, it says so itself. An end without a commit applies it.
		foreach (bool nextSignedOut in new[] { false, true })
		{
			Make();
			SignInAndShow();
			model.NavigationStarting(2, PiPage, ByPage);
			view.Address = PiPage;
			model.SourceChanged(newDocument: true);
			model.Message(Pi.ToString(), SignedOut(view.Sequence));
			Assert.IsTrue(model.State is WindowState.Shown { SignedOutMeanwhile: true }, "kept until the end");
			model.ContentLoading(2, errorPage: false, PiPage);
			model.NavigationCompleted(2, unreachable: false);
			if (nextSignedOut) model.Message(Pi.ToString(), SignedOut(view.Sequence));
			model.Message(Pi.ToString(), Ready(view.Sequence));
			Assert.AreEqual(
				nextSignedOut, model.State is WindowState.SignedOut, $"the next signed out: {nextSignedOut}");
			Assert.AreEqual(!nextSignedOut, model.State is WindowState.Shown, $"the next signed out: {nextSignedOut}");
		}
		Make();
		SignInAndShow();
		model.NavigationStarting(2, PiPage, ByPage);
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State, "kept");
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(new WindowState.SignedOut(Pi), model.State, "no commit: applied");
	}

	[TestMethod]
	public void AModelWhoseWebViewIsNotedGoneIsDeafToItButTakesTheWindowsEvents() => TestThread.Run(thread =>
	{
		// Opus, the follow-up's review: the model stays open now; only its deafness keeps the dead web view out.
		SignInRefused(new InvalidOperationException("refused"));
		model.BrowserExited();
		Assert.AreEqual(new WindowState.Fallback(null, FallbackReason.Crashed, false), model.State);
		Assert.IsNull(view.Trusted, "the bridge sends nothing into the dead web view");
		var state = model.State;
		clock.Fire(PageTimes.App.AskAgain);
		thread.Drain();
		model.Message(Pi.ToString(), Ready(9));
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		model.ContentLoading(7, errorPage: false, PiPage);
		model.NavigationCompleted(7, unreachable: true);
		model.RendererExited();
		Fail(99);
		Assert.AreSame(state, model.State);
		Assert.AreEqual(0, view.Replaced.Count);
		Assert.AreEqual(1, channel.Asked);
		// A late address of the dead web view is no route (Astra, the same review): the one the end learned stands.
		view.Address = RoutePage;
		Assert.IsTrue(model.SignIn());
		var next = view.Replaced.Single();
		Assert.AreEqual(new WindowMachine(new WindowState.Connecting(), false, null), next.Machine);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Ask() }, next.Effects.ToArray());
	});

	[TestMethod]
	public void TheBrowsersEndHeardInsideARowStopsTheRestOfIt()
	{
		// Astra, the follow-up's review: the end, heard inside a start's or a crash's own calls, noted the web view
		// gone, and the row went on into the dead web view (its load, its reload).
		SignInAndLoad();
		model.BrowserExited();
		Replace();
		view.Showing = () =>
		{
			view.Showing = null;
			model.BrowserExited();
		};
		model.Start();
		Assert.AreEqual(0, view.Navigated.Count, "no load in the dead web view");
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed });
		Make();
		SignInAndShow(RoutePage);
		int before = view.Navigated.Count;
		view.GivingAgain = () =>
		{
			view.GivingAgain = null;
			view.BrowserGone = true;
			model.BrowserExited();
		};
		model.RendererExited();
		Assert.AreEqual(0, view.Reloaded, "no reload in the dead web view");
		Assert.AreEqual(before, view.Navigated.Count, "nor a load");
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed }, "a second recovery");
		Assert.IsTrue(model.Machine.WebViewGone);
		// Heard while the crash's row tells the window (Astra, round 2: the row went on into a load, no reload).
		Make();
		SignInAndShow(RoutePage);
		int navigated = view.Navigated.Count;
		view.Showing = () =>
		{
			view.Showing = null;
			view.BrowserGone = true;
			model.BrowserExited();
		};
		model.RendererExited();
		Assert.AreEqual(0, view.Reloaded);
		Assert.AreEqual(navigated, view.Navigated.Count, "nothing loaded in the dead web view");
	}

	[TestMethod]
	public void TheBrowsersEndHeardInsideAHellosCallLeavesTheHandOverAsItWas()
	{
		// Astra, the follow-up's review round 3: the hello's number came back from a web view whose end had retired the
		// model, and the closed model took it (its table, the window's cover).
		SignInAndLoad();
		view.Sending = () =>
		{
			view.Sending = null;
			view.BrowserGone = true;
			model.BrowserExited();
		};
		Commit(1, PiPage);
		var start = view.Replaced.Single();
		Assert.AreSame(start.Machine, model.Machine, "nothing taken after the hand-over");
		Assert.IsTrue(model.State is WindowState.Loading { Asked: null });
	}

	[TestMethod]
	public void ARefusedLoadDropsTheEffectsAfterIt()
	{
		// Astra, the recovery's review round 1: the hello owed after the route's load was sent although the load was
		// refused, to the sign-in's document under the fallback. A recovery made (the browser ended while signing in),
		// so the refusal is the fallback, which trusts the Pi.
		model.Start();
		model.BrowserExited();
		Replace();
		model.Start();
		Open(100);
		model.Message(Pi.ToString(), PageHello);
		Assert.AreEqual(new WindowState.Measuring(Pi, true), model.State);
		view.LoadFailures.Enqueue(new InvalidOperationException("refused"));
		model.Measured();
		Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.Unreachable, false), model.State);
		Assert.AreEqual(0, view.Hellos.Count);
	}

	[TestMethod]
	public void APressBeforeTheModelStartedChangesNothing()
	{
		// The cover shows the table's buttons while a new web view starts; the window holds a press until its model
		// started (PiWindow.Press).
		SignInAndLoad();
		model.BrowserExited();
		Replace();
		Assert.IsFalse(model.SignIn());
		Assert.IsFalse(model.ShowAnyway());
		model.Start();
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
		Assert.AreEqual(1, channel.Asked);
		Assert.IsTrue(model.SignIn());
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
	}

	[TestMethod]
	public void AReloadPressedWhileNoWebViewTakesItGoesToTheNextThatStarted()
	{
		// Opus, Astra, the recovery's review round 3: the press went to a web view that ended before it started.
		// Since the shared rows wait for the person once the browser ended twice, that web view, never started, takes
		// the press held for it and makes the next one.
		var presses = new PressHold<PageModel>();
		SignInAndLoad();
		model.BrowserExited();
		Replace();
		presses.Press(model, pressed => pressed.SignIn());
		Assert.AreEqual(1, channel.Asked, "held");
		// That web view's browser ends before it started: the fallback, with the web view noted gone. The window
		// offers it the press held once its start is over.
		model.BrowserExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed });
		model.Start();
		Assert.AreEqual(0, view.Navigated.Count, "nothing of its start in the dead web view");
		presses.Started(model);
		CollectionAssert.AreEqual(
			new WindowEffect[] { new WindowEffect.Ask() }, view.Replaced.Single().Effects.ToArray());
		Replace();
		model.Start();
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State);
		Assert.AreEqual(2, channel.Asked, "one sign-in");
	}

	[TestMethod]
	public void ASignInPressedOnceTheBrowserEndedIsTheNextWebViewsAndSpendsNothing()
	{
		// Astra, the recovery's review round 5: pressed before WebView2 said the browser ended, the sign-in started in
		// the web view gone, and its end took the signing-in row: the next web view started recovered.
		var presses = new PressHold<PageModel>();
		SignInAndShow();
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		view.BrowserGone = true;
		presses.Press(model, pressed => pressed.SignIn());
		// The press found the browser gone: its end first (signed out: the web view noted gone), then the sign-in,
		// which makes the new web view, before WebView2 said a word.
		var next = view.Replaced.Single();
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Ask() }, next.Effects.ToArray());
		Assert.AreEqual(1, channel.Asked, "asked in the next web view");
		model.BrowserExited();
		Assert.AreEqual(1, view.Replaced.Count, "WebView2's word after it: nothing more");
		Replace();
		model.Start();
		presses.Started(model);
		Assert.AreEqual(new WindowMachine(new WindowState.Opening(Pi, false), false, "/"), model.Machine);
	}

	[TestMethod]
	public void ShownAnywayThePagesAnswersAboutThePointerCountForNothing() => TestThread.Run(thread =>
	{
		// Astra, the recovery's review round 5: the silent bridge asks nothing, yet an answer could make a point caption.
		Make();
		SignInAndLoad();
		Commit(1, PiPage);
		clock.Fire(PageTimes.App.SlowAfter);
		thread.Drain();
		model.ShowAnyway();
		string answer = Message("pointer", $",\"sequence\":{view.Sequence},\"ask\":1,\"control\":null");
		model.Message(Pi.ToString(), answer);
		Assert.AreEqual(0, view.Answers.Count);
		model.Message(Pi.ToString(), PageHello);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.Message(Pi.ToString(), answer);
		Assert.AreEqual(1, view.Answers.Count, "after a new handshake");
	});

	[TestMethod]
	public void AHelloOnItsWayAsTheBridgeFallsSilentIsDeliveredAndItsLateOutcomeCountsForNothing() =>
		TestThread.Run(thread =>
		{
			// Astra, the recovery's review round 3: the retry's hello, dropped by Show anyway, was heard of only after the
			// page's next hello, and the retry stayed asking: that hello's first failure gave the fallback.
			Make();
			SignInAndLoad();
			Commit(1, PiPage);
			Fail(view.Sequence);
			long retry = view.Sequence;
			clock.Fire(PageTimes.App.SlowAfter);
			thread.Drain();
			model.ShowAnyway();
			model.Message(Pi.ToString(), PageHello);
			model.Delivered(retry);
			Fail(view.Sequence);
			Assert.IsInstanceOfType<WindowState.Loading>(model.State, "its own fresh hello, no fallback");
			Assert.AreEqual(4, view.Hellos.Count);
			// Its failure heard before the page's next hello, a navigation under way: nothing owed to the page shown
			// anyway (Astra, round 4: the test above passed without the cut at the silence).
			Make();
			SignInAndLoad();
			Commit(1, PiPage);
			Fail(view.Sequence);
			retry = view.Sequence;
			clock.Fire(PageTimes.App.SlowAfter);
			thread.Drain();
			model.NavigationStarting(2, PiPage, ByPage);
			model.ShowAnyway();
			Fail(retry);
			Assert.AreEqual(new WindowState.Shown(Pi, null) { Navigating = true }, model.State);
		});

	[TestMethod]
	public void AReadyOrACommitHeardAfterTheBrowserEndedIsItsEnd()
	{
		// Astra, the recovery's review round 3: a ready of the replaced page, heard before the browser's end, showed it
		// and gave the recovery back; a commit then could spend a lost Pi's.
		SignInAndShow();
		model.RendererExited();
		model.NavigationStarting(2, Root, ByPage);
		Commit(2, Root);
		view.BrowserGone = true;
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.BrowserExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed });
		Make();
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
		model.NavigationCompleted(2, unreachable: true);
		view.BrowserGone = true;
		Commit(1, "about:blank");
		var start = view.Replaced.Single();
		Assert.AreEqual(Loading(null, navigating: true, document: false), start.Machine.State, "the route anew");
		Assert.IsTrue(start.Machine.Recovered);
	}

	[TestMethod]
	public void ShowAnywayOrASignedOutAfterTheBrowserEndedIsItsEnd() => TestThread.Run(thread =>
	{
		// Astra, the recovery's review round 4: Show anyway showed a page gone with its browser and gave the recovery
		// back; a signedOut of it signed the window out.
		foreach (bool showAnyway in new[] { true, false })
		{
			Make();
			SignInAndShow();
			model.RendererExited();
			model.NavigationStarting(2, PiPage, ByPage);
			Commit(2, PiPage);
			// The first stay's timer, then the reload's.
			clock.Fire(PageTimes.App.SlowAfter);
			clock.Fire(PageTimes.App.SlowAfter);
			thread.Drain();
			Assert.IsTrue(model.State.OffersShowAnyway);
			view.BrowserGone = true;
			if (showAnyway) Assert.IsTrue(model.ShowAnyway(), "taken after the end, showing nothing");
			else model.Message(Pi.ToString(), SignedOut(view.Sequence));
			Assert.IsTrue(model.Machine.WebViewGone, "the end taken before WebView2's word");
			model.BrowserExited();
			Assert.IsTrue(
				model.State is WindowState.Fallback { Reason: FallbackReason.Crashed, Document: false },
				$"show anyway: {showAnyway}");
			Assert.IsTrue(model.Machine.WebViewGone, $"show anyway: {showAnyway}");
		}
	});

	[TestMethod]
	public void TheRouteIsTheAddressAsWebView2WroteIt()
	{
		// Astra, the recovery's review round 4: put through Uri, an escape of the page's could change.
		foreach (string written in new[] { "/w/%7Eme/%41?q=%7E%20x#f%7E", "/%5Fp4/notes" })
		{
			Make();
			SignInAndShow("https://pi-stand-in.example" + written);
			model.SignIn();
			Assert.AreEqual(written, model.Machine.Route, "the prefix too, as written: none of the app's own steps");
			Open(200);
			Assert.AreEqual("https://pi-stand-in.example" + written, view.Navigated[^1]);
			Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(2, view.Navigated[^1], ByPage), written);
		}
	}

	[TestMethod]
	public void ARefusedLoadOfTheRouteLosesThePiAndAgainAfterTheWaitIsTheFallback() => TestThread.Run(thread =>
	{
		SignInRefused(new InvalidOperationException("refused"));
		Assert.IsTrue(Waiting, "lost at once: no navigation may still commit");
		Assert.AreEqual(1, channel.Asked, "asked after the wait");
		view.LoadFailures.Enqueue(new InvalidOperationException("refused again"));
		Waited(thread);
		Open(200);
		Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.Unreachable, false), model.State);
		CollectionAssert.AreEqual(new[] { SignInDocument, SignInDocument }, view.Navigated);
		Assert.AreEqual(0, view.Ended.Count, "the app goes on");
		// Reload: the kept sign-in, then the route.
		model.SignIn();
		Open(300);
		CollectionAssert.AreEqual(new[] { SignInDocument, SignInDocument, SignInDocument, Root }, view.Navigated);
		Assert.AreEqual(0, channel.Links);
	});

	[TestMethod]
	public void TheEndOfThePagesProcessReloadsItInPlaceNeverASignIn()
	{
		SignInAndShow(RoutePage);
		model.RendererExited();
		Assert.AreEqual(1, view.Reloaded);
		CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated, "nothing loaded anew");
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
		Assert.IsTrue(model.Machine.Recovered);
		// Shown again: the next end reloads it again.
		model.NavigationStarting(2, RoutePage, ByPage);
		Commit(2, RoutePage);
		model.NavigationCompleted(2, unreachable: false);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		model.RendererExited();
		Assert.AreEqual(2, view.Reloaded);
		// Again before it was shown: the fallback, with no document for Show anyway; its Reload signs in with the kept
		// sign-in and loads the route.
		model.RendererExited();
		Assert.IsTrue(model.State is WindowState.Fallback { Reason: FallbackReason.Crashed, Document: false });
		Assert.IsFalse(model.State.OffersShowAnyway);
		Assert.AreEqual(2, view.Reloaded);
		Assert.AreEqual(1, channel.Asked);
		model.SignIn();
		Open(200);
		CollectionAssert.AreEqual(new[] { SignInDocument, Root, SignInDocument, RoutePage }, view.Navigated);
		Assert.AreEqual(0, channel.Links, "the kept sign-in");
	}

	[TestMethod]
	public void AnInPlaceReloadWebView2RefusesIsALoadRefusedOrTheBrowsersEnd()
	{
		// Astra, the recovery's review round 16: the reload's refusal was untested. The browser alive: a load refused
		// after a recovery, the fallback (unreachable); the browser found gone inside the call: its end, once.
		foreach (bool browserGone in new[] { false, true })
		{
			Make();
			SignInAndShow(RoutePage);
			view.ReloadFailure = new InvalidOperationException("refused");
			view.Refusing = () => view.BrowserGone = browserGone;
			model.RendererExited();
			Assert.AreEqual(0, view.Reloaded, $"browser gone: {browserGone}");
			Assert.AreEqual(1, channel.Asked, "no sign-in");
			Assert.AreEqual(0, view.Ended.Count);
			Assert.IsTrue(model.State is WindowState.Fallback
			{
				Reason: var reason,
			} && reason == (browserGone ? FallbackReason.Crashed : FallbackReason.Unreachable), $"{browserGone}");
			Assert.AreEqual(browserGone, model.Machine.WebViewGone);
		}
	}

	[TestMethod]
	public void AnEndOfThePagesProcessBeforeTheRoutesDocumentCommittedLoadsTheRoute()
	{
		// The address is still the sign-in's document, whose load the navigation decider cancels now, or an `about:`
		// page: the route the table knows loads (Astra, the recovery's review round 4: a root here passed too).
		foreach (string? there in new[] { null, "about:blank", "https://pi-stand-in.example/_pi-roam/sign-in/invite/x" })
		{
			Make();
			SignInAndShow(RoutePage);
			model.SignIn();
			Open(200);
			if (there is not null) Commit(2, there);
			model.RendererExited();
			Assert.AreEqual(0, view.Reloaded, there ?? "the sign-in's document");
			CollectionAssert.AreEqual(
				new[] { SignInDocument, Root, SignInDocument, RoutePage, RoutePage }, view.Navigated,
				there ?? "the sign-in's document");
			Assert.AreEqual(2, channel.Asked);
		}
	}

	[TestMethod]
	public void AnEndOfThePagesProcessSignedOutOrSigningInReloadsNothing()
	{
		SignInAndShow();
		model.Message(Pi.ToString(), SignedOut(view.Sequence));
		model.RendererExited();
		Assert.AreEqual(new WindowState.SignedOut(Pi), model.State);
		Assert.AreEqual(0, view.Reloaded);
		Assert.AreEqual(1, channel.Asked, "no sign-in until the person's");
		model.SignIn();
		model.RendererExited();
		Assert.AreEqual(new WindowState.Opening(Pi, false), model.State, "the sign-in goes on");
		Assert.AreEqual(0, view.Reloaded);
	}

	[TestMethod]
	public void ThePagesProcessEndingWhileTheSignInChecksFailsTheCheckAndTheWindowWaits() => TestThread.Run(thread =>
	{
		// Opus, sign-in review round 6: no navigation is under way while checking, and the script, which never answers
		// here, fails at the process's end (RendererCalls); the table waits for the Pi. The wait is long, so the drain
		// sees the window waiting, not asking again (Astra, round 7).
		view.Answer = _ => new TaskCompletionSource<string>().Task;
		model.Start();
		Open(100);
		model.RendererExited();
		thread.Drain();
		Assert.IsTrue(Waiting);
	});

	[TestMethod]
	public void NoScriptGoesToAPageProcessThatEndedUntilANewNavigationCommits() => TestThread.Run(thread =>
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
		Commit(100, SignInDocument);
		model.NavigationCompleted(100, unreachable: false);
		Assert.IsTrue(Waiting);
		Assert.AreEqual(0, view.Scripts.Count, "never made");
		Waited(thread);
		Open(200);
		CollectionAssert.AreEqual(new[] { PageSignIn.Check(Pi) }, view.Scripts);
		Assert.AreEqual(Loading(null, navigating: true, document: false), model.State);
	});

	[TestMethod]
	public void APageThatNeverSaysReadyOffersShowAnywayAfter8SecondsInLoadingNotBefore() => TestThread.Run(thread =>
	{
		var slow = PageTimes.App.SlowAfter;
		Make();
		SignInAndLoad();
		Assert.AreEqual(1, clock.Waiting(slow), "counting from the window's entering loading");
		Assert.IsNull(model.State.Trouble, "not before");
		clock.Fire(slow);
		thread.Drain();
		Assert.AreEqual(FallbackReason.NotReady, model.State.Trouble);
		Assert.IsFalse(model.State.OffersShowAnyway, "no document of the Pi yet");
		Commit(1, PiPage);
		Assert.IsTrue(model.State.OffersShowAnyway, "a new document there keeps it");
		Assert.AreEqual(0, clock.Waiting(slow), "and counts nothing anew");
		model.ShowAnyway();
		Assert.AreEqual(new WindowState.Shown(Pi, null), model.State);
		CollectionAssert.AreEqual(new[] { false }, view.Spoken, "the bridge silent");
	});

	[TestMethod]
	public void EachStayInLoadingCountsItsOwn8Seconds() => TestThread.Run(thread =>
	{
		// Astra, the recovery's review round 1: an earlier stay's timer, or none in a new web view, passed every test.
		var slow = PageTimes.App.SlowAfter;
		Make();
		SignInAndShow();
		model.Message(Pi.ToString(), PageHello);
		Assert.AreEqual(2, clock.Waiting(slow), "the first stay's, and the second's");
		clock.Fire(slow);
		thread.Drain();
		Assert.IsNull(model.State.Trouble, "the first stay's ended with it");
		clock.Fire(slow);
		thread.Drain();
		Assert.AreEqual(FallbackReason.NotReady, model.State.Trouble);
		// A new web view started in loading counts from its start, unless it was slow already.
		Make();
		SignInAndLoad();
		model.BrowserExited();
		Replace();
		Assert.AreEqual(0, clock.Waiting(slow), "the gone web view's went with it, and the next has not started");
		model.Start();
		Assert.AreEqual(1, clock.Waiting(slow));
		clock.Fire(slow);
		thread.Drain();
		Assert.AreEqual(FallbackReason.NotReady, model.State.Trouble);
		model.NavigationStarting(1, Root, ByPage);
		Commit(1, Root);
		model.Message(Pi.ToString(), Ready(view.Sequence));
		model.BrowserExited();
		Replace();
		model.Start();
		Assert.AreEqual(1, clock.Waiting(slow), "shown since: anew");
		Make();
		SignInAndLoad();
		clock.Fire(slow);
		thread.Drain();
		model.BrowserExited();
		Replace();
		model.Start();
		Assert.AreEqual(FallbackReason.NotReady, model.State.Trouble, "slow already");
		Assert.AreEqual(0, clock.Waiting(slow), "no count anew");
	});

	[TestMethod]
	public void TheSignInsDocumentStillLoadingAfter5SecondsIsStoppedAndTheWindowWaitsForThePi() =>
		TestThread.Run(thread =>
		{
			var open = PageTimes.App.OpenFor;
			Make();
			model.Start();
			model.NavigationStarting(100, SignInDocument, ByPage);
			clock.Fire(open);
			thread.Drain();
			Assert.AreEqual(1, view.Stopped);
			// WebView2 ends it, cancelled.
			model.NavigationCompleted(100, unreachable: false);
			Assert.IsTrue(Waiting);
			// Each load's own 5 s: a load that ended before them stops nothing later, neither in the next step, nor the
			// load after the wait for the Pi in the same sign-in (Opus, Astra, the recovery's review round 2), nor a later
			// sign-in's.
			Make();
			model.Start();
			model.NavigationStarting(100, SignInDocument, ByPage);
			model.NavigationCompleted(100, unreachable: true);
			Assert.IsTrue(Waiting);
			clock.Fire(PageTimes.App.AskAgain);
			thread.Drain();
			Assert.AreEqual(new WindowState.Opening(Pi, false), model.State, "the load after the wait");
			clock.Fire(open);
			thread.Drain();
			Assert.AreEqual(0, view.Stopped, "the first load's");
			Open(200);
			model.SignIn();
			clock.Fire(open);
			thread.Drain();
			Assert.AreEqual(0, view.Stopped, "the second load's");
			clock.Fire(open);
			thread.Drain();
			Assert.AreEqual(1, view.Stopped, "the later sign-in's");
			// The sign-in's document ending inside the stop, then the stop refused: the route's load, begun inside it,
			// stands (Astra, the recovery's review round 12).
			Make();
			model.Start();
			model.NavigationStarting(100, SignInDocument, ByPage);
			model.ContentLoading(100, errorPage: false, SignInDocument);
			model.Measured();
			view.StopFailure = new InvalidOperationException("refused");
			view.Stopping = () => model.NavigationCompleted(100, unreachable: false);
			clock.Fire(open);
			thread.Drain();
			CollectionAssert.AreEqual(new[] { SignInDocument, Root }, view.Navigated);
			Assert.AreEqual(Loading(null, navigating: true, document: false), model.State, "the route's load stands");
			// WebView2 refusing the stop: as a load refused; the browser gone, its end.
			foreach (bool browserGone in new[] { false, true })
			{
				Make();
				model.Start();
				view.StopFailure = new InvalidOperationException("refused");
				view.BrowserGone = browserGone;
				clock.Fire(open);
				thread.Drain();
				Assert.AreEqual(!browserGone, Waiting, $"browser gone: {browserGone}");
				Assert.AreEqual(browserGone ? 1 : 0, view.Replaced.Count, $"browser gone: {browserGone}");
				Assert.AreEqual(0, view.Ended.Count);
			}
		});

	[TestMethod]
	public void ASignInsDocumentCommittedLateIsNoPageToShow() => TestThread.Run(thread =>
	{
		// Astra, the recovery's review round 7: WebView2 refused the stop of the second load of the sign-in's document,
		// the fallback came, and that document's late commit offered Show anyway over it.
		var open = PageTimes.App.OpenFor;
		model.Start();
		model.NavigationStarting(100, SignInDocument, ByPage);
		model.NavigationCompleted(100, unreachable: true);
		Waited(thread);
		model.NavigationStarting(101, SignInDocument, ByPage);
		view.StopFailure = new InvalidOperationException("refused");
		clock.Fire(open);
		clock.Fire(open);
		thread.Drain();
		Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.Unreachable, false), model.State);
		Commit(101, SignInDocument);
		Assert.IsFalse(model.State.OffersShowAnyway);
		model.NavigationStarting(102, PiPage, ByPage);
		Commit(102, PiPage);
		Assert.IsTrue(model.State.OffersShowAnyway, "a page of the Pi");
	});

	[TestMethod]
	public void TheAppsTimesAreASecondFiveSecondsAndEightSeconds()
	{
		// Astra, the recovery's review round 2: the clock tests fire whatever the app's times are.
		Assert.AreEqual(TimeSpan.FromSeconds(1), PageTimes.App.AskAgain);
		Assert.AreEqual(TimeSpan.FromSeconds(5), PageTimes.App.OpenFor);
		Assert.AreEqual(TimeSpan.FromSeconds(8), PageTimes.App.SlowAfter);
		Assert.AreSame(TimeProvider.System, PageTimes.App.Clock);
	}

	[TestMethod]
	public void ASignInsNavigationEndedByTheBrowsersEndIsOneRecoveryInEitherOrder()
	{
		// Astra, the recovery's review round 2: the sign-in's document's end without a document was a lost Pi, and the
		// browser's end after it the fallback.
		foreach (bool endFirst in new[] { true, false })
		{
			Make();
			model.Start();
			model.NavigationStarting(100, SignInDocument, ByPage);
			view.BrowserGone = true;
			if (!endFirst) model.BrowserExited();
			model.NavigationCompleted(100, unreachable: false);
			model.RendererExited();
			model.BrowserExited();
			var start = view.Replaced.Single();
			Assert.AreEqual(new WindowMachine(new WindowState.Connecting(), true, null), start.Machine, $"{endFirst}");
			CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Ask() }, start.Effects.ToArray());
		}
	}

	[TestMethod]
	public void AScriptsFailureFromBeforeASignInCountsForNothingAfterIt()
	{
		// Astra, the recovery's review round 2: a change in flight at Reload failed once the sign-in had reached the
		// fallback, which trusts the Pi, and a hello went into the sign-in's document.
		SignInAndShow();
		long before = Change();
		view.Answer = _ => Task.FromResult("refused");
		model.SignIn();
		Open(200);
		Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.SignInRefused, false), model.State);
		int hellos = view.Hellos.Count;
		Fail(before);
		Assert.AreEqual(hellos, view.Hellos.Count);
	}

	[TestMethod]
	public void AFailedScriptForADocumentACommitOrASignInReplacedIsDropped() => TestThread.Run(thread =>
	{
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		long sentTo = Change();
		model.NavigationStarting(2, PiPage, ByPage);
		model.ContentLoading(2, errorPage: false, PiPage);
		int hellos = view.Hellos.Count;
		Fail(sentTo);
		// A sign-in since: a script sent before it is the document before's (Astra, review round 2).
		sentTo = Change();
		model.SignIn();
		Fail(sentTo);
		thread.Drain();
		Assert.AreEqual(hellos, view.Hellos.Count, "nothing asked");
		Assert.AreEqual(2, channel.Asked, "the person's sign-in only");
		Assert.AreEqual(0, view.Replaced.Count);
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void AFailedScriptIsAnsweredWithOneFreshHelloAndNeverSignsIn() => TestThread.Run(thread =>
	{
		// The owner, round 7 of the migration's review: a script's failure signed in again, and each round found another
		// order in which that navigated away from a page that was fine; a fresh hello carries everything a script
		// carries (ERNDL-1185, D1).
		SignInAndShow();
		Fail(Change());
		Assert.AreEqual(2, view.Hellos.Count, "a fresh hello");
		Assert.IsInstanceOfType<WindowState.Shown>(model.State, "still shown");
		// Its own failure ends the asking, also for what fails after it: no loop, still shown.
		Fail(view.Sequence);
		Fail(Change());
		thread.Drain();
		Assert.AreEqual(2, view.Hellos.Count);
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// A later hello that ran (the page's own: its bridge started again) ends it: a failure since gets its fresh
		// hello.
		model.Message(Pi.ToString(), PageHello);
		Deliver();
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Fail(Change());
		Assert.AreEqual(4, view.Hellos.Count);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.AreEqual(0, view.Ended.Count);
	});

	[TestMethod]
	public void ACoveredPageWhoseFreshHelloFailsTooIsTheFallbackWhoseShowAnywayShowsItWithoutTheBridge()
	{
		// The commit's own hello failing gets the fresh one (Astra, the fixes' reviews: it was taken for one sent during
		// the navigation, and its failure got a free retry); that one failing too, the fallback.
		SignInAndLoad();
		Commit(1, PiPage);
		Fail(view.Sequence);
		Assert.AreEqual(2, view.Hellos.Count, "asked again once");
		Fail(view.Sequence);
		Assert.AreEqual(new WindowState.Fallback(Pi, FallbackReason.NotReady, true), model.State);
		Assert.AreEqual(2, view.Hellos.Count);
		Assert.AreEqual(1, channel.Asked, "no sign-in");
		Assert.IsTrue(model.State.OffersShowAnyway);
		// Show anyway: shown, the bridge silent until the page's next hello.
		model.ShowAnyway();
		Assert.AreEqual(new WindowState.Shown(Pi, null), model.State);
		CollectionAssert.AreEqual(new[] { false }, view.Spoken);
		Assert.IsNull(view.TakeNumber(), "nothing sent");
		model.Message(Pi.ToString(), PageHello);
		CollectionAssert.AreEqual(new[] { false, true }, view.Spoken);
		Assert.AreEqual(3, view.Hellos.Count, "its hello answered");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.AreEqual(Shown(view.Sequence), model.State);
	}

	[TestMethod]
	public void AFailureCountsOnlyForAScriptSentSinceTheLatestHelloAndOnlyTheLatestHelloIsDelivered()
	{
		// A change failed while a hello went out after it (Astra, review of the migration, round 7: an older values'
		// failure reloaded the page): that hello carried its values.
		SignInAndShow();
		long older = Change();
		model.Message(Pi.ToString(), PageHello);
		int hellos = view.Hellos.Count;
		Fail(older);
		Assert.AreEqual(hellos, view.Hellos.Count);
		// The hello's own failure counts.
		long hello = view.Sequence;
		Fail(hello);
		Assert.AreEqual(hellos + 1, view.Hellos.Count, "the fresh hello");
		// The hello before delivered ends nothing: the fresh one's failure, or a change's since, is the fallback.
		model.Delivered(hello);
		Fail(Change());
		Assert.IsInstanceOfType<WindowState.Fallback>(model.State);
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
		// document left it covered. Here each abort hits the hello sent for the one before, which the page got.
		SignInAndLoad();
		model.ContentLoading(1, errorPage: false, PiPage);
		model.NavigationCompleted(1, unreachable: false);
		foreach (ulong download in new ulong[] { 2, 3 })
		{
			// Sent before the navigation started, heard while it is under way: nothing sent now, it would be aborted too.
			model.NavigationStarting(download, PiPage, ByPage);
			int hellos = view.Hellos.Count;
			Fail(view.Sequence);
			Assert.AreEqual(hellos, view.Hellos.Count);
			model.NavigationCompleted(download, unreachable: false);
			Deliver();
		}
		Assert.AreEqual(3, view.Hellos.Count, "asked again after each");
		model.Message(Pi.ToString(), Ready(view.Sequence));
		Assert.IsInstanceOfType<WindowState.Shown>(model.State);
		// Shown: each aborted change is asked again, and a change failing for the document still gets its hello.
		foreach (ulong download in new ulong[] { 4, 5 })
		{
			model.NavigationStarting(download, PiPage, ByPage);
			Fail(Change());
			model.NavigationCompleted(download, unreachable: false);
			Deliver();
			model.Message(Pi.ToString(), Ready(view.Sequence));
		}
		Assert.AreEqual(5, view.Hellos.Count);
		Fail(Change());
		Assert.AreEqual(6, view.Hellos.Count, "the retry");
		Deliver();
		model.Message(Pi.ToString(), Ready(view.Sequence));
		// A failure heard only after the navigation that aborted it ended is asked again at once.
		model.NavigationStarting(6, PiPage, ByPage);
		long aborted = Change();
		model.NavigationCompleted(6, unreachable: false);
		Fail(aborted);
		Assert.AreEqual(7, view.Hellos.Count);
		Assert.AreEqual(1, channel.Asked);
	}

	[TestMethod]
	public void AScriptANavigationAbortedIsAskedAgainOnlyOnceNoneIsUnderWay()
	{
		// A replaced navigation's end: the latest is still under way, and would abort the hello too.
		SignInAndShow();
		model.NavigationStarting(2, PiPage, ByPage);
		Fail(Change());
		model.NavigationStarting(3, PiPage, ByPage);
		int hellos = view.Hellos.Count;
		model.NavigationCompleted(2, unreachable: false);
		Assert.AreEqual(hellos, view.Hellos.Count, "nothing while the latest is under way");
		model.NavigationCompleted(3, unreachable: false);
		Assert.AreEqual(hellos + 1, view.Hellos.Count, "asked once none is");
	}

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
		// still the latest: its failure as if the Pi were gone, with no document, loses the Pi once 1 ended too (Astra,
		// the fix review of round 10: the test no longer told a redirect taken for a new navigation).
		SignInAndLoad();
		model.NavigationStarting(2, PiPage, ByPage);
		var redirect = new NavigationCause(UserInitiated: false, Redirected: true);
		Assert.AreEqual(new Navigation.Allow(), model.NavigationStarting(1, Root + "elsewhere", redirect));
		model.NavigationCompleted(2, unreachable: true);
		Assert.IsFalse(Waiting, "1 may still commit");
		model.NavigationCompleted(1, unreachable: false);
		Assert.IsTrue(Waiting, "2, the latest, failed: the Pi lost");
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
