// The window's model of its page: what one web view hears, without WebView2 (`Pi/PageHost.cs` is the web view and tells
// this model every event), taken through the window's state machine (WindowState.cs) and the navigation ids
// (NavigationIds.cs), and what the web view does next (`IPageView`). It lives and dies with its web view: once closed
// (the window closed, or WebView2's browser process ended) it changes nothing more, its late events are dropped and its
// unfinished work ends quietly.
//
// It signs in: it asks the channel (`IPiChannel`) for the Pi's address and an owner link (again every second while no
// Pi answers: the app never starts one) and loads the link once the window has its safe areas, which the app's `hello`
// carries. It speaks the host bridge (ERNDL-1474): after each commit and to each page `hello` in the app's version it
// sends its own `hello` with a new number, and the window shows the document once it said `ready` with that number or a
// later one; it follows the page's appearance, hands its answers about the pointer to the web view and reports a
// message that does not fit. When the page's process ends or the Pi goes away it signs in again with a fresh owner link
// (the one before is used up); a Pi gone again before a page was shown is asked for after a second, as one that does
// not answer. One sign-in at a time. It decides where the page may go (PageNavigation) and carries out nothing itself:
// the web view does what it returns.
//
// A call into the web view that fails is decided by state, never by time, and heard on a later turn than the call that
// sent it: a closed model drops it; one whose browser process ended is retired (the window makes a new web view:
// WebView2 may report the failure before or after `ProcessFailed`, and either order retires it once). Any other
// script's failure goes to the retries' state machine (RetryState.cs), which gives the page again what it missed with a
// fresh `hello` and never signs in. A load WebView2 refuses signs in again, unless a document of the Pi loaded
// meanwhile. Each recovery that signs in or replaces the web view is made once until a page is on screen again, in this
// web view and the ones that replace it (RecoveryBudget); needed again, the app ends (`IPageView.EndApp`): no loop of
// sign-ins or web views.
namespace Pi.Core;

/// <summary>What the window's model asks of its web view (WebView2 in the app, a stand-in in the tests).</summary>
public interface IPageView
{
	/// <summary>Whether WebView2's browser process ended, read from the process itself.</summary>
	bool BrowserGone { get; }

	/// <summary>The window shows <paramref name="state"/> (the cover in every state but shown).</summary>
	void Show(WindowState state);

	/// <summary>
	/// The bridge gives the values to documents on <paramref name="origin"/> only; to none while signed out.
	/// </summary>
	void Trust(Uri? origin);

	/// <summary>
	/// Takes the next number of the values, for the <c>hello</c> sent next (<see cref="SendHello"/>); none before any
	/// values or while signed out.
	/// </summary>
	long? TakeNumber();

	/// <summary>
	/// The number taken last, for a <c>hello</c> or for a change of the values the bridge sent itself: a failed script
	/// with an older one was superseded, if not a <c>hello</c>.
	/// </summary>
	long LatestNumber { get; }

	/// <summary>
	/// Sends the document there the app's <c>hello</c>: the current values with <paramref name="number"/>
	/// (<see cref="TakeNumber"/>, taken in this turn). A failure of the script reaches
	/// <see cref="PageModel.ScriptFailed"/> on a later turn, never inside this call (ScriptFailure).
	/// </summary>
	void SendHello(long number);

	/// <summary>Gives the page the pointer again with a new number; its answers before count no more.</summary>
	void GiveAgain();

	/// <summary>The page answered about the pointer with <paramref name="answer"/>.</summary>
	void Answered(PageMessage.Pointer answer);

	/// <summary>The page's light or dark preference is <paramref name="preference"/>: the window follows it.</summary>
	void Follow(Appearance preference);

	/// <summary>The page sent a message the bridge names that does not fit, <paramref name="why"/>: logged.</summary>
	void Report(string why);

	/// <summary>
	/// Loads the address <paramref name="link"/> in the web view, as given: its escapes (an owner link's token may hold
	/// some) are the server's to read.
	/// </summary>
	void Navigate(string link);

	/// <summary>This web view's browser process ended: the window makes another.</summary>
	void Gone();

	/// <summary>
	/// The app cannot go on: it ends with <paramref name="error"/>, logged, at once (never thrown into a WebView2 event
	/// handler, which takes a throw as an error code and goes on).
	/// </summary>
	void EndApp(Exception error);
}

/// <summary>
/// A stamp of a script the bridge sent, taken when WebView2 was called for it and again when it failed: the number of
/// the values it carries (<paramref name="Number"/>, a <c>hello</c>'s or a change's), how many navigations had started
/// (<paramref name="Navigations"/>) and whether one was under way (<paramref name="Navigating"/>). From the call's,
/// its failure tells a script a later one superseded; from both (the failure's <c>Navigations</c> only), one a
/// navigation aborted from one that failed for the document there (RetryState).
/// </summary>
public readonly record struct ScriptStamp(long Number, int Navigations, bool Navigating);

/// <summary>The window's model of the page in one web view.</summary>
/// <param name="channel">The channel to the Pi.</param>
/// <param name="view">The web view.</param>
/// <param name="budget">The window's recoveries, shared with the models of the web views before and after this
/// one.</param>
/// <param name="askAgain">How long the model waits before it asks the channel again while no Pi answers.</param>
public sealed class PageModel(IPiChannel channel, IPageView view, RecoveryBudget budget, TimeSpan askAgain)
{
	readonly CancellationTokenSource closed = new();
	readonly NavigationIds navigations = new();
	/// <summary>Whether the window has its safe areas: the owner link loads only then.</summary>
	bool measured;
	/// <summary>The sign-in under way, or the last one.</summary>
	Task signingIn = Task.CompletedTask;

	/// <summary>How many navigations of the top-level document started in this web view.</summary>
	int navigationsStarted;

	/// <summary>The number of the latest <c>hello</c> the model sent (0: none yet).</summary>
	long lastHello;

	/// <summary>
	/// The highest number the page said <c>ready</c> to, never above the number taken last then: it has those values,
	/// and a script's failure heard later for those or older ones is moot. Numbers only grow, so a new <c>hello</c> is
	/// above it, and a document before (its numbers older than the next one's <c>hello</c>) never covers a script of the
	/// document there.
	/// </summary>
	long answered;

	/// <summary>Where the window is in giving the page again what failed scripts did not.</summary>
	RetryState retry = new RetryState.Clear();

	/// <summary>
	/// Why WebView2 refused this sign-in's owner link, while signing in again for it is pending: until a document of the
	/// Pi loaded (Handle), the next sign-in started, or no navigation is under way and it signs in (Recover).
	/// </summary>
	Exception? refused;

	/// <summary>What the window shows: changed only through <see cref="Handle"/>.</summary>
	public WindowState State { get; private set; } = new WindowState.SigningIn();

	/// <summary>Whether the model is closed: nothing it still hears or does changes the window.</summary>
	public bool Closed => closed.IsCancellationRequested;

	/// <summary>
	/// The script with the values numbered <paramref name="number"/> as the model is now: stamped by the bridge when
	/// WebView2 is called for it and when it failed (PageHost hands both back with the failure).
	/// </summary>
	public ScriptStamp Stamp(long number) => new(number, navigationsStarted, Navigating);

	/// <summary>
	/// Whether a handshake with the document there stands: shown, or a document of the Pi asked with a <c>hello</c>
	/// whose <c>ready</c> counts.
	/// </summary>
	bool Handshaking => State is WindowState.Shown or WindowState.Loading { Document: true, Asked: not null };

	/// <summary>Whether a navigation away from the document there is under way.</summary>
	bool Navigating =>
		State is WindowState.Loading { Navigation: NavigationState.UnderWay } or WindowState.Shown { Navigating: true };

	/// <summary>The web view is ready: the first sign-in starts.</summary>
	public void Start() => SignIn();

	/// <summary>The window has its safe areas (the first time loads the owner link if it waited for them).</summary>
	public void Measured()
	{
		if (Closed || measured) return;
		measured = true;
		Handle(new WindowEvent.Measured());
	}

	/// <summary>
	/// What the window does with the navigation <paramref name="id"/> of the top-level document to
	/// <paramref name="uri"/>, which <paramref name="cause"/> started (PageNavigation); one it loads is the latest,
	/// unless it is a redirect: WebView2 raises one with the navigation's own id, and a navigation replaced before must
	/// not become the latest again.
	/// </summary>
	public Navigation NavigationStarting(ulong id, string uri, NavigationCause cause)
	{
		if (Closed) return new Navigation.Cancel();
		var decision = PageNavigation.Decide(uri, cause, State.TrustedOrigin);
		if (decision is not Navigation.Allow || cause.Redirected) return decision;
		navigations.Started(id);
		navigationsStarted++;
		Handle(new WindowEvent.NavigationStarted());
		return decision;
	}

	/// <summary>
	/// What the window does with a link for a new window to <paramref name="uri"/>; <paramref name="userInitiated"/>: a
	/// person's gesture opened it (PageNavigation).
	/// </summary>
	public Navigation NewWindow(string uri, bool userInitiated) =>
		Closed ? new Navigation.Cancel() : PageNavigation.DecideNewWindow(uri, userInitiated);

	/// <summary>
	/// The navigation <paramref name="id"/> committed a new document at <paramref name="uri"/> (WebView2's error page if
	/// <paramref name="errorPage"/>): it is covered and asked with the app's <c>hello</c>, and shown once it said ready
	/// with that number or a later one (kept while the latest navigation is under way). The last navigation that could
	/// still commit having committed, the window may sign in again for a Pi gone or a refused load.
	/// </summary>
	public void ContentLoading(ulong id, bool errorPage, string uri)
	{
		if (Closed) return;
		// A document of the Pi: on its origin, and no error page (WebView2's never says ready, nor does an `about:` page,
		// which the window lets load).
		bool piDocument = !errorPage && PiOrigin.Contains(uri, State.TrustedOrigin);
		navigations.Committed(id);
		Handle(new WindowEvent.Committed(piDocument, navigations.IsLatest(id)));
		// The last navigation that could still commit did, with no document of the Pi (an `about:` page) after the latest
		// had failed: the recoveries decide now, not at its end, which may come late.
		if (!SignInIfLostThePi()) Recover();
	}

	/// <summary>
	/// The navigation <paramref name="id"/> ended; <paramref name="unreachable"/>: it failed as if the Pi were gone (not
	/// a load the page or the app cancelled, not an HTTP error).
	/// </summary>
	public void NavigationCompleted(ulong id, bool unreachable)
	{
		if (Closed) return;
		bool latest = navigations.IsLatest(id);
		navigations.Ended(id);
		// Also for a replaced navigation: it may be the one that committed the document there.
		if (unreachable) navigations.Failed(id);
		// Also after a commit of the latest navigation, which already ended the wait (then nothing changes); after an
		// error page's or a replaced navigation's commit, which left the navigation under way, the latest navigation's
		// end ends it; and for a navigation within the document, which commits nothing.
		Handle(new WindowEvent.NavigationEnded(!latest));
		if (SignInIfLostThePi()) return;
		// The document a navigation aborted a script of stays once none is under way: it is given what it is owed now (a
		// commit's own `hello` would have carried it).
		Take(new RetryEvent.NavigationEnded());
		Recover();
	}

	/// <summary>
	/// Signs in again if the window lost its Pi (<see cref="WindowStates.LostThePi"/>), after a navigation's commit or
	/// end; whether it did. Gone again before a page was shown, the channel is asked after the wait for a Pi that does
	/// not answer, not at once, so a Pi whose page cannot be reached does not cost an owner link per load.
	/// </summary>
	bool SignInIfLostThePi()
	{
		if (!WindowStates.LostThePi(State, navigations)) return false;
		SignIn(budget.Spend(new Recovery.PiGone()) ? TimeSpan.Zero : askAgain);
		return true;
	}

	/// <summary>
	/// A message the top-level document at <paramref name="source"/> posted as <paramref name="json"/>: taken from the
	/// Pi's origin only, and as the bridge has it (PageReading).
	/// </summary>
	public void Message(string source, string json)
	{
		if (Closed) return;
		switch (PageReading.Admit(source, json, State.TrustedOrigin))
		{
			case PageReading.Take { Message: PageMessage.Hello hello }:
				view.Follow(hello.Appearance);
				Handle(new WindowEvent.Hello());
				break;
			case PageReading.Take { Message: PageMessage.Ready ready }:
				// Never above what was sent: a page's number for values it never got would cover a later document's.
				answered = Math.Max(answered, Math.Min(ready.Sequence, view.LatestNumber));
				Handle(new WindowEvent.Ready(ready.Sequence));
				Take(new RetryEvent.Ready());
				break;
			case PageReading.Take { Message: PageMessage.AppearanceChanged changed }:
				view.Follow(changed.Preference);
				break;
			case PageReading.Take { Message: PageMessage.Bye }:
				Handle(new WindowEvent.Bye());
				break;
			case PageReading.Take { Message: PageMessage.Pointer answer }:
				view.Answered(answer);
				break;
			case PageReading.Foreign:
				Handle(new WindowEvent.ForeignHello());
				break;
			case PageReading.Report report:
				view.Report(report.Why);
				break;
			default:
				// A route (a capability the app does not speak), or a message ignored quietly.
				break;
		}
	}

	/// <summary>
	/// The page's process ended: the window signs in again with a fresh owner link; again before a page came on screen
	/// since, the app ends.
	/// </summary>
	public void RendererExited()
	{
		if (Closed) return;
		if (!budget.Spend(new Recovery.PageProcessEnded()))
		{
			End(new AppEndException("the page's process ended again before a page was shown"));
			return;
		}
		SignIn();
	}

	/// <summary>WebView2's browser process ended: this model is retired and the window makes a new web view.</summary>
	public void BrowserExited() => Retire();

	/// <summary>
	/// A script failed, stamped (<see cref="Stamp"/>) when WebView2 was called (<paramref name="called"/>) and when it
	/// failed (<paramref name="failed"/>): a browser gone retires the model; anything else goes to the retries
	/// (RetryState), aborted if a navigation was under way at the call or started before the failure.
	/// </summary>
	public void ScriptFailed(ScriptStamp called, ScriptStamp failed)
	{
		if (Closed) return;
		if (view.BrowserGone)
		{
			Retire();
			return;
		}
		Take(new RetryEvent.Failed(called.Number, called.Navigating || failed.Navigations != called.Navigations));
	}

	/// <summary>
	/// Takes <paramref name="event"/> through the retries' state machine and sends the page what it asks for: a plain
	/// <c>hello</c>, or the retry, whose number it is told.
	/// </summary>
	void Take(RetryEvent @event)
	{
		(retry, var ask) = RetryStates.Next(retry, @event, Now);
		switch (ask)
		{
			case RetryAsk.Replace:
				SendHello();
				break;
			case RetryAsk.Retry when view.TakeNumber() is { } number:
				Say(number);
				retry = RetryStates.Next(retry, new RetryEvent.RetrySent(number), Now).State;
				break;
		}
	}

	/// <summary>What the page is now, as the retries need it.</summary>
	PageNow Now => new(Handshaking, Navigating, lastHello, view.LatestNumber, answered);

	/// <summary>
	/// Sends the document there the app's <c>hello</c> with a new number; nothing without values or a Pi trusted. It
	/// carries everything a failed script carried (RetryState).
	/// </summary>
	void SendHello()
	{
		if (view.TakeNumber() is not { } number) return;
		Say(number);
		Take(new RetryEvent.HelloSent());
	}

	/// <summary>Sends the <c>hello</c> numbered <paramref name="number"/> and tells the state machine.</summary>
	void Say(long number)
	{
		lastHello = number;
		view.SendHello(number);
		Handle(new WindowEvent.Said(number));
	}

	/// <summary>
	/// The owner link's load was refused (<paramref name="error"/>): a browser gone retires the model; anything else
	/// signs in again (Recover), from the next turn and once the sign-in under way (whose load it was) is done.
	/// </summary>
	void LoadRefused(Exception error)
	{
		if (view.BrowserGone)
		{
			Retire();
			return;
		}
		refused = error;
		Handle(new WindowEvent.LoadRefused());
		Watch(RecoverAsync());
	}

	async Task RecoverAsync()
	{
		await Task.Yield();
		await signingIn;
		Recover();
	}

	/// <summary>
	/// Signs in again for a refused load still pending, once the sign-in under way is done and no navigation is under
	/// way or may still commit (a replaced one): the last commit or end decides (a document of the Pi drops it: Handle).
	/// It spends the window's budget (RecoveryBudget): needed again before a page was shown, the app ends instead.
	/// </summary>
	void Recover()
	{
		if (Closed || refused is not { } error || !signingIn.IsCompleted || Navigating || navigations.Pending) return;
		refused = null;
		if (!budget.Spend(new Recovery.LoadRefused()))
		{
			End(error);
			return;
		}
		SignIn();
	}

	/// <summary>
	/// Runs <paramref name="task"/>, which nobody awaits, to its end; a failure ends the app (Unawaited).
	/// </summary>
	void Watch(Task task) => Unawaited.Run(task, End);

	/// <summary>The app ends with <paramref name="error"/>; this model does nothing more meanwhile.</summary>
	void End(Exception error)
	{
		closed.Cancel();
		view.EndApp(error);
	}

	/// <summary>Closes the model: nothing it still does or hears changes the window from now on.</summary>
	public void Close() => closed.Cancel();

	/// <summary>
	/// Retired at once because the browser process ended, so the work it still has under way ends quietly; the window
	/// replaces the web view, or, when a web view's browser ended before a page was shown since, the app ends.
	/// </summary>
	void Retire()
	{
		if (Closed) return;
		if (!budget.Spend(new Recovery.BrowserEnded()))
		{
			End(new AppEndException("a web view's browser ended again before a page was shown"));
			return;
		}
		closed.Cancel();
		view.Gone();
	}

	/// <summary>
	/// Takes <paramref name="event"/> through the window's state machine, tells the window, and does the effects.
	/// </summary>
	void Handle(WindowEvent @event)
	{
		var (next, effects) = WindowStates.Next(State, @event);
		// An event that leaves a page shown is no new page.
		if (next is WindowState.Shown && State is not WindowState.Shown) budget.PageShown();
		State = next;
		if (State is WindowState.Shown) navigations.DocumentShown();
		// A document of the Pi loaded, its navigation over: the window has a page to show, and a refused load's sign-in
		// again is not needed any more.
		if (State is WindowState.Shown or WindowState.Loading { Document: true, Navigation: NavigationState.None })
			refused = null;
		view.Show(State);
		foreach (var effect in effects)
		{
			switch (effect)
			{
				case WindowEffect.Load load:
					Load(load.Link);
					break;
				case WindowEffect.Hello:
					SendHello();
					break;
				case WindowEffect.GiveAgain:
					view.GiveAgain();
					break;
			}
		}
	}

	/// <summary>Loads the owner link <paramref name="link"/>; a load WebView2 refuses signs in again.</summary>
	void Load(Uri link)
	{
		try
		{
			// AbsoluteUri keeps the link's escapes; Uri.ToString() is its display form, which undoes some (measured on
			// .NET 10: `%20` becomes a space; `%2B`, `%3D` and `%26` stay).
			view.Navigate(link.AbsoluteUri);
		}
		catch (Exception error)
		{
			// WebView2 refuses at once once its browser ended, maybe before it said so.
			LoadRefused(error);
		}
	}

	/// <summary>
	/// Signs in at once, unless a sign-in is under way (a crash and a failed load may both ask for one).
	/// </summary>
	void SignIn() => SignIn(TimeSpan.Zero);

	/// <summary>
	/// Signs in, the channel asked after <paramref name="first"/>, unless a sign-in is under way.
	/// </summary>
	void SignIn(TimeSpan first)
	{
		if (!signingIn.IsCompleted) return;
		signingIn = SignInAsync(first);
		Watch(signingIn);
	}

	async Task SignInAsync(TimeSpan first)
	{
		refused = null;
		navigations.Forget();
		view.Trust(null);
		Handle(new WindowEvent.SignInStarted());
		PiConnection found;
		var wait = first;
		while (true)
		{
			if (wait > TimeSpan.Zero && !await WaitedForPiAsync(wait)) return;
			try
			{
				found = await channel.ConnectAsync(closed.Token);
				break;
			}
			catch (OperationCanceledException) when (Closed)
			{
				return;
			}
			catch (Exception)
			{
				// No Pi answers yet (a trust boundary: whatever the channel met, its own timeout among it); ask again.
				if (Closed) return;
				wait = askAgain;
			}
		}
		// Closed while the channel answered.
		if (Closed) return;
		view.Trust(found.Origin);
		// What the web view did while the channel answered (an `about:` page) is no navigation of this sign-in.
		navigations.Forget();
		Handle(new WindowEvent.SignedIn(found.Origin, found.OwnerLink, measured));
	}

	/// <summary>
	/// The window waits for a Pi for <paramref name="time"/> before the channel is asked again: false once the model
	/// closed meanwhile.
	/// </summary>
	async Task<bool> WaitedForPiAsync(TimeSpan time)
	{
		Handle(new WindowEvent.NoPi());
		try
		{
			await Task.Delay(time, closed.Token);
			return true;
		}
		catch (OperationCanceledException)
		{
			return false;
		}
	}
}
