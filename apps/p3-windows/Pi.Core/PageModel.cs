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
// WebView2 may report the failure before or after `ProcessFailed`, and either order retires it once). A script's
// failure never signs in again: it can only leave the document there without the values or the `hello` it was sent,
// and a fresh `hello` carries both (and has the pointer given again). Only the latest `hello`'s failure counts, or the
// latest change's (a later one carried the values too; a `hello` only a `hello` replaces), while a handshake with the
// document there stands. A script a navigation aborted is no failure of the document: it gets its fresh `hello` once no
// navigation is under way, if the document is still there. Any other gets one fresh `hello`; if what is sent with or
// after it fails too before the page answered it, the page is left as it is: shown, or covered until the cover's
// fallback offers Reload (ERNDL-1474, section 5; built with ERNDL-1214). A load WebView2 refuses signs in again, unless
// a document of the Pi came meanwhile. Each recovery that signs in or replaces the web view is made once until a page
// is on screen again, in this web view and the ones that replace it (RecoveryBudget); needed again, the app ends
// (`IPageView.EndApp`): no loop of sign-ins or web views.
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
/// A script the bridge sent: the number of the values it carries (<paramref name="Number"/>, a <c>hello</c>'s or a
/// change's), how many navigations had started (<paramref name="Navigations"/>) and whether one was under way
/// (<paramref name="Navigating"/>), so its failure tells a script a later one superseded, and one a navigation aborted,
/// from one that failed for the document there.
/// </summary>
public readonly record struct ScriptSent(long Number, int Navigations, bool Navigating);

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
	/// <summary>How many sign-ins started.</summary>
	int signIns;

	/// <summary>How many navigations of the top-level document started in this web view.</summary>
	int navigationsStarted;

	/// <summary>The number of the latest <c>hello</c> the model sent (0: none yet).</summary>
	long lastHello;

	/// <summary>
	/// The number of the <c>hello</c> sent for a script's failure, until the page answers it or another <c>hello</c> is
	/// sent: what fails with or after it is left to the cover's fallback, so a document whose scripts keep failing is
	/// asked once, not in a loop.
	/// </summary>
	long? retriedAt;

	/// <summary>
	/// Whether a script failed while a navigation was under way and no <c>hello</c> was sent since: the document is
	/// asked again once no navigation is under way, if it is still there.
	/// </summary>
	bool missed;

	/// <summary>What the window shows: changed only through <see cref="Handle"/>.</summary>
	public WindowState State { get; private set; } = new WindowState.SigningIn();

	/// <summary>Whether the model is closed: nothing it still hears or does changes the window.</summary>
	public bool Closed => closed.IsCancellationRequested;

	/// <summary>
	/// The script with the values numbered <paramref name="number"/>, sent now (PageHost hands it back with the script's
	/// failure).
	/// </summary>
	public ScriptSent Sending(long number) => new(number, navigationsStarted, Navigating);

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
	/// with that number or a later one (kept while the latest navigation is under way).
	/// </summary>
	public void ContentLoading(ulong id, bool errorPage, string uri)
	{
		if (Closed) return;
		// A document of the Pi: on its origin, and no error page (WebView2's never says ready, nor does an `about:` page,
		// which the window lets load).
		bool piDocument = !errorPage && PiOrigin.Contains(uri, State.TrustedOrigin);
		navigations.Committed(id);
		Handle(new WindowEvent.Committed(piDocument, navigations.IsLatest(id)));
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
		// The document a navigation aborted a script of stays once none is under way: it gets a fresh `hello` now (a
		// commit's own would have sent one), unless the page ended the handshake meanwhile (a `bye`, another version) or
		// a sign-in started.
		if (missed && !Navigating)
		{
			missed = false;
			if (Handshaking) SendHello();
		}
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
				// The page answered the retry: its scripts reach it, and a later failure may be asked again (a ready of no
				// handshake changes nothing: the next one starts with a `hello`, which clears it too).
				if (ready.Sequence >= retriedAt) retriedAt = null;
				Handle(new WindowEvent.Ready(ready.Sequence));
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
	/// The script <paramref name="sent"/> failed: a browser gone retires the model. For the document there, while a
	/// handshake with it stands, a failure of the latest <c>hello</c> or the latest change gets a fresh <c>hello</c>:
	/// one a navigation aborted, at the navigation's end, as often as navigations abort them; any other once, until the
	/// page answers it or another <c>hello</c> is sent.
	/// </summary>
	public void ScriptFailed(ScriptSent sent)
	{
		if (Closed) return;
		if (view.BrowserGone)
		{
			Retire();
			return;
		}
		// A later `hello` carried what it carried (also the one a new document or a sign-in's got; the page may have
		// answered it since, and its own failure counts), and so did a later change, unless this is a `hello` (a change
		// is no handshake); or the page ended the handshake (a `bye`, another version) or none began.
		if (!Handshaking || sent.Number < lastHello || (sent.Number > lastHello && sent.Number < view.LatestNumber))
			return;
		// WebView2 aborts a script when a navigation starts or while one is under way: nothing failed for the document.
		// The commit that comes asks its own; a navigation that ends without one leaves this document, which is asked
		// then (now, if it ended already). Each such `hello` needs a navigation that ends without a commit: no loop.
		if (sent.Navigating || sent.Navigations != navigationsStarted)
		{
			if (Navigating) missed = true;
			else SendHello();
			return;
		}
		// The `hello` sent for a failure before failed too, or what was sent after it: left to the fallback.
		if (sent.Number >= retriedAt) return;
		Retry();
	}

	/// <summary>
	/// Sends the document there a fresh <c>hello</c> for a script's failure: the last until it is answered.
	/// </summary>
	void Retry()
	{
		SendHello();
		retriedAt = lastHello;
	}

	/// <summary>
	/// Sends the document there the app's <c>hello</c> with a new number and tells the state machine; nothing without
	/// values or a Pi trusted. It carries what a failed script carried: a retry before is the page's to answer anew, and
	/// a script a navigation aborted needs no <c>hello</c> of its own any more.
	/// </summary>
	void SendHello()
	{
		if (view.TakeNumber() is not { } number) return;
		lastHello = number;
		retriedAt = null;
		missed = false;
		view.SendHello(number);
		Handle(new WindowEvent.Said(number));
	}

	/// <summary>
	/// The owner link's load was refused (<paramref name="error"/>): a browser gone retires the model, anything else
	/// signs in again from the next turn, once the sign-in under way (whose load it was) is done, unless another started
	/// meanwhile (the page's process ended) or another navigation brought a document of the Pi. It spends the window's
	/// budget (RecoveryBudget): needed again before a page was shown, the app ends instead.
	/// </summary>
	void LoadRefused(Exception error)
	{
		if (view.BrowserGone)
		{
			Retire();
			return;
		}
		Watch(SignInAgainAsync(signIns, error));
	}

	async Task SignInAgainAsync(int refusedIn, Exception error)
	{
		await Task.Yield();
		await signingIn;
		// Another sign-in started meanwhile (the page's process ended), or a document of the Pi committed meanwhile by
		// another navigation and no navigation is under way: it is asked, and loading anew would navigate away from it.
		if (Closed || refusedIn != signIns ||
			State is WindowState.Shown or WindowState.Loading { Document: true, Navigation: NavigationState.None })
			return;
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
		signIns++;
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
