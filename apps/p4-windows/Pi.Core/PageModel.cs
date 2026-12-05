// The window's model of its page: what one web view hears, without WebView2 (`Pi/PageHost.cs` is the web view and tells
// this model every event), taken through the window's state machine (WindowState.cs), and what the web view does next
// (`IPageView`). It lives and dies with its web view: once closed (the window closed, or WebView2's browser process
// ended) it changes nothing more, its late events are dropped and its unfinished work ends quietly.
//
// Everything that changes what the window shows is an event of the state machine, and everything the machine asks for
// is an effect this model runs (`Run`): asking the channel (`IPiChannel`) for the Pi's origin, the wait for a Pi, the
// loads, the sign-in's scripts (PageSignIn), the app's `hello`. An effect that takes time brings its result back as an
// event, dropped once the model closed or a sign-in started since (each counts only in the sign-in that ran it). What
// this app derives from WebView2 for the table stays here: the navigation ids (NavigationIds.cs) give each commit and
// end whether no navigation may still commit, and the cut-off of the document there. The model speaks the host bridge
// (ERNDL-1474) through the view, trusting the Pi the state names (`WindowState.TrustedOrigin`): after each commit and
// to each page `hello` in the app's version it sends its own `hello` with a new number, and the window shows the
// document once it said `ready` with that number or a later one; it follows the page's appearance, hands its answers
// about the pointer to the web view and reports a message that does not fit. It decides where the page may go
// (PageNavigation) and carries out nothing itself: the web view does what it returns.
//
// A bridge script that fails is decided by state, never by time, and heard on a later turn than the call that sent it
// (a refused load is heard at once; the sign-in again for it waits for the next turn): a closed model drops it; one
// whose browser process ended is retired (the window makes a new web view: WebView2 may report the failure before or
// after `ProcessFailed`, and either order retires it once). Any other failure of the bridge's scripts goes to the
// retries' state machine (RetryState.cs), which gives the page again what it missed with a fresh `hello` and never
// signs in; a sign-in's script that fails is the table's result (a check or a redemption failed: the Pi is waited for;
// a page's check: nothing). A load of the Pi's root WebView2 refuses signs in again, unless a document of the Pi loaded
// meanwhile; a refused load of the sign-in's document waits for the Pi (the table). When the page's process ends or the
// Pi goes away it signs in again (a sign-in under way goes on: the process's end fails its step, RendererCalls); a Pi
// gone again before a page was shown is asked for after a second, as one that does not answer. Each recovery that signs
// in or replaces the web view is made once until a page is on screen again, in this web view and the ones that replace
// it (RecoveryBudget); needed again, the app ends (`IPageView.EndApp`): no loop of sign-ins or web views.
namespace Pi.Core;

/// <summary>What the window's model asks of its web view (WebView2 in the app, a stand-in in the tests).</summary>
public interface IPageView
{
	/// <summary>Whether WebView2's browser process ended, read from the process itself.</summary>
	bool BrowserGone { get; }

	/// <summary>The window shows <paramref name="state"/> (the cover in every state but shown).</summary>
	void Show(WindowState state);

	/// <summary>
	/// The bridge gives the values to documents on <paramref name="origin"/> only; to none while not signed in.
	/// </summary>
	void Trust(Uri? origin);

	/// <summary>
	/// The number taken last, for a <c>hello</c> or for a change of the values the bridge sent itself: a failed script
	/// with an older one was superseded, if not a <c>hello</c>.
	/// </summary>
	long LatestNumber { get; }

	/// <summary>
	/// Sends the document there the app's <c>hello</c>, the current values with a new number, and tells the pointer that
	/// number: the number; none before any values or while not signed in (nothing sent). A failure of the script reaches
	/// <see cref="PageModel.ScriptFailed"/> on a later turn, never inside this call (ScriptFailure).
	/// </summary>
	long? SendHello();

	/// <summary>Gives the page the pointer again with a new number; its answers before count no more.</summary>
	void GiveAgain();

	/// <summary>The page answered about the pointer with <paramref name="answer"/>.</summary>
	void Answered(PageMessage.Pointer answer);

	/// <summary>The page's light or dark preference is <paramref name="preference"/>: the window follows it.</summary>
	void Follow(Appearance preference);

	/// <summary>The page sent a message the bridge names that does not fit, <paramref name="why"/>: logged.</summary>
	void Report(string why);

	/// <summary>Loads the address <paramref name="address"/> in the web view; throws when WebView2 refuses it.</summary>
	void Navigate(string address);

	/// <summary>
	/// Runs the async <paramref name="script"/> in the document there and awaits it (PageScript): the text it answered;
	/// throws when it threw, answered no text, or the document went away meanwhile.
	/// </summary>
	Task<string> EvaluateAsync(string script);

	/// <summary>This web view's browser process ended: the window makes another.</summary>
	void Gone();

	/// <summary>
	/// The app cannot go on: it ends with <paramref name="error"/>, logged, at once (never thrown into a WebView2 event
	/// handler, which takes a throw as an error code and goes on).
	/// </summary>
	void EndApp(Exception error);
}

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

	/// <summary>The sign-in's calls into the page's process, failed by its end (RendererCalls).</summary>
	readonly RendererCalls calls = new();

	/// <summary>Whether the window has its safe areas: the Pi's root loads only then.</summary>
	bool measured;

	/// <summary>How many sign-ins started: an effect's result counts only in the sign-in that ran it.</summary>
	int signIns;

	/// <summary>How many navigations of the top-level document started in this web view.</summary>
	int navigationsStarted;

	/// <summary>How many documents committed in this web view: a page's check counts only for its own.</summary>
	int commits;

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
	/// A refused load of the Pi's root, while signing in again for it is pending: until a document of the Pi loaded
	/// (Handle), a sign-in started, or no navigation is under way and it signs in (Recover).
	/// </summary>
	Refusal? refused;

	/// <summary>
	/// Why WebView2 refused the load of the Pi's root (<paramref name="Error"/>); <paramref name="Due"/>: signing in
	/// again for it is due, from the turn after the refusal on (RecoverAsync), so a navigation the page started by then
	/// may still bring a document of the Pi.
	/// </summary>
	sealed record Refusal(Exception Error, bool Due);

	/// <summary>What the window shows: changed only through <see cref="Handle"/>.</summary>
	public WindowState State { get; private set; } = new WindowState.Connecting();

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

	/// <summary>
	/// The web view is ready: the window opens in connecting, the table's <c>signInStarted</c> in its place, and runs
	/// that state's effect, asking the channel.
	/// </summary>
	public void Start()
	{
		if (!Closed) Run(new WindowEffect.Ask());
	}

	/// <summary>The window has its safe areas (the first time loads the Pi's root if it waited for them).</summary>
	public void Measured()
	{
		if (Closed || measured) return;
		measured = true;
		Handle(new WindowEvent.Measured());
	}

	/// <summary>The person pressed Sign in on the cover (signed out): the window signs in at once.</summary>
	public void SignIn()
	{
		if (!Closed) Handle(new WindowEvent.SignInStarted(AfterAWait: false));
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
		var decision = PageNavigation.Decide(State, uri, cause);
		if (decision is not Navigation.Allow || cause.Redirected) return decision;
		navigations.Started(id);
		calls.NavigationStarted(id);
		navigationsStarted++;
		Handle(new WindowEvent.NavigationStarted());
		return decision;
	}

	/// <summary>
	/// What the window does with a link for a new window to <paramref name="uri"/>; <paramref name="userInitiated"/>: a
	/// person's gesture opened it (PageNavigation).
	/// </summary>
	public Navigation NewWindow(string uri, bool userInitiated) =>
		Closed ? new Navigation.Cancel() : PageNavigation.DecideNewWindow(State, uri, userInitiated);

	/// <summary>
	/// The navigation <paramref name="id"/> committed a new document at <paramref name="uri"/> (WebView2's error page if
	/// <paramref name="errorPage"/>): it is covered and asked with the app's <c>hello</c>, and shown once it said ready
	/// with that number or a later one (kept while a navigation may still commit). The last navigation that could
	/// still commit having committed, the window may sign in again for a Pi gone or a refused load.
	/// </summary>
	public void ContentLoading(ulong id, bool errorPage, string uri)
	{
		if (Closed) return;
		// A document of the Pi: on its origin, and no error page (WebView2's never says ready, nor does an `about:` page,
		// which the window lets load).
		bool document = !errorPage && PiOrigin.Contains(uri, State.Pi);
		navigations.Committed(id);
		calls.DocumentCommitted(id);
		commits++;
		Handle(new WindowEvent.Committed(document, navigations.Settled));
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
		navigations.Ended(id);
		calls.NavigationEnded(id);
		// Also for a replaced navigation: it may be the one that committed the document there.
		if (unreachable && navigations.Failed(id)) Handle(new WindowEvent.CutOff());
		// The wait ends once no navigation may still commit: also after a commit, which may have ended it already (then
		// nothing changes), and for a navigation within the document, which commits nothing.
		Handle(new WindowEvent.NavigationEnded(navigations.Settled));
		if (SignInIfLostThePi()) return;
		// The document a navigation aborted a script of stays once none is under way: it is given what it is owed now (a
		// commit's own `hello` would have carried it).
		Take(new RetryEvent.NavigationEnded());
		Recover();
	}

	/// <summary>
	/// Signs in again if the window lost its Pi (<see cref="WindowStates.LostThePi"/>), after a navigation's commit or
	/// end; whether it did. Gone again before a page was shown, the channel is asked after the wait for a Pi that does
	/// not answer, not at once.
	/// </summary>
	bool SignInIfLostThePi()
	{
		if (!WindowStates.LostThePi(State, navigations)) return false;
		Handle(new WindowEvent.SignInStarted(AfterAWait: !budget.Spend(new Recovery.PiGone())));
		return true;
	}

	/// <summary>
	/// A message the top-level document at <paramref name="source"/> posted as <paramref name="json"/>: taken from the
	/// Pi the window is signed in to only, and as the bridge has it (PageReading).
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
	/// The page's process ended: the window signs in again; again before a page came on screen since, the app ends.
	/// While a sign-in is under way it goes on (its document's navigation fails, or its script: RendererCalls fails a
	/// script waiting when the process ends, and any asked for until a new document commits; the table waits for the
	/// Pi): nothing spent for a sign-in the table would not start.
	/// </summary>
	public void RendererExited()
	{
		if (Closed) return;
		calls.ProcessEnded();
		if (State.SigningIn) return;
		if (!budget.Spend(new Recovery.PageProcessEnded()))
		{
			End(new AppEndException("the page's process ended again before a page was shown"));
			return;
		}
		Handle(new WindowEvent.SignInStarted(AfterAWait: false));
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
			case RetryAsk.Retry:
				if (Say() is { } number) retry = RetryStates.Next(retry, new RetryEvent.RetrySent(number), Now).State;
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
		if (Say() is null) return;
		Take(new RetryEvent.HelloSent());
	}

	/// <summary>
	/// Sends the app's <c>hello</c> and tells the state machine its number: the number, none without values or a Pi
	/// trusted.
	/// </summary>
	long? Say()
	{
		if (view.SendHello() is not { } number) return null;
		lastHello = number;
		Handle(new WindowEvent.Said(number));
		return number;
	}

	/// <summary>
	/// Signs in again for a refused load of the Pi's root still pending, once no navigation is under way or may still
	/// commit (a replaced one) and still covered with no document of the Pi: the last commit or end decides (a document
	/// of the Pi drops it: Handle). It spends the window's budget (RecoveryBudget): needed again before a page was
	/// shown, the app ends instead.
	/// </summary>
	void Recover()
	{
		if (Closed || refused is not { Due: true } refusal ||
			State is not WindowState.Loading { Navigation: NavigationState.None } || navigations.Pending)
			return;
		refused = null;
		if (!budget.Spend(new Recovery.LoadRefused()))
		{
			End(refusal.Error);
			return;
		}
		Handle(new WindowEvent.SignInStarted(AfterAWait: false));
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
	/// Takes <paramref name="event"/> through the window's state machine, tells the bridge the Pi it trusts and the
	/// window what it shows, and runs the effects.
	/// </summary>
	void Handle(WindowEvent @event)
	{
		var before = State;
		var (next, effects) = WindowStates.Next(before, @event);
		// An event that leaves a page shown is no new page.
		if (next is WindowState.Shown && before is not WindowState.Shown) budget.PageShown();
		// A sign-in starts: the results of the effects of the one before count no more, nor does a refused load's.
		if (next.SigningIn && !before.SigningIn)
		{
			signIns++;
			refused = null;
		}
		State = next;
		if (State is WindowState.Shown) navigations.DocumentShown();
		// A document of the Pi loaded, its navigation over: the window has a page to show, and a refused load's sign-in
		// again is not needed any more.
		if (State is WindowState.Shown or WindowState.Loading { Document: true, Navigation: NavigationState.None })
			refused = null;
		// Only a change: telling the bridge again drops the scripts it has queued (WebViewBridge.Trust).
		if (State.TrustedOrigin != before.TrustedOrigin) view.Trust(State.TrustedOrigin);
		view.Show(State);
		// An effect may end the model (a load refused with the browser gone): the rest are dropped.
		foreach (var effect in effects)
		{
			if (!Closed) Run(effect);
		}
	}

	/// <summary>
	/// Runs <paramref name="effect"/>: an effect that takes time brings its result back as an event, through
	/// <see cref="Handle"/>, unless the model closed or a sign-in started since.
	/// </summary>
	void Run(WindowEffect effect)
	{
		switch (effect)
		{
			case WindowEffect.Ask:
				Watch(AskAsync(signIns));
				break;
			case WindowEffect.Wait:
				Watch(WaitAsync(signIns));
				break;
			case WindowEffect.Open open:
				// Refused, the Pi is waited for (the table); nothing to recover.
				if (Navigate(PageSignIn.Address(open.Origin)) is not null && !BrowserEnded())
					Handle(new WindowEvent.LoadRefused());
				break;
			case WindowEffect.Check check:
				Watch(CheckAsync(check.Origin, signIns));
				break;
			case WindowEffect.Redeem redeem:
				Watch(RedeemAsync(redeem.Origin, signIns));
				break;
			case WindowEffect.Load load:
				if (Navigate(new Uri(load.Origin, "/").AbsoluteUri) is { } error && !BrowserEnded()) RootLoadRefused(error);
				break;
			case WindowEffect.CheckSignedIn check:
				Watch(CheckSignedInAsync(check.Origin, signIns, commits));
				break;
			case WindowEffect.Hello:
				SendHello();
				break;
			case WindowEffect.GiveAgain:
				view.GiveAgain();
				break;
		}
	}

	/// <summary>
	/// Whether an effect of the sign-in <paramref name="signIn"/> still counts: the model open, and no sign-in since.
	/// </summary>
	bool Counts(int signIn) => !Closed && signIn == signIns;

	/// <summary>Asks the channel for the Pi's origin: <c>Connected</c>, or <c>NoPi</c> when it throws.</summary>
	async Task AskAsync(int signIn)
	{
		WindowEvent answer;
		try
		{
			answer = new WindowEvent.Connected(await channel.ConnectAsync(closed.Token));
		}
		catch (Exception)
		{
			// No Pi answers yet (a trust boundary: whatever the channel met, its own timeout among it).
			answer = new WindowEvent.NoPi();
		}
		if (Counts(signIn)) Handle(answer);
	}

	/// <summary>Waits a second for a Pi: <c>Waited</c>.</summary>
	async Task WaitAsync(int signIn)
	{
		try
		{
			await Task.Delay(askAgain, closed.Token);
		}
		catch (OperationCanceledException)
		{
			return;
		}
		if (Counts(signIn)) Handle(new WindowEvent.Waited());
	}

	/// <summary>
	/// Loads <paramref name="address"/>, the sign-in's document or the Pi's root: a new load, whose navigations alone
	/// count from now on. The error WebView2 refused it with; none when it loads.
	/// </summary>
	Exception? Navigate(string address)
	{
		navigations.Forget();
		try
		{
			view.Navigate(address);
			return null;
		}
		catch (Exception error)
		{
			return error;
		}
	}

	/// <summary>
	/// Whether a load was refused because WebView2's browser ended (it refuses at once then, maybe before it said so):
	/// then the model is retired.
	/// </summary>
	bool BrowserEnded()
	{
		if (!view.BrowserGone) return false;
		Retire();
		return true;
	}

	/// <summary>
	/// WebView2 refused to load the Pi's root (<paramref name="error"/>): the table's <c>LoadRefused</c>, and the window
	/// signs in again for it (Recover), from the next turn.
	/// </summary>
	void RootLoadRefused(Exception error)
	{
		refused = new Refusal(error, Due: false);
		Handle(new WindowEvent.LoadRefused());
		Watch(RecoverAsync(signIns));
	}

	/// <summary>On the turn after a refused load of the root: signing in again for it is due.</summary>
	async Task RecoverAsync(int signIn)
	{
		await Task.Yield();
		if (!Counts(signIn) || refused is null) return;
		refused = refused with { Due = true };
		Recover();
	}

	/// <summary>
	/// Runs the sign-in's <paramref name="script"/> in the document there: what it answered; throws when it failed, also
	/// when the page's process is gone or ends while it waits (RendererCalls).
	/// </summary>
	Task<string> Evaluate(string script) => calls.RunAsync(() => view.EvaluateAsync(script));

	/// <summary>Checks the sign-in the web view keeps, in the sign-in's document: <c>Checked</c>.</summary>
	async Task CheckAsync(Uri origin, int signIn)
	{
		SignInCheck result;
		try
		{
			result = PageSignIn.Checked(await Evaluate(PageSignIn.Check(origin)));
		}
		catch (Exception)
		{
			// The document gone, the page's process gone (RendererCalls), the browser ended (whose own event retires the
			// model).
			result = SignInCheck.Failed;
		}
		if (Counts(signIn)) Handle(new WindowEvent.Checked(result, measured));
	}

	/// <summary>
	/// Asks the channel for an owner link and redeems it in the sign-in's document, keeping the sign-in:
	/// <c>Redeemed</c>.
	/// </summary>
	async Task RedeemAsync(Uri origin, int signIn)
	{
		Redemption result;
		try
		{
			var link = await channel.OwnerLinkAsync(closed.Token);
			if (!Counts(signIn)) return;
			// A link of another Pi (it moved to another origin meanwhile), or one without a token: no script, nothing
			// posted, and the window asks the channel anew after the wait.
			result = PageSignIn.Token(link, origin) is { } token
				? PageSignIn.Redeemed(await Evaluate(PageSignIn.Redeem(origin, token)))
				: Redemption.Failed;
		}
		catch (Exception)
		{
			// The channel gave no link (a trust boundary), the document gone, the browser ended.
			result = Redemption.Failed;
		}
		if (Counts(signIn)) Handle(new WindowEvent.Redeemed(result, measured));
	}

	/// <summary>
	/// Asks the document committed (the <paramref name="commit"/>-th) whether it holds a sign-in: <c>SignedInPage</c>;
	/// nothing when the script failed (the document gone: the state stays) or another document committed since (the
	/// answer is the document before's, and the one there asks for itself).
	/// </summary>
	async Task CheckSignedInAsync(Uri origin, int signIn, int commit)
	{
		bool? signedIn;
		try
		{
			signedIn = PageSignIn.SignedIn(await Evaluate(PageSignIn.SignedInPage(origin)));
		}
		catch (Exception)
		{
			signedIn = null;
		}
		if (signedIn is { } holds && Counts(signIn) && commit == commits) Handle(new WindowEvent.SignedInPage(holds));
	}
}
