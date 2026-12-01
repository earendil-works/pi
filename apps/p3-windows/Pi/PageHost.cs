// One web view showing the Pi's page, and everything that lives and dies with it: the host bridge into it
// (WebViewBridge.cs) and WebView2's navigation, message and process events, each told to the window's model of the page
// (PageModel in Pi.Core), which signs in, says what the window shows and decides what to do. This is the model's view:
// it does what the model asks with WebView2. The window (PiWindow.xaml.cs) measures, draws the cover and marks the
// caption; it makes a new PageHost when WebView2's browser process ended. A host that is closed (the window closed, or
// its browser process ended) changes nothing more: its late events are dropped and its unfinished work ends quietly.
//
// Whether the browser process ended is read from the process itself (held by its handle from the web view's start),
// never guessed from time: WebView2 may fail a call because it ended before it raises `ProcessFailed`, and a browser
// that ends while the web view starts is never told by `ProcessFailed` at all.
using System.Diagnostics;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;
using Pi.Core;
using Windows.System;
using Windows.UI;

namespace Pi;

/// <summary>What the window hears from its page: what it shows, the page's controls, the web view gone.</summary>
/// <param name="State">What the window shows now (the cover in every state but shown).</param>
/// <param name="Controls">
/// The page's controls in the titlebar area (none while the current document reported none).
/// </param>
/// <param name="Gone">WebView2's browser process ended: this web view is closed and shows nothing more.</param>
sealed record PageEvents(Action<WindowState> State, Action<IReadOnlyList<CssRect>> Controls, Action<PageHost> Gone);

/// <summary>One web view showing the Pi's page.</summary>
sealed class PageHost : IPageView
{
	readonly PageEvents events;
	readonly PageModel model;
	/// <summary>What the Pi's channel needs in the web view before it signs in (the stand-in serves its page).</summary>
	readonly Action<CoreWebView2> prepare;
	/// <summary>The Pi's profile key (PiProfile), from its channel.</summary>
	readonly string key;
	CoreWebView2? core;
	WebViewBridge? bridge;
	SafeAreas? areas;
	/// <summary>The id of WebView2's browser process, once known; its handle while it could be opened.</summary>
	uint? browserId;
	Process? browser;

	/// <summary>The web view, in the page's background colour until the page draws.</summary>
	public WebView2 View { get; }

	/// <summary>What the window shows now.</summary>
	public WindowState State => model.State;

	/// <summary>
	/// A web view not started yet (<see cref="StartAsync"/>), painted <paramref name="background"/>, for the Pi at the
	/// other end of <paramref name="channel"/>, which <paramref name="prepare"/> makes ready in the web view.
	/// </summary>
	public PageHost(Color background, IPiChannel channel, Action<CoreWebView2> prepare, PageEvents events)
	{
		View = new WebView2 { DefaultBackgroundColor = background };
		this.events = events;
		this.prepare = prepare;
		key = channel.Key;
		model = new PageModel(channel, this, TimeSpan.FromSeconds(1));
	}

	/// <summary>Starts the web view in <paramref name="environment"/>, then signs in.</summary>
	public async Task StartAsync(Task<CoreWebView2Environment> environment)
	{
		var ready = await environment;
		if (model.Closed) return;
		if (ready.GetProcessInfos().FirstOrDefault(info => info.Kind == CoreWebView2ProcessKind.Browser) is { } info)
			Hold((uint)info.ProcessId);
		try
		{
			await View.EnsureCoreWebView2Async(ready, PiWebView.ControllerOptions(ready, key));
		}
		catch (Exception) when (model.Closed)
		{
			// Closed while it started (the window closed in its first moments).
			return;
		}
		catch (Exception) when (BrowserExited)
		{
			// Its browser ended while it started (Astra, review round 1).
			model.BrowserExited();
			return;
		}
		if (model.Closed) return;
		core = View.CoreWebView2;
		Hold(core.BrowserProcessId);
		core.ProcessFailed += OnProcessFailed;
		// One that ended before ProcessFailed was subscribed is never told by it (Astra, review round 1).
		if (BrowserExited)
		{
			model.BrowserExited();
			return;
		}
		// Page zoom stays 1 (the safe areas are the page's CSS pixels); no browser chrome.
		core.Settings.IsZoomControlEnabled = false;
		core.Settings.IsPinchZoomEnabled = false;
		core.Settings.IsSwipeNavigationEnabled = false;
		core.Settings.IsStatusBarEnabled = false;
		bridge = new WebViewBridge(core, ObserveScript, ObserveInstall);
		if (areas is not null) bridge.Update(areas);
		prepare(core);
		core.NavigationStarting += OnNavigationStarting;
		core.NewWindowRequested += OnNewWindowRequested;
		// A link in a frame, a redirect or a script's navigation to another app's scheme never reaches NavigationStarting
		// as one this window decides: WebView2 asks here, and the app opens no other app but on a person's click.
		core.LaunchingExternalUriScheme += (_, args) => args.Cancel = true;
		core.ContentLoading += OnContentLoading;
		core.NavigationCompleted += OnNavigationCompleted;
		core.WebMessageReceived += OnWebMessage;
		model.Start();
	}

	/// <summary>The window's safe areas changed: to the page, and the owner link loaded if it waited for them.</summary>
	public void Update(SafeAreas measured)
	{
		if (model.Closed) return;
		areas = measured;
		bridge?.Update(measured);
		model.Measured();
	}

	/// <summary>Ends this web view: nothing it still does or hears changes the window from now on.</summary>
	public void Close()
	{
		model.Close();
		View.Close();
		browser?.Dispose();
	}

	/// <summary>Holds WebView2's browser process <paramref name="id"/> by its handle, if it still runs.</summary>
	void Hold(uint id)
	{
		if (browserId == id) return;
		browser?.Dispose();
		browserId = id;
		try
		{
			browser = Process.GetProcessById((int)id);
		}
		catch (ArgumentException)
		{
			// It ended already.
			browser = null;
		}
	}

	/// <inheritdoc/>
	public bool BrowserExited => browserId is not null && (browser is null || browser.HasExited);

	/// <inheritdoc/>
	public void Show(WindowState state) => events.State(state);

	/// <inheritdoc/>
	public void Controls(IReadOnlyList<CssRect> controls) => events.Controls(controls);

	/// <inheritdoc/>
	public void Trust(Uri? origin) => bridge!.Trust(origin);

	/// <inheritdoc/>
	public long? AskForReady() => bridge!.Show();

	/// <inheritdoc/>
	public Task InstalledAsync() => bridge!.InstalledAsync();

	/// <inheritdoc/>
	public void Navigate(Uri link) => core!.Navigate(link.ToString());

	/// <inheritdoc/>
	public void Gone() => events.Gone(this);

	/// <summary>Tells the model if the script <paramref name="sent"/> fails, with the document it was sent to.</summary>
	async void ObserveScript(Task sent)
	{
		int commits = model.Commits;
		try
		{
			await sent;
		}
		catch (Exception error)
		{
			model.ScriptFailed(error, commits);
		}
	}

	/// <summary>Tells the model if the install <paramref name="installing"/> fails.</summary>
	async void ObserveInstall(Task installing)
	{
		try
		{
			await installing;
		}
		catch (Exception error)
		{
			model.InstallFailed(error);
		}
	}

	void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
	{
		var decision = model.NavigationStarting(args.NavigationId, args.Uri);
		if (decision == Navigation.Allow) return;
		args.Cancel = true;
		// Only a person's click opens another app; a page's script does not.
		if (decision == Navigation.OpenOutside && args.IsUserInitiated) OpenOutside(args.Uri);
	}

	void OnNewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
	{
		args.Handled = true;
		if (model.Closed || !args.IsUserInitiated) return;
		if (PageNavigation.DecideNewWindow(args.Uri) == Navigation.OpenOutside) OpenOutside(args.Uri);
	}

	/// <summary>
	/// Opens <paramref name="uri"/> in the person's default app for it; one that fails to open changes nothing here.
	/// </summary>
	static void OpenOutside(string uri) => _ = Launcher.LaunchUriAsync(new Uri(uri));

	void OnContentLoading(CoreWebView2 sender, CoreWebView2ContentLoadingEventArgs args) =>
		model.ContentLoading(args.NavigationId, args.IsErrorPage);

	void OnNavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args) =>
		model.NavigationCompleted(args.NavigationId, !args.IsSuccess && Unreachable(args.WebErrorStatus));

	/// <summary>
	/// Whether a failed load means the Pi is gone (not a load the page or the app cancelled, not an HTTP error).
	/// </summary>
	static bool Unreachable(CoreWebView2WebErrorStatus status) => status is CoreWebView2WebErrorStatus.CannotConnect
		or CoreWebView2WebErrorStatus.ConnectionAborted or CoreWebView2WebErrorStatus.ConnectionReset
		or CoreWebView2WebErrorStatus.Disconnected or CoreWebView2WebErrorStatus.HostNameNotResolved
		or CoreWebView2WebErrorStatus.ServerUnreachable or CoreWebView2WebErrorStatus.Timeout;

	/// <summary>A message of the top-level document (WebView2 delivers no frame's here).</summary>
	void OnWebMessage(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args) =>
		model.Message(args.Source, args.WebMessageAsJson);

	/// <summary>
	/// The page's process ended: the model signs in again with a fresh owner link. The browser's ended: this view is
	/// gone.
	/// </summary>
	void OnProcessFailed(CoreWebView2 sender, CoreWebView2ProcessFailedEventArgs args)
	{
		switch (args.ProcessFailedKind)
		{
			case CoreWebView2ProcessFailedKind.RenderProcessExited:
				model.RendererExited();
				break;
			case CoreWebView2ProcessFailedKind.BrowserProcessExited:
				model.BrowserExited();
				break;
		}
	}
}
