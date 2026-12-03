// The window's model of its page: what one web view hears, without WebView2 (`Pi/PageHost.cs` is the web view and
// tells this model every event), taken through the window's state machine (WindowState.cs) and the navigation ids
// (NavigationIds.cs), and what the web view does next (`IPageView`). It lives and dies with its web view: once closed
// (the window closed, WebView2's browser process ended, or after the page's process ended no first values' script in
// place serves the Pi) it changes nothing more, its late events are dropped and its unfinished work ends quietly.
//
// It signs in: it asks the channel (`IPiChannel`) for the Pi's address and an owner link (again every second while no
// Pi answers: the app never starts one) and loads the link once the window's safe areas are in place for the first
// document, so the page's first layout has them. After a document committed, it asks it for `ready` with `show`: the
// values again with a new number; the window shows the document once it said `ready` in the app's version with that
// number or a later one (the values with it are on screen), and takes its controls only with such a number. When the
// page's process ends or the Pi goes away it signs in again with a fresh owner link (the one before is used up); a Pi
// gone again before a page was shown is asked for after a second, as one that does not answer. One sign-in at a time.
// It decides where the page may go (PageNavigation) and carries out nothing itself: the web view does what it returns.
//
// A call into the web view that fails is decided by state, never by time, and heard on a later turn than the call that
// sent it: a closed model drops it; one whose browser process ended is retired (the window makes a new web view:
// WebView2 may report the failure before or after `ProcessFailed`, and either order retires it once); a script sent
// before a later commit or sign-in had nowhere to run, and one a navigation aborted is the next document's business, or
// asked again, spending nothing, if none comes. A script that failed for the current document is sent again as a `show`
// (once per document). A failed install the owner link's load waited for, a failed load or a script failing twice signs
// in again, which loads the page and installs the first values anew; an install no load waits for is tried again at the
// next change. Each recovery is made once until a page is on screen again, in this web view and the ones that replace
// it (RecoveryBudget); needed again, the app ends (`IPageView.EndApp`): no loop of sign-ins or web views.

namespace Pi.Core;

/// <summary>What the window's model asks of its web view (WebView2 in the app, a stand-in in the tests).</summary>
public interface IPageView
{
	/// <summary>Whether WebView2's browser process ended, read from the process itself.</summary>
	bool BrowserGone { get; }

	/// <summary>The window shows <paramref name="state"/> (the cover in every state but shown).</summary>
	void Show(WindowState state);

	/// <summary>The page's controls in the titlebar area (none: the current document reported none).</summary>
	void Controls(IReadOnlyList<CssRect> controls);

	/// <summary>
	/// The bridge gives the values to documents on <paramref name="origin"/> only; to none while signed out.
	/// </summary>
	void Trust(Uri? origin);

	/// <summary>
	/// Takes the next number of the values, for the show sent next (<see cref="AskForReady"/>); none before any values
	/// or while signed out.
	/// </summary>
	long? TakeNumber();

	/// <summary>
	/// Asks the document there for <c>ready</c> (the bridge's <c>show</c>): the current values with
	/// <paramref name="number"/> (<see cref="TakeNumber"/>, taken in this turn). A failure of the script reaches
	/// <see cref="PageModel.ScriptFailed"/> on a later turn, never inside this call (ScriptFailure).
	/// </summary>
	void AskForReady(long number);

	/// <summary>
	/// Done once the document-created script gives the current values to the trusted origin; fails as the install did.
	/// </summary>
	Task InstalledAsync();

	/// <summary>
	/// Loads the address <paramref name="link"/> in the web view, as given: its escapes (an owner link's token may hold
	/// some) are the server's to read.
	/// </summary>
	void Navigate(string link);

	/// <summary>
	/// Whether the first values' script in place gives values to documents on <paramref name="origin"/> (with values
	/// maybe older than the current ones).
	/// </summary>
	bool ScriptServes(Uri origin);

	/// <summary>This web view is done, for <paramref name="reason"/>: the window makes another.</summary>
	void Gone(WebViewEnd reason);

	/// <summary>
	/// The app cannot go on: it ends with <paramref name="error"/>, logged, at once (never thrown into a WebView2 event
	/// handler, which takes a throw as an error code and goes on).
	/// </summary>
	void EndApp(Exception error);
}

/// <summary>
/// What a script was sent to: the document there then (<paramref name="Generation"/>), how many navigations had started
/// (<paramref name="Navigations"/>) and whether one was under way (<paramref name="Navigating"/>), and how many shows
/// the model had sent (<paramref name="Shows"/>), so its failure tells a document replaced since from a navigation that
/// may have aborted it, and a script a later show superseded from one that still counts.
/// </summary>
public readonly record struct ScriptSent(int Generation, int Navigations, bool Navigating, int Shows);

/// <summary>Why a web view is done.</summary>
public enum WebViewEnd
{
	/// <summary>WebView2's browser process ended.</summary>
	BrowserEnded,

	/// <summary>
	/// The page's process ended and no first values' script in place serves the Pi signed in again (another origin, or
	/// none registered yet): a new web view starts clean, with a renderer.
	/// </summary>
	NoScriptInPlace,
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
	/// <summary>Whether the window has its safe areas: the owner link loads only then.</summary>
	bool measured;
	/// <summary>The sign-in under way, or the last one.</summary>
	Task signingIn = Task.CompletedTask;
	/// <summary>How many sign-ins started: a load of an earlier one's owner link is dropped.</summary>
	int signIns;

	/// <summary>
	/// The navigations started since the page's process ended, while none of them committed a document; none once one
	/// did, or while the process never ended. WebView2 adds no document-created script after the process ended until a
	/// document loads (measured), so the owner link's load must not wait for one meanwhile. A commit of a navigation
	/// that started before the end is the ended process's, queued: it loads nothing.
	/// </summary>
	HashSet<ulong>? startedSinceExit;

	/// <summary>
	/// How many documents committed and sign-ins started in this web view: a script sent before the latest of them was
	/// for a document replaced since.
	/// </summary>
	int generation;

	/// <summary>How many navigations of the top-level document started in this web view.</summary>
	int navigationsStarted;

	/// <summary>How many shows the model sent in this web view (the one being sent counted already).</summary>
	int showsSent;

	/// <summary>
	/// How many documents became the window's in this web view: committed by the latest navigation (no error page), or
	/// adopted when a replaced navigation's document stayed after the latest one ended without one (Adopt).
	/// </summary>
	int documentsCounted;

	/// <summary>
	/// The sign-ins started and the documents counted when a failure asked the window to sign in again, until that
	/// recovery ran (RecoverAsync): as long as no sign-in started after it and no new document counted since, it is
	/// pending, also when a page came on screen meanwhile (the failure is not repaired by it). A new document is the
	/// window's own fresh start: the recovery would navigate away from it.
	/// </summary>
	(int SignIns, int Documents)? recoveryPending;

	/// <summary>The generation in which a failed script made the model ask the document again, if any.</summary>
	int? askedAfterFailure;

	/// <summary>
	/// The generation of a script that failed while a navigation was under way: its document is asked again at the
	/// navigation's end if it is still there.
	/// </summary>
	int? missed;

	/// <summary>What the window shows: changed only through <see cref="Handle"/>.</summary>
	public WindowState State { get; private set; } = new WindowState.SigningIn();

	/// <summary>Whether the model is closed: nothing it still hears or does changes the window.</summary>
	public bool Closed => closed.IsCancellationRequested;

	/// <summary>What a script sent now was sent to (PageHost hands it back with the script's failure).</summary>
	public ScriptSent Sending => new(generation, navigationsStarted, Navigating, showsSent);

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
		startedSinceExit?.Add(id);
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
	/// The navigation <paramref name="id"/> committed a new document (WebView2's error page if
	/// <paramref name="errorPage"/>): it is asked for ready with the current values and a new number, and covered until
	/// it said ready with that number or a later one.
	/// </summary>
	public void ContentLoading(ulong id, bool errorPage)
	{
		if (Closed) return;
		generation++;
		if (startedSinceExit is { } started && started.Contains(id)) startedSinceExit = null;
		navigations.Committed(id, errorPage);
		// The number is the show's, sent on every commit. The window takes it as the number the document's messages must
		// reach only for a document of the latest navigation that is no error page (WebView2's never says ready).
		bool counts = navigations.IsLatest(id) && !errorPage;
		if (counts) documentsCounted++;
		var document = view.TakeNumber();
		Handle(new WindowEvent.Committed(counts ? document : null));
		// Sent once the state machine heard of the commit: the show is the new document's, sent in the state after it.
		if (document is { } show) SendShow(show);
		// A replaced navigation's document after the latest ended: the show just sent asks it.
		if (WindowStates.AsksAgain(State, navigations) && document is { } asked) Adopt(asked);
	}

	/// <summary>
	/// The document a replaced navigation left there is the window's now, asked with <paramref name="number"/>: it
	/// counts as a document committed by the latest navigation would.
	/// </summary>
	void Adopt(long number)
	{
		documentsCounted++;
		Handle(new WindowEvent.AskedAgain(number));
	}

	/// <summary>
	/// The navigation <paramref name="id"/> ended; <paramref name="unreachable"/>: it failed as if the Pi were gone (not
	/// a load the page or the app cancelled, not an HTTP error).
	/// </summary>
	public void NavigationCompleted(ulong id, bool unreachable)
	{
		if (Closed) return;
		bool latest = navigations.IsLatest(id);
		// Also for a replaced navigation: it may be the one that committed the document there.
		if (unreachable) navigations.Failed(id);
		navigations.Ended(id);
		// Also after a commit of the latest navigation, which already ended the wait (then nothing changes); after an
		// error page's or a replaced navigation's commit, which left the navigation under way, the latest navigation's
		// end ends it; and for a navigation within the document, which commits nothing.
		Handle(new WindowEvent.NavigationEnded(!latest));
		if (WindowStates.LostThePi(State, navigations))
		{
			// Gone again before a page was shown: the channel is asked after the wait for a Pi that does not answer, not
			// at once, so a Pi whose page cannot be reached does not cost an owner link per load.
			SignIn(budget.Spend(new Recovery.PiGone()) ? TimeSpan.Zero : askAgain);
			return;
		}
		// A replaced navigation's document stays: nothing else would ever ask it.
		if (WindowStates.AsksAgain(State, navigations))
		{
			if (Ask() is { } number) Adopt(number);
		}
		// The document a script missed while the navigation was under way stays too: it gets a fresh show, which spends
		// nothing (the navigation aborted the script, nothing failed); only that show failing counts.
		else if (latest && missed == generation)
		{
			missed = null;
			Ask();
		}
	}

	/// <summary>
	/// A message the top-level document at <paramref name="source"/> posted as <paramref name="json"/>: taken from the
	/// Pi's origin only (PageMessage.Admit), its controls only with the current document's number or a later one.
	/// </summary>
	public void Message(string source, string json)
	{
		if (Closed) return;
		switch (PageMessage.Admit(source, json, State.TrustedOrigin))
		{
			case PageMessage.Hello hello:
				Handle(new WindowEvent.Hello(hello.Version));
				break;
			case PageMessage.Ready ready:
				Handle(new WindowEvent.Ready(ready.Sequence));
				break;
			case PageMessage.Controls reported when State.TakesControls(reported.Sequence):
				view.Controls(reported.Rects);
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
		startedSinceExit = [];
		SignIn();
	}

	/// <summary>WebView2's browser process ended: this model is retired and the window makes a new web view.</summary>
	public void BrowserExited() => Retire(WebViewEnd.BrowserEnded);

	/// <summary>
	/// A script sent when the model was at <paramref name="sent"/> (<see cref="Sending"/> then) failed with
	/// <paramref name="error"/>.
	/// </summary>
	public void ScriptFailed(Exception error, ScriptSent sent)
	{
		if (Closed) return;
		if (view.BrowserGone)
		{
			Retire(WebViewEnd.BrowserEnded);
			return;
		}
		// The document it was for went away meanwhile.
		if (sent.Generation != generation) return;
		// Sent before the latest show to this document, whatever it was sent for: superseded by it (the show carried the
		// current values, and the page may have answered it since; its own failure counts), whatever navigation came
		// between.
		if (sent.Shows < showsSent) return;
		// WebView2 aborts a script when a navigation starts or while one is under way: the commit that comes asks its own
		// document; a navigation that ends without one leaves this document, which is asked again then, or now if it
		// ended before the failure came (one under way when the script was sent, or started since). Either way a fresh
		// show, which spends nothing: a navigation may have aborted the script, nothing else failed.
		if (Navigating)
		{
			missed = generation;
			return;
		}
		if (sent.Navigating || sent.Navigations != navigationsStarted)
		{
			Ask();
			return;
		}
		// The document there missed values, or the show it was to answer: it gets the current values again with a new
		// number, whose ready counts for it as the one it missed would have. Once per document; a second failure signs
		// in again.
		if (askedAfterFailure == generation)
		{
			Failed(error);
			return;
		}
		askedAfterFailure = generation;
		Ask();
	}

	/// <summary>
	/// Asks the document there for <c>ready</c> with a new number, which it returns (none: nothing sent).
	/// </summary>
	long? Ask()
	{
		if (view.TakeNumber() is not { } number) return null;
		SendShow(number);
		return number;
	}

	/// <summary>
	/// Sends the show numbered <paramref name="number"/> to the document there, counted; a script missed while a
	/// navigation was under way needs no show of its own any more.
	/// </summary>
	void SendShow(long number)
	{
		showsSent++;
		missed = null;
		view.AskForReady(number);
	}

	/// <summary>
	/// A current call failed with <paramref name="error"/>: a browser gone retires the model, anything else signs in
	/// again from the next turn (RecoverAsync). Failures while that sign-in has not started are its own cause's (several
	/// scripts in flight, for the same sign-in and document).
	/// </summary>
	void Failed(Exception error)
	{
		if (view.BrowserGone)
		{
			Retire(WebViewEnd.BrowserEnded);
			return;
		}
		var cause = (signIns, documentsCounted);
		if (recoveryPending == cause) return;
		recoveryPending = cause;
		Watch(RecoverAsync(cause, error));
	}

	/// <summary>
	/// Signs in again from the next turn for the failure <paramref name="error"/> of <paramref name="cause"/> (the
	/// sign-ins started and the documents counted then): a failure the sign-in under way met (an install it waits for)
	/// leaves it, and a sign-in under way would not start another. A sign-in that started meanwhile (the page's process
	/// ended) is the recovery: no second one; so is a new document that counted meanwhile, and a later failure's
	/// recovery replaces this one. Only a recovery that signs in spends the window's budget (RecoveryBudget): needed
	/// again before a page was shown, the app ends instead.
	/// </summary>
	async Task RecoverAsync((int SignIns, int Documents) cause, Exception error)
	{
		await Task.Yield();
		await signingIn;
		if (Closed || recoveryPending != cause) return;
		recoveryPending = null;
		if (cause != (signIns, documentsCounted)) return;
		if (!budget.Spend(new Recovery.SignInAgain()))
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
	/// Retired at once for <paramref name="reason"/>, so the work it still has under way ends quietly; the window
	/// replaces the web view, or, when a web view was done for that reason before a page was shown since, the app ends.
	/// </summary>
	void Retire(WebViewEnd reason)
	{
		if (Closed) return;
		if (!budget.Spend(new Recovery.Replaced(reason)))
		{
			End(new AppEndException($"a web view was done again for {reason} before a page was shown"));
			return;
		}
		closed.Cancel();
		view.Gone(reason);
	}

	/// <summary>
	/// Takes <paramref name="event"/> through the window's state machine, tells the window, and does the effects.
	/// </summary>
	void Handle(WindowEvent @event)
	{
		var (next, effects) = WindowStates.Next(State, @event);
		// An event that leaves a page shown is no new page, and a recovery pending still runs.
		if (next is WindowState.Shown && State is not WindowState.Shown) budget.PageShown();
		State = next;
		if (State is WindowState.Shown) navigations.DocumentShown();
		view.Show(State);
		foreach (var effect in effects)
		{
			switch (effect)
			{
				case WindowEffect.Load load:
					Watch(LoadAsync(load.Link));
					break;
				case WindowEffect.ClearControls:
					view.Controls([]);
					break;
			}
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
		signIns++;
		generation++;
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

	/// <summary>
	/// Loads the owner link <paramref name="link"/> once the first document's safe areas are in place.
	/// </summary>
	async Task LoadAsync(Uri link)
	{
		int signIn = signIns;
		// After the page's process ended an install would wait for the load that waits for it. If the script in place
		// serves the Pi, the document starts in the app with `window.piHost` (numbered 0, maybe older values) and the
		// commit's show gives it the current ones, under the cover; if not (a Pi on another origin, or none registered
		// yet), a new web view starts clean. Decided by the script in place, whatever was trusted when the process
		// ended.
		if (startedSinceExit is not null)
		{
			if (State.TrustedOrigin is not { } origin || !view.ScriptServes(origin))
			{
				Retire(WebViewEnd.NoScriptInPlace);
				return;
			}
		}
		else
		{
			try
			{
				await view.InstalledAsync();
			}
			catch (Exception error)
			{
				// Decided here, by the load that waited for it; an install no load waits for is tried again at the next
				// change (FirstValuesInstaller), and the show at each commit gives the document the current values anyway.
				if (!Closed && signIn == signIns) Failed(error);
				return;
			}
		}
		// A sign-in started meanwhile (the page's process ended under the install) loads its own link.
		if (Closed || signIn != signIns) return;
		try
		{
			// AbsoluteUri keeps the link's escapes; Uri.ToString() is its display form, which undoes some (measured on
			// .NET 10: `%20` becomes a space; `%2B`, `%3D` and `%26` stay).
			view.Navigate(link.AbsoluteUri);
		}
		catch (Exception error)
		{
			// WebView2 refuses at once once its browser ended, maybe before it said so.
			Failed(error);
		}
	}
}
