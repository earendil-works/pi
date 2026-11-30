// One web view showing the Pi's page, and everything that lives and dies with it: the host bridge into it, the channel
// to the Pi, the sign-in, the cover's state (PageCover in Pi.Core) and its navigation, message and process events. The
// window (PiWindow.xaml.cs) measures, draws the cover and marks the caption; it makes a new PageHost when WebView2's
// browser process ended. A host that is closed (the window closed, or its browser process ended) changes nothing more:
// its late events are dropped and its unfinished work ends quietly.
//
// It signs in: it asks the channel for the Pi's address and an owner link (again every second while no Pi answers: the
// app never starts one) and loads the link once the window's safe areas are in place for the first document, so the
// page's first layout has them. It shows a document once its bridge said `hello` in the app's version and that it is
// `ready` (a frame of it is on screen), and takes its controls only after that hello. When the page's process ends or
// the Pi goes away it signs in again with a fresh owner link (the one before is used up). One sign-in at a time.
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;
using Pi.Core;
using Windows.System;
using Windows.UI;
using Rect = Pi.Core.Rect;

namespace Pi;

/// <summary>What the window hears from its page: whether it is shown, the page's controls, the web view gone.</summary>
/// <param name="Shown">The page is shown (<c>true</c>) or covered.</param>
/// <param name="Controls">The page's controls in the titlebar area (none while no greeted document reported any).</param>
/// <param name="Gone">WebView2's browser process ended: this web view is closed and shows nothing more.</param>
sealed record PageEvents(Action<bool> Shown, Action<IReadOnlyList<Rect>> Controls, Action<PageHost> Gone);

/// <summary>One web view showing the Pi's page.</summary>
sealed class PageHost
{
	readonly PageEvents events;
	readonly CancellationTokenSource closed = new();
	readonly PageCover cover = new();
	/// <summary>The channel to the Pi: the stand-in until p3 runs on Windows (ERNDL-1059), then p3's command channel.</summary>
	readonly StandInChannel channel = new();
	CoreWebView2? core;
	WebViewBridge? bridge;
	SafeAreas? areas;
	/// <summary>The owner link to load once the safe areas are in place; none once loaded.</summary>
	Uri? pending;
	/// <summary>The sign-in under way, or the last one.</summary>
	Task signingIn = Task.CompletedTask;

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
		this.areas = areas;
		bridge?.Update(areas);
		Run.Unawaited(LoadIfReadyAsync());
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
		cover.Lost();
		bridge!.Origin = null;
		pending = null;
		events.Shown(false);
		events.Controls([]);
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
		cover.SignedIn(found.Origin);
		bridge.Origin = found.Origin;
		pending = found.OwnerLink;
		await LoadIfReadyAsync();
	}

	/// <summary>Loads the owner link once the link is there and the first document's safe areas are in place.</summary>
	async Task LoadIfReadyAsync()
	{
		if (pending is not { } link || areas is null || bridge is null || core is null) return;
		pending = null;
		try
		{
			await bridge.InstalledAsync();
		}
		catch (Exception)
		{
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
		if (!closed.IsCancellationRequested) core.Navigate(link.ToString());
	}

	void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
	{
		if (closed.IsCancellationRequested) return;
		var decision = PageNavigation.Decide(args.Uri, cover.Origin);
		if (decision == Navigation.Allow)
		{
			cover.Starting(args.NavigationId);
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

	/// <summary>Opens <paramref name="uri"/> in the person's default app for it; one that fails to open changes nothing here.</summary>
	static void OpenOutside(string uri) => _ = Launcher.LaunchUriAsync(new Uri(uri));

	/// <summary>A new document committed: cover it until it is ready, and give it the current values again.</summary>
	void OnContentLoading(CoreWebView2 sender, CoreWebView2ContentLoadingEventArgs args)
	{
		if (closed.IsCancellationRequested) return;
		cover.Committed(args.NavigationId);
		events.Shown(cover.PageShown);
		// The new document's controls are unknown until it said hello and reported them.
		events.Controls([]);
		bridge!.Resend();
	}

	void OnNavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args)
	{
		if (closed.IsCancellationRequested) return;
		bool latest = cover.Ended(args.NavigationId);
		events.Shown(cover.PageShown);
		// Only when no greeted document stayed: a navigation that ends in a download leaves the page there, while a Pi
		// that went away left WebView2's error page, whose commit forgot the hello.
		if (latest && !args.IsSuccess && Unreachable(args.WebErrorStatus) && !cover.Greeted) SignIn();
	}

	/// <summary>Whether a failed load means the Pi is gone (not a load the page or the app cancelled, not an HTTP error).</summary>
	static bool Unreachable(CoreWebView2WebErrorStatus status) => status is CoreWebView2WebErrorStatus.CannotConnect
		or CoreWebView2WebErrorStatus.ConnectionAborted or CoreWebView2WebErrorStatus.ConnectionReset
		or CoreWebView2WebErrorStatus.Disconnected or CoreWebView2WebErrorStatus.HostNameNotResolved
		or CoreWebView2WebErrorStatus.ServerUnreachable or CoreWebView2WebErrorStatus.Timeout;

	/// <summary>
	/// A message of the top-level document (WebView2 delivers no frame's here), taken from the Pi's origin only; its
	/// controls only after its hello in the app's version.
	/// </summary>
	void OnWebMessage(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
	{
		if (closed.IsCancellationRequested || !PiOrigin.Contains(args.Source, cover.Origin)) return;
		switch (PageMessage.Parse(args.WebMessageAsJson))
		{
			case PageMessage.Hello hello:
				cover.Hello(hello.Version);
				events.Shown(cover.PageShown);
				if (!cover.Greeted) events.Controls([]);
				break;
			case PageMessage.Ready:
				cover.Ready();
				events.Shown(cover.PageShown);
				break;
			case PageMessage.Controls reported when cover.Greeted:
				events.Controls(reported.Rects);
				break;
		}
	}

	/// <summary>The page's process ended: sign in again with a fresh owner link. The browser's ended: this view is gone.</summary>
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
