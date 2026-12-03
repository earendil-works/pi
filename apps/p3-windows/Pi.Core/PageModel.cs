// The window's model of its page: what one web view hears, without WebView2 (`Pi/PageHost.cs` is the web view and
// tells this model every event), taken through the window's state machine (WindowState.cs) and the navigation ids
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
// WebView2 may report the failure before or after `ProcessFailed`, and either order retires it once); a script sent
// before a later commit or sign-in had nowhere to run, and one a navigation aborted is the next document's business, or
// asked again, spending nothing, if none comes. A script that failed for the current document is followed by a new
// `hello` (once per document): the current values, and the pointer again. A failed load or a script failing twice
// signs in again, which loads the page anew. Each recovery is made once until a page is on screen again, in this web
// view and the ones that replace it (RecoveryBudget); needed again, the app ends (`IPageView.EndApp`): no loop of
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
/// What a script was sent to: the document there then (<paramref name="Generation"/>), how many navigations had started
/// (<paramref name="Navigations"/>) and whether one was under way (<paramref name="Navigating"/>), and how many
/// <c>hello</c>s the model had sent (<paramref name="Hellos"/>), so its failure tells a document replaced since from a
/// navigation that may have aborted it, and a script a later <c>hello</c> superseded from one that still counts.
/// </summary>
public readonly record struct ScriptSent(int Generation, int Navigations, bool Navigating, int Hellos);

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

	/// <summary>
	/// How many documents committed and sign-ins started in this web view: a script sent before the latest of them was
	/// for a document replaced since.
	/// </summary>
	int generation;

	/// <summary>How many navigations of the top-level document started in this web view.</summary>
	int navigationsStarted;

	/// <summary>How many <c>hello</c>s the model sent in this web view (the one being sent counted already).</summary>
	int hellosSent;

	/// <summary>
	/// How many documents became the window's in this web view (<see cref="Handle"/>): at a commit that counts, at an
	/// adoption, or by their own <c>ready</c> to the latest <c>hello</c>.
	/// </summary>
	int documentsCounted;

	/// <summary>
	/// How many handshakes the page started in this web view (its <c>hello</c> in the app's version): a bridge that
	/// started again in the same document, answered with the current values.
	/// </summary>
	int handshakes;

	/// <summary>
	/// What a failure that asked the window to sign in again happened in, until that recovery ran (RecoverAsync): as
	/// long as no sign-in started after it, no new document counted since and, for a script's failure, no document
	/// committed since and the page neither started a new handshake nor ended its own, it is pending, also when a page
	/// came on screen meanwhile (the failure is not repaired by that). A new document, or the page's bridge started
	/// again, is a fresh start: the recovery would navigate away from it; a bridge removed leaves the page covered until
	/// the person reloads.
	/// </summary>
	FailureCause? recoveryPending;

	/// <summary>
	/// The sign-ins started and the documents counted when a call failed, and, if a script failed (a load that failed
	/// has none), the document there and the page's handshakes then.
	/// </summary>
	readonly record struct FailureCause(int SignIns, int Documents, ScriptCause? Script);

	/// <summary>The document a failed script was for (its generation) and the page's handshakes then.</summary>
	readonly record struct ScriptCause(int Generation, int Handshakes);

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
	public ScriptSent Sending => new(generation, navigationsStarted, Navigating, hellosSent);

	/// <summary>
	/// Whether a handshake with the document there stands: shown, or a <c>hello</c> asked whose <c>ready</c> counts.
	/// </summary>
	bool Handshaking => State is WindowState.Shown or WindowState.Loading { Asked: not null };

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
		generation++;
		// A document of the Pi: on its origin, and no error page (WebView2's never says ready, nor does an `about:` page,
		// which the window lets load).
		bool piDocument = !errorPage && PiOrigin.Contains(uri, State.TrustedOrigin);
		navigations.Committed(id, piDocument);
		// Only a document of the Pi the latest navigation committed is the window's, or one another navigation (a
		// replaced one, or one an earlier sign-in started) committed after the latest ended without a document of its
		// own (a download, a cancel), with no navigation under way: nothing else would ever show it. Asked once, by the
		// commit's own `hello`.
		Handle(new WindowEvent.Committed(piDocument && (navigations.IsLatest(id) || !Navigating)));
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
		// A replaced navigation's document stays: it is the window's now.
		if (WindowStates.Adopts(State, navigations)) Handle(new WindowEvent.Adopted());
		// The document a script missed while the navigation was under way stays too: it gets a fresh `hello`, which
		// spends nothing (the navigation aborted the script, nothing failed); only that `hello` failing counts. Not once
		// the page ended the handshake (a `bye`, another version): nothing asks it then.
		if (latest && missed == generation)
		{
			missed = null;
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
				handshakes++;
				Handle(new WindowEvent.Hello());
				break;
			// Only from a document of the Pi committed since the sign-in: the one before it may still be there, after an
			// owner link's load that ended without a document, and say hello and ready.
			case PageReading.Take { Message: PageMessage.Ready ready } when navigations.DocumentAskable:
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
	/// A script sent when the model was at <paramref name="sent"/> (<see cref="Sending"/> then) failed with
	/// <paramref name="error"/>.
	/// </summary>
	public void ScriptFailed(Exception error, ScriptSent sent)
	{
		if (Closed) return;
		if (view.BrowserGone)
		{
			Retire();
			return;
		}
		// The document it was for went away meanwhile.
		if (sent.Generation != generation) return;
		// Sent before the latest `hello` to this document, whatever it was sent for: superseded by it (the `hello`
		// carried the current values and gave the pointer again, and the page may have answered it since; its own
		// failure counts), whatever navigation came between.
		if (sent.Hellos < hellosSent) return;
		// The page ended the handshake since (a `bye`, another version) or none began: nothing to ask again.
		if (!Handshaking) return;
		// WebView2 aborts a script when a navigation starts or while one is under way: the commit that comes asks its own
		// document; a navigation that ends without one leaves this document, which is asked again then, or now if it
		// ended before the failure came (one under way when the script was sent, or started since). Either way a fresh
		// `hello`, which spends nothing: a navigation may have aborted the script, nothing else failed.
		if (Navigating)
		{
			missed = generation;
			return;
		}
		if (sent.Navigating || sent.Navigations != navigationsStarted)
		{
			SendHello();
			return;
		}
		// The document there missed values, a `hello` it was to answer or a pointer: it gets the current values again
		// with a new number, whose ready counts for it as the one it missed would have, and the pointer again. Once per
		// document; a second failure signs in again.
		if (askedAfterFailure == generation)
		{
			Failed(error, new ScriptCause(generation, handshakes));
			return;
		}
		askedAfterFailure = generation;
		SendHello();
	}

	/// <summary>
	/// Sends the document there the app's <c>hello</c> with a new number, counted, and tells the state machine; nothing
	/// without values or a Pi trusted. A script missed while a navigation was under way needs no <c>hello</c> of its own
	/// any more.
	/// </summary>
	void SendHello()
	{
		if (view.TakeNumber() is not { } number) return;
		hellosSent++;
		missed = null;
		view.SendHello(number);
		Handle(new WindowEvent.Said(number));
	}

	/// <summary>
	/// A current call failed with <paramref name="error"/> (a <paramref name="script"/>, or a load: none): a browser
	/// gone retires the model, anything else signs in again from the next turn (RecoverAsync). Failures while that
	/// sign-in has not started are its own cause's (several scripts in flight, for the same sign-in and document).
	/// </summary>
	void Failed(Exception error, ScriptCause? script)
	{
		if (view.BrowserGone)
		{
			Retire();
			return;
		}
		var cause = new FailureCause(signIns, documentsCounted, script);
		if (recoveryPending == cause) return;
		recoveryPending = cause;
		Watch(RecoverAsync(cause, error));
	}

	/// <summary>
	/// Signs in again from the next turn for the failure <paramref name="error"/> of <paramref name="cause"/>: a failure
	/// the sign-in under way met (its owner link's load) leaves it, and a sign-in under way would not start another. A
	/// sign-in that started meanwhile (the page's process ended) is the recovery: no second one; so is a new document
	/// that counted meanwhile, or, for a script, a document that committed meanwhile (the script's is gone), a handshake
	/// the page started again (its bridge restarted and got the current values) or ended (its bridge removed), and a
	/// later failure's recovery replaces this one. Only a recovery that signs in spends the window's budget
	/// (RecoveryBudget): needed again before a page was shown, the app ends instead.
	/// </summary>
	async Task RecoverAsync(FailureCause cause, Exception error)
	{
		await Task.Yield();
		await signingIn;
		if (Closed || recoveryPending != cause) return;
		recoveryPending = null;
		if (cause.SignIns != signIns || cause.Documents != documentsCounted) return;
		// A script's failure, once its document is gone, or the page started a handshake again or ended its own (a `bye`,
		// another version: its bridge removed, covered until the person reloads, ERNDL-1474, section 5).
		if (cause.Script is { } script &&
			(script.Generation != generation || script.Handshakes != handshakes || !Handshaking))
			return;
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
		if (@event is WindowEvent.Committed { Counts: true } ||
			(State is WindowState.Loading { Counts: false } &&
				next is WindowState.Loading { Counts: true } or WindowState.Shown))
			documentsCounted++;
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
			Failed(error, null);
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
}
