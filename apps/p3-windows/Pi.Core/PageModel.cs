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
// page's process ends or the Pi goes away it signs in again with a fresh owner link (the one before is used up). One
// sign-in at a time.
//
// A call into the web view that fails is decided by state, never by time: a closed model drops it; one whose browser
// process ended is retired (the window makes a new web view: WebView2 may report the failure before or after
// `ProcessFailed`, and either order retires it once); a script sent before a later commit or sign-in had nowhere to
// run, and one a navigation aborted is the next document's business, or asked again if none comes. A script that failed
// for the current document is sent again as a `show` (once per document). Any other failure (an install, the owner
// link's load, a script failing twice) signs in again, which loads the page and installs the first values anew (Astra,
// Opus, review round 1 and the Polish review); a failure again before a page was shown since ends the app
// (`IPageView.EndApp`): no loop of sign-ins.

namespace Pi.Core;

/// <summary>What the window's model asks of its web view (WebView2 in the app, a stand-in in the tests).</summary>
public interface IPageView
{
	/// <summary>Whether WebView2's browser process ended, read from the process itself.</summary>
	bool BrowserExited { get; }

	/// <summary>The window shows <paramref name="state"/> (the cover in every state but shown).</summary>
	void Show(WindowState state);

	/// <summary>The page's controls in the titlebar area (none: the current document reported none).</summary>
	void Controls(IReadOnlyList<CssRect> controls);

	/// <summary>
	/// The bridge gives the values to documents on <paramref name="origin"/> only; to none while signed out.
	/// </summary>
	void Trust(Uri? origin);

	/// <summary>
	/// Asks the document there for <c>ready</c> (the bridge's <c>show</c>): the current values with a new number, which
	/// it returns (none before any values or while signed out). A failure of the script reaches
	/// <see cref="PageModel.ScriptFailed"/>.
	/// </summary>
	long? AskForReady();

	/// <summary>
	/// Done once the document-created script gives the current values to the trusted origin; fails as the install did,
	/// whose failure the view also reports to <see cref="PageModel.InstallFailed"/>.
	/// </summary>
	Task InstalledAsync();

	/// <summary>Loads <paramref name="link"/> in the web view.</summary>
	void Navigate(Uri link);

	/// <summary>
	/// Whether the first values' script in place gives values to documents on <paramref name="origin"/> (with values
	/// maybe older than the current ones).
	/// </summary>
	bool ScriptServes(Uri origin);

	/// <summary>This web view is done, for <paramref name="reason"/>: the window makes another.</summary>
	void Gone(WebViewEnd reason);

	/// <summary>
	/// The app cannot go on: it ends with <paramref name="error"/>, logged, at once (never thrown into a WebView2 event
	/// handler, which takes a throw as an error code and goes on; Opus, the Polish re-review).
	/// </summary>
	void EndApp(Exception error);
}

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
/// <param name="askAgain">How long the model waits before it asks the channel again while no Pi answers.</param>
/// <param name="pageProcessEndedUnshown">
/// Whether the web view this one replaces had seen its page's process end with no page shown since
/// (<see cref="PageProcessEndedUnshown"/>): the budget lasts across web views until a page is shown, whatever ended the
/// one before (Astra, the Polish re-reviews).
/// </param>
public sealed class PageModel(
	IPiChannel channel, IPageView view, TimeSpan askAgain, bool pageProcessEndedUnshown)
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
	/// Whether the page's process ended and no document committed since: WebView2 then adds no document-created script
	/// until a document loads (measured), so the owner link's load must not wait for one.
	/// </summary>
	bool rendererGone;

	/// <summary>
	/// Whether the page's process ended and no page came on screen since, in this web view or the ones it replaces.
	/// </summary>
	bool pageProcessEndedUnshown = pageProcessEndedUnshown;

	/// <summary>
	/// Whether the page's process ended and no page came on screen since: carried to the web view that replaces this
	/// one.
	/// </summary>
	public bool PageProcessEndedUnshown => pageProcessEndedUnshown;

	/// <summary>What the window shows: changed only through <see cref="Handle"/>.</summary>
	public WindowState State { get; private set; } = new WindowState.SigningIn();

	/// <summary>Whether the model is closed: nothing it still hears or does changes the window.</summary>
	public bool Closed => closed.IsCancellationRequested;

	/// <summary>
	/// How many documents committed and sign-ins started in this web view: a script sent before the latest of them was
	/// for a document replaced since.
	/// </summary>
	public int Generation { get; private set; }

	/// <summary>
	/// The sign-ins started when a failure asked the window to sign in again, until that recovery ran: as long as no
	/// sign-in started after it, it is pending, also when a page came on screen meanwhile (the failure is not repaired
	/// by it; Astra, the Polish re-review).
	/// </summary>
	int? recoveryPending;

	/// <summary>
	/// The sign-ins started when the last recovery was asked for, while no page came on screen since: the retry budget
	/// spent. A failure after a later sign-in started ends the app.
	/// </summary>
	int? retriedFrom;

	/// <summary>The generation in which a failed script made the model ask the document again, if any.</summary>
	int? askedAfterFailure;

	/// <summary>
	/// A script of this generation that failed while a navigation was under way: asked again at its end.
	/// </summary>
	(int Generation, Exception Error)? missed;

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
	/// <paramref name="uri"/> (PageNavigation); one it loads is the latest.
	/// </summary>
	public Navigation NavigationStarting(ulong id, string uri)
	{
		var decision = Redirecting(uri);
		if (decision != Navigation.Allow) return decision;
		navigations.Started(id);
		Handle(new WindowEvent.NavigationStarted());
		return decision;
	}

	/// <summary>
	/// What the window does with a navigation under way that is redirected to <paramref name="uri"/>: decided as any,
	/// but no new navigation (WebView2 raises a redirect with the navigation's own id: one replaced before must not
	/// become the latest again; Astra, the Polish review).
	/// </summary>
	public Navigation Redirecting(string uri) =>
		Closed ? Navigation.Cancel : PageNavigation.Decide(uri, State.TrustedOrigin);

	/// <summary>
	/// The navigation <paramref name="id"/> committed a new document (WebView2's error page if
	/// <paramref name="errorPage"/>): it is asked for ready with the current values and a new number, and covered until
	/// it said ready with that number or a later one.
	/// </summary>
	public void ContentLoading(ulong id, bool errorPage)
	{
		if (Closed) return;
		Generation++;
		rendererGone = false;
		navigations.Committed(id, errorPage);
		// The number is the show's, sent on every commit. The window takes it as the number the document's messages must
		// reach only for a document of the latest navigation that is no error page (WebView2's never says ready).
		var document = view.AskForReady();
		bool counts = navigations.IsLatest(id) && !errorPage;
		Handle(new WindowEvent.Committed(counts ? document : null));
		// A replaced navigation's document after the latest ended: the show just sent asks it (Opus, the Polish review).
		if (WindowStates.AsksAgain(State, navigations) && document is { } asked)
			Handle(new WindowEvent.AskedAgain(asked));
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
			SignIn();
			return;
		}
		// A replaced navigation's document stays: nothing else would ever ask it (Astra, review round 1).
		if (WindowStates.AsksAgain(State, navigations) && view.AskForReady() is { } number)
			Handle(new WindowEvent.AskedAgain(number));
		// The document a script missed while the navigation was under way stays too.
		else if (latest && missed is { } failed && failed.Generation == Generation)
		{
			missed = null;
			AskAgainAfter(failed.Error);
		}
	}

	/// <summary>
	/// Whether a message of the top-level document at <paramref name="source"/> is read at all: from the Pi's origin, to
	/// a model not closed.
	/// </summary>
	public bool Admits(string source) => !Closed && PiOrigin.Contains(source, State.TrustedOrigin);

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

	/// <summary>The page's process ended: the window signs in again with a fresh owner link.</summary>
	public void RendererExited()
	{
		if (Closed) return;
		// Again before a page came on screen since: no loop of sign-ins, each spending an owner link (Opus, the Polish
		// re-review); the app ends.
		if (pageProcessEndedUnshown)
		{
			End(new AppEndException("the page's process ended again before it was shown"));
			return;
		}
		pageProcessEndedUnshown = true;
		rendererGone = true;
		SignIn();
	}

	/// <summary>WebView2's browser process ended: this model is retired and the window makes a new web view.</summary>
	public void BrowserExited() => Retire(WebViewEnd.BrowserEnded);

	/// <summary>
	/// A script sent in <paramref name="generation"/> (<see cref="Generation"/> then) failed with
	/// <paramref name="error"/>.
	/// </summary>
	public void ScriptFailed(Exception error, int generation)
	{
		if (Closed) return;
		if (view.BrowserExited)
		{
			Retire(WebViewEnd.BrowserEnded);
			return;
		}
		// The document it was for went away meanwhile.
		if (generation != Generation) return;
		// WebView2 aborts a script when a navigation starts (Opus, the Polish review): the commit that comes asks its own
		// document; a navigation that ends without one leaves this document, which is asked again then.
		if (State is WindowState.Loading { Navigation: NavigationState.UnderWay }
			or WindowState.Shown { Navigating: true })
		{
			missed = (Generation, error);
			return;
		}
		AskAgainAfter(error);
	}

	/// <summary>
	/// The document there missed values, or the show it was to answer, through <paramref name="error"/>: it gets the
	/// current values again with a new number, whose ready counts for it as the one it missed would have. Once per
	/// document; a second failure signs in again.
	/// </summary>
	void AskAgainAfter(Exception error)
	{
		if (askedAfterFailure == Generation)
		{
			Failed(error);
			return;
		}
		askedAfterFailure = Generation;
		view.AskForReady();
	}

	/// <summary>How many sign-ins started: an install the view observes is told by it.</summary>
	public int SignIns => signIns;

	/// <summary>
	/// An install of the first values, started in sign-in <paramref name="signIn"/> (<see cref="SignIns"/> then), failed
	/// with <paramref name="error"/>: one of an earlier sign-in is dropped unless the browser ended (the sign-in now
	/// installs anew for its own load; Astra, the Polish re-review).
	/// </summary>
	public void InstallFailed(Exception error, int signIn)
	{
		if (Closed || (signIn != signIns && !view.BrowserExited)) return;
		Failed(error);
	}

	/// <summary>
	/// A current call failed with <paramref name="error"/>: a browser gone retires the model, anything else signs in
	/// again, once until a page is shown. Failures while that sign-in has not started are its own cause's (several
	/// scripts in flight, Opus, the Polish re-review); one after it started ends the app.
	/// </summary>
	void Failed(Exception error)
	{
		if (view.BrowserExited)
		{
			Retire(WebViewEnd.BrowserEnded);
			return;
		}
		// Its cause's failure, while the recovery has not started.
		if (recoveryPending == signIns) return;
		if (retriedFrom is { } from && signIns > from)
		{
			End(error);
			return;
		}
		recoveryPending = retriedFrom = signIns;
		Watch(RecoverAsync());
	}

	/// <summary>
	/// Signs in again from the next turn: a failure the sign-in under way met (an install it waits for) leaves it, and a
	/// sign-in under way would not start another. A sign-in that started meanwhile (the page's process ended) is the
	/// recovery: no second one (Opus, the Polish re-review).
	/// </summary>
	async Task RecoverAsync()
	{
		await Task.Yield();
		await signingIn;
		bool still = signIns == recoveryPending;
		recoveryPending = null;
		if (!Closed && still) SignIn();
	}

	/// <summary>Runs <paramref name="task"/>, which nobody awaits, to its end; a failure ends the app.</summary>
	async void Watch(Task task)
	{
		try
		{
			await task;
		}
		catch (Exception error)
		{
			End(error);
		}
	}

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
	/// replaces the web view.
	/// </summary>
	void Retire(WebViewEnd reason)
	{
		if (Closed) return;
		closed.Cancel();
		view.Gone(reason);
	}

	/// <summary>
	/// Takes <paramref name="event"/> through the window's state machine, tells the window, and does the effects.
	/// </summary>
	void Handle(WindowEvent @event)
	{
		var (next, effects) = WindowStates.Next(State, @event);
		bool newlyShown = next is WindowState.Shown && State is not WindowState.Shown;
		State = next;
		// The retry budget is back only when a page comes on screen: an event that leaves a page shown is no new page
		// (Astra, the Polish re-review), and a recovery pending still runs.
		if (newlyShown)
		{
			retriedFrom = null;
			pageProcessEndedUnshown = false;
		}
		if (State is WindowState.Shown)
		{
			navigations.DocumentShown();
		}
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

	/// <summary>Signs in, unless a sign-in is under way (a crash and a failed load may both ask for one).</summary>
	void SignIn()
	{
		if (!signingIn.IsCompleted) return;
		signingIn = SignInAsync();
		Watch(signingIn);
	}

	async Task SignInAsync()
	{
		signIns++;
		Generation++;
		navigations.Forget();
		view.Trust(null);
		Handle(new WindowEvent.SignInStarted());
		PiConnection found;
		while (true)
		{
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
				Handle(new WindowEvent.NoPi());
				try
				{
					await Task.Delay(askAgain, closed.Token);
				}
				catch (OperationCanceledException)
				{
					return;
				}
			}
		}
		// Closed while the channel answered (Opus, Astra, review round 1).
		if (Closed) return;
		view.Trust(found.Origin);
		// What the web view did while the channel answered (an `about:` page) is no navigation of this sign-in.
		navigations.Forget();
		Handle(new WindowEvent.SignedIn(found.Origin, found.OwnerLink, measured));
	}

	/// <summary>
	/// Loads the owner link <paramref name="link"/> once the first document's safe areas are in place.
	/// </summary>
	async Task LoadAsync(Uri link)
	{
		int signIn = signIns;
		// After the page's process ended an install would wait for the load that waits for it (Astra, the Polish
		// re-review). If the script in place serves the Pi, the document starts in the app with `window.piHost`
		// (numbered 0, maybe older values) and the commit's show gives it the current ones, under the cover; if not (a
		// Pi on another origin), a new web view starts clean. Decided by the script in place, whatever was trusted when
		// the process ended (Opus, the Polish re-review: signed out then, the load waited for good).
		if (rendererGone)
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
				// The view reported it to InstallFailed too, which drops an earlier sign-in's run; this load waited for it
				// (Opus, the Polish re-review). A recovery pending takes a second report.
				if (!Closed && signIn == signIns) Failed(error);
				return;
			}
		}
		// A sign-in started meanwhile (the page's process ended under the install) loads its own link.
		if (Closed || signIn != signIns) return;
		try
		{
			view.Navigate(link);
		}
		catch (Exception error)
		{
			// WebView2 refuses at once once its browser ended, maybe before it said so (Opus, the Polish review).
			Failed(error);
		}
	}

}
