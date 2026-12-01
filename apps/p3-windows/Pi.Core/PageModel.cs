// The window's model of its page: what one web view hears, without WebView2 (`Pi/PageHost.cs` is the web view and
// tells this model every event), taken through the window's state machine (WindowState.cs) and the navigation ids
// (NavigationIds.cs), and what the web view does next (`IPageView`). It lives and dies with its web view: once closed
// (the window closed, or WebView2's browser process ended) it changes nothing more, its late events are dropped and its
// unfinished work ends quietly.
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
// `ProcessFailed`, and either order retires it once); a script sent to a document a commit replaced since had nowhere
// to run. Anything else is no failure WebView2 documents (a script's own error comes back as its result): it ends the
// app (`Pi/Run.cs`).
using System.Runtime.ExceptionServices;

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

	/// <summary>This web view is gone (its browser process ended): the window makes another.</summary>
	void Gone();
}

/// <summary>The window's model of the page in one web view.</summary>
/// <param name="channel">The channel to the Pi.</param>
/// <param name="view">The web view.</param>
/// <param name="askAgain">How long the model waits before it asks the channel again while no Pi answers.</param>
public sealed class PageModel(IPiChannel channel, IPageView view, TimeSpan askAgain)
{
	readonly CancellationTokenSource closed = new();
	readonly NavigationIds navigations = new();
	/// <summary>Whether the window has its safe areas: the owner link loads only then.</summary>
	bool measured;
	/// <summary>The sign-in under way, or the last one.</summary>
	Task signingIn = Task.CompletedTask;
	/// <summary>How many sign-ins started: a load of an earlier one's owner link is dropped.</summary>
	int signIns;

	/// <summary>What the window shows: changed only through <see cref="Handle"/>.</summary>
	public WindowState State { get; private set; } = new WindowState.SigningIn();

	/// <summary>Whether the model is closed: nothing it still hears or does changes the window.</summary>
	public bool Closed => closed.IsCancellationRequested;

	/// <summary>
	/// How many documents committed in this web view: a script sent before the latest commit was for a document replaced
	/// since.
	/// </summary>
	public int Commits { get; private set; }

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
		if (Closed) return Navigation.Cancel;
		var decision = PageNavigation.Decide(uri, State.TrustedOrigin);
		if (decision != Navigation.Allow) return decision;
		navigations.Started(id);
		Handle(new WindowEvent.NavigationStarted());
		return decision;
	}

	/// <summary>
	/// The navigation <paramref name="id"/> committed a new document (WebView2's error page if
	/// <paramref name="errorPage"/>): it is asked for ready with the current values and a new number, and covered until
	/// it said ready with that number or a later one.
	/// </summary>
	public void ContentLoading(ulong id, bool errorPage)
	{
		if (Closed) return;
		Commits++;
		navigations.Committed(id, errorPage);
		// The number is the show's, sent on every commit. The window takes it as the number the document's messages must
		// reach only for a document of the latest navigation that is no error page (WebView2's never says ready).
		var document = view.AskForReady();
		bool counts = navigations.IsLatest(id) && !errorPage;
		Handle(new WindowEvent.Committed(counts ? document : null));
		AskAgainIfLeft();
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
		if (WindowStates.LostThePi(State, navigations)) SignIn();
		else AskAgainIfLeft();
	}

	/// <summary>
	/// Asks the document a replaced navigation committed for ready again once it stays there (the latest navigation
	/// ended without a document of its own, before or after its commit): nothing else would ever show it (Astra, review
	/// round 1).
	/// </summary>
	void AskAgainIfLeft()
	{
		if (WindowStates.AsksAgain(State, navigations) && view.AskForReady() is { } number)
			Handle(new WindowEvent.AskedAgain(number));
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

	/// <summary>The page's process ended: the window signs in again with a fresh owner link.</summary>
	public void RendererExited()
	{
		if (!Closed) SignIn();
	}

	/// <summary>WebView2's browser process ended: this model is retired and the window makes a new web view.</summary>
	public void BrowserExited() => Retire();

	/// <summary>
	/// A script sent while <paramref name="commits"/> documents had committed failed with <paramref name="error"/>.
	/// </summary>
	public void ScriptFailed(Exception error, int commits)
	{
		if (Closed) return;
		if (view.BrowserExited) Retire();
		// The document it was for went away meanwhile.
		else if (commits != Commits) return;
		else ExceptionDispatchInfo.Throw(error);
	}

	/// <summary>An install of the first values failed with <paramref name="error"/>.</summary>
	public void InstallFailed(Exception error)
	{
		if (Closed) return;
		if (view.BrowserExited) Retire();
		else ExceptionDispatchInfo.Throw(error);
	}

	/// <summary>Closes the model: nothing it still does or hears changes the window from now on.</summary>
	public void Close() => closed.Cancel();

	/// <summary>
	/// Retired at once, so the work it still has under way ends quietly; the window replaces the web view.
	/// </summary>
	void Retire()
	{
		if (Closed) return;
		closed.Cancel();
		view.Gone();
	}

	/// <summary>
	/// Takes <paramref name="event"/> through the window's state machine, tells the window, and does the effects.
	/// </summary>
	void Handle(WindowEvent @event)
	{
		var (next, effects) = WindowStates.Next(State, @event);
		State = next;
		if (State is WindowState.Shown) navigations.DocumentShown();
		view.Show(State);
		foreach (var effect in effects)
		{
			switch (effect)
			{
				case WindowEffect.Load load:
					Run.Unawaited(LoadAsync(load.Link));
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
		Run.Unawaited(signingIn);
	}

	async Task SignInAsync()
	{
		signIns++;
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
		try
		{
			await view.InstalledAsync();
		}
		catch (Exception)
		{
			// The view reported it to InstallFailed, which decided by state (Opus, Astra, review round 1).
			return;
		}
		// A sign-in started meanwhile (the page's process ended under the install) loads its own link.
		if (!Closed && signIn == signIns) view.Navigate(link);
	}

}
