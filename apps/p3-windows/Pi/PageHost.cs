// One web view showing the Pi's page, and everything that lives and dies with it: the host bridge into it, the channel
// to the Pi, the sign-in, what the window shows (WindowState in Pi.Core) and its navigation, message and process
// events. The window (PiWindow.xaml.cs) measures, draws the cover and marks the caption; it makes a new PageHost when
// WebView2's browser process ended. A host that is closed (the window closed, or its browser process ended) changes
// nothing more: its late events are dropped and its unfinished work ends quietly.
//
// It signs in: it asks the channel for the Pi's address and an owner link (again every second while no Pi answers: the
// app never starts one) and loads the link once the window's safe areas are in place for the first document, so the
// page's first layout has them. Every event goes through the window's state machine, which says what the window shows
// and what to do next (load the owner link, forget the page's controls). After a document committed, the host asks it
// for `ready` with `show`: the values again with a new number; the window shows the document once it said `ready` in
// the app's version with that number or a later one (the values with it are on screen), and takes its controls only
// with such a number. When the page's process ends or the Pi goes away it signs in again with a fresh owner link (the
// one before is used up). One sign-in at a time.
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;
using Pi.Core;
using Windows.System;
using Windows.UI;
using Rect = Pi.Core.Rect;

namespace Pi;

/// <summary>What the window hears from its page: what it shows, the page's controls, the web view gone.</summary>
/// <param name="State">What the window shows now (the cover in every state but shown).</param>
/// <param name="Controls">
/// The page's controls in the titlebar area (none while the current document reported none).
/// </param>
/// <param name="Gone">WebView2's browser process ended: this web view is closed and shows nothing more.</param>
sealed record PageEvents(Action<WindowState> State, Action<IReadOnlyList<Rect>> Controls, Action<PageHost> Gone);

/// <summary>One web view showing the Pi's page.</summary>
sealed class PageHost
{
	readonly PageEvents events;
	readonly CancellationTokenSource closed = new();
	readonly NavigationIds navigations = new();
	/// <summary>What the window shows: changed only through <see cref="Handle"/>.</summary>
	WindowState state = new WindowState.SigningIn();
	/// <summary>
	/// The channel to the Pi: the stand-in until p3 runs on Windows (ERNDL-1059), then p3's command channel.
	/// </summary>
	readonly StandInChannel channel = new();
	CoreWebView2? core;
	WebViewBridge? bridge;
	SafeAreas? areas;
	/// <summary>The sign-in under way, or the last one.</summary>
	Task signingIn = Task.CompletedTask;
	/// <summary>How many sign-ins started: a load of an earlier one's owner link is dropped.</summary>
	int signIns;

	/// <summary>The web view, in the page's background colour until the page draws.</summary>
	public WebView2 View { get; }

	/// <summary>A web view not started yet (<see cref="StartAsync"/>), painted <paramref name="background"/>.</summary>
	public PageHost(Color background, PageEvents events)
	{
		View = new WebView2 { DefaultBackgroundColor = background };
		this.events = events;
	}

	/// <summary>Starts the web view in <paramref name="environment"/>, then signs in.</summary>
	public async Task StartAsync(Task<CoreWebView2Environment> environment)
	{
		try
		{
			var ready = await environment;
			if (closed.IsCancellationRequested) return;
			// The Pi's own profile in the app's user data folder: no Pi receives another's cookies (PiProfile).
			var options = ready.CreateCoreWebView2ControllerOptions();
			options.ProfileName = PiProfile.Name(channel.Key);
			// Persistent: the Pi's sign-in and the page's storage outlive the run.
			options.IsInPrivateModeEnabled = false;
			await View.EnsureCoreWebView2Async(ready, options);
		}
		catch (Exception) when (closed.IsCancellationRequested)
		{
			// Closed while it started (the window closed in its first moments).
			return;
		}
		if (closed.IsCancellationRequested) return;
		core = View.CoreWebView2;
		// Page zoom stays 1 (the safe areas are the page's CSS pixels); no browser chrome.
		core.Settings.IsZoomControlEnabled = false;
		core.Settings.IsPinchZoomEnabled = false;
		core.Settings.IsSwipeNavigationEnabled = false;
		core.Settings.IsStatusBarEnabled = false;
		bridge = new WebViewBridge(core);
		if (areas is not null) bridge.Update(areas);
		channel.Serve(core);
		core.NavigationStarting += OnNavigationStarting;
		core.NewWindowRequested += OnNewWindowRequested;
		core.LaunchingExternalUriScheme += (_, args) => args.Cancel = true;
		core.ContentLoading += OnContentLoading;
		core.NavigationCompleted += OnNavigationCompleted;
		core.WebMessageReceived += OnWebMessage;
		core.ProcessFailed += OnProcessFailed;
		SignIn();
	}

	/// <summary>The window's safe areas changed: to the page, and the owner link loaded if it waited for them.</summary>
	public void Update(SafeAreas areas)
	{
		if (closed.IsCancellationRequested) return;
		bool first = this.areas is null;
		this.areas = areas;
		bridge?.Update(areas);
		if (first) Handle(new WindowEvent.Measured());
	}

	/// <summary>
	/// Takes <paramref name="event"/> through the window's state machine, tells the window, and does the effects.
	/// </summary>
	void Handle(WindowEvent @event)
	{
		var (next, effects) = WindowStates.Next(state, @event);
		state = next;
		if (state is WindowState.Shown) navigations.DocumentShown();
		events.State(state);
		foreach (var effect in effects)
		{
			switch (effect)
			{
				case WindowEffect.Load load:
					Run.Unawaited(LoadAsync(load.Link));
					break;
				case WindowEffect.ClearControls:
					events.Controls([]);
					break;
			}
		}
	}

	/// <summary>Ends this web view: nothing it still does or hears changes the window from now on.</summary>
	public void Close()
	{
		closed.Cancel();
		View.Close();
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
		bridge!.Origin = null;
		Handle(new WindowEvent.SignInStarted());
		PiConnection found;
		while (true)
		{
			try
			{
				found = await channel.ConnectAsync(closed.Token);
				break;
			}
			catch (OperationCanceledException)
			{
				return;
			}
			catch (Exception)
			{
				// No Pi answers yet (a trust boundary: whatever the channel met); ask again.
				Handle(new WindowEvent.NoPi());
				try
				{
					await Task.Delay(TimeSpan.FromSeconds(1), closed.Token);
				}
				catch (OperationCanceledException)
				{
					return;
				}
			}
		}
		bridge.Origin = found.Origin;
		// What the web view did while the channel answered (an `about:` page) is no navigation of this sign-in.
		navigations.Forget();
		Handle(new WindowEvent.SignedIn(found.Origin, found.OwnerLink, areas is not null));
	}

	/// <summary>
	/// Loads the owner link <paramref name="link"/> once the first document's safe areas are in place.
	/// </summary>
	async Task LoadAsync(Uri link)
	{
		int signIn = signIns;
		try
		{
			await bridge!.InstalledAsync();
		}
		catch (Exception)
		{
			// A newer sign-in loads its own link.
			if (signIn != signIns) return;
			// WebView2 fails a script's install when its browser process ended, and may say so before ProcessFailed
			// retires this host: wait a moment for that. A failure with the web view alive ends the app (Run.Unawaited).
			try
			{
				await Task.Delay(TimeSpan.FromSeconds(1), closed.Token);
			}
			catch (OperationCanceledException)
			{
				return;
			}
			throw;
		}
		// A sign-in started meanwhile (the page's process ended under the install) loads its own link.
		if (!closed.IsCancellationRequested && signIn == signIns) core!.Navigate(link.ToString());
	}

	void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
	{
		if (closed.IsCancellationRequested) return;
		var decision = PageNavigation.Decide(args.Uri, state.TrustedOrigin);
		if (decision == Navigation.Allow)
		{
			navigations.Started(args.NavigationId);
			Handle(new WindowEvent.NavigationStarted());
			return;
		}
		args.Cancel = true;
		// Only a person's click opens another app; a page's script does not.
		if (decision == Navigation.OpenOutside && args.IsUserInitiated) OpenOutside(args.Uri);
	}

	void OnNewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
	{
		args.Handled = true;
		if (closed.IsCancellationRequested || !args.IsUserInitiated) return;
		if (PageNavigation.DecideNewWindow(args.Uri) == Navigation.OpenOutside) OpenOutside(args.Uri);
	}

	/// <summary>
	/// Opens <paramref name="uri"/> in the person's default app for it; one that fails to open changes nothing here.
	/// </summary>
	static void OpenOutside(string uri) => _ = Launcher.LaunchUriAsync(new Uri(uri));

	/// <summary>
	/// A new document committed: ask it for ready with the current values and a new number (<c>show</c>), and cover it
	/// until it said ready with that number or a later one.
	/// </summary>
	void OnContentLoading(CoreWebView2 sender, CoreWebView2ContentLoadingEventArgs args)
	{
		if (closed.IsCancellationRequested) return;
		navigations.Committed(args.NavigationId);
		// The number is the show's, sent on every commit. The window takes it as the number the document's messages must
		// reach only for a document of the latest navigation that is no error page (WebView2's never says ready).
		var document = bridge!.Show();
		bool counts = navigations.IsLatest(args.NavigationId) && !args.IsErrorPage;
		Handle(new WindowEvent.Committed(counts ? document : null));
	}

	void OnNavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args)
	{
		if (closed.IsCancellationRequested) return;
		bool latest = navigations.IsLatest(args.NavigationId);
		bool unreachable = !args.IsSuccess && Unreachable(args.WebErrorStatus);
		// Also for a replaced navigation: it may be the one that committed the document there.
		if (unreachable) navigations.Failed(args.NavigationId);
		// Also after a commit of the latest navigation, which already ended the wait (then nothing changes); after an
		// error page's or a replaced navigation's commit, which left the navigation under way, the latest navigation's
		// end ends it; and for a navigation within the document, which commits nothing.
		Handle(new WindowEvent.NavigationEnded(!latest));
		if (WindowStates.LostThePi(state, latest && unreachable, navigations.DocumentCutOff)) SignIn();
	}

	/// <summary>
	/// Whether a failed load means the Pi is gone (not a load the page or the app cancelled, not an HTTP error).
	/// </summary>
	static bool Unreachable(CoreWebView2WebErrorStatus status) => status is CoreWebView2WebErrorStatus.CannotConnect
		or CoreWebView2WebErrorStatus.ConnectionAborted or CoreWebView2WebErrorStatus.ConnectionReset
		or CoreWebView2WebErrorStatus.Disconnected or CoreWebView2WebErrorStatus.HostNameNotResolved
		or CoreWebView2WebErrorStatus.ServerUnreachable or CoreWebView2WebErrorStatus.Timeout;

	/// <summary>
	/// A message of the top-level document (WebView2 delivers no frame's here), taken from the Pi's origin only; its
	/// controls only with the current document's number or a later one.
	/// </summary>
	void OnWebMessage(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
	{
		if (closed.IsCancellationRequested || !PiOrigin.Contains(args.Source, state.TrustedOrigin)) return;
		switch (PageMessage.Parse(args.WebMessageAsJson))
		{
			case PageMessage.Hello hello:
				Handle(new WindowEvent.Hello(hello.Version));
				break;
			case PageMessage.Ready ready:
				Handle(new WindowEvent.Ready(ready.Sequence));
				break;
			case PageMessage.Controls reported when state.TakesControls(reported.Sequence):
				events.Controls(reported.Rects);
				break;
		}
	}

	/// <summary>
	/// The page's process ended: sign in again with a fresh owner link. The browser's ended: this view is gone.
	/// </summary>
	void OnProcessFailed(CoreWebView2 sender, CoreWebView2ProcessFailedEventArgs args)
	{
		if (closed.IsCancellationRequested) return;
		switch (args.ProcessFailedKind)
		{
			case CoreWebView2ProcessFailedKind.RenderProcessExited:
				SignIn();
				break;
			case CoreWebView2ProcessFailedKind.BrowserProcessExited:
				// Retired at once, so the work it still has under way ends quietly; the window closes and replaces it.
				closed.Cancel();
				events.Gone(this);
				break;
		}
	}
}
