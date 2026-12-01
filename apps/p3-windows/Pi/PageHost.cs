// One web view showing the Pi's page, and everything that lives and dies with it: the host bridge into it
// (WebViewBridge.cs) and WebView2's navigation, message and process events, each told to the window's model of the page
// (PageModel in Pi.Core), which signs in, says what the window shows and decides what to do. This is the model's view:
// it does what the model asks with WebView2. The window (PiWindow.xaml.cs) measures, draws the cover and marks the
// caption; it makes a new PageHost when this one is done (WebView2's browser process ended, or the model asked for a
// web view with a renderer: WebViewEnd). A host that is closed changes nothing more: its late events are dropped and
// its unfinished work ends quietly.
//
// Whether the browser process ended is read from the process itself (held by its handle from the web view's start),
// never guessed from time: WebView2 may fail a call because it ended before it raises `ProcessFailed`, and a browser
// that ends while the web view starts is never told by `ProcessFailed` at all; the environment says so too
// (`BrowserProcessExited`, once all its processes ended), from the start on.
using System.ComponentModel;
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
/// <param name="Gone">
/// This web view is done (its browser ended, or no script in place serves the Pi): it is closed and shows nothing more.
/// </param>
sealed record PageEvents(
	Action<WindowState> State, Action<IReadOnlyList<CssRect>> Controls, Action<PageHost, WebViewEnd> Gone);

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
	/// <summary>WebView2's environment, once started: it says when its browser ended.</summary>
	CoreWebView2Environment? environment;
	/// <summary>WebView2's browser process as known last: unknown, held by its handle, or found ended.</summary>
	BrowserProcess browser = new BrowserProcess.Unknown();

	/// <summary>The web view, in the page's background colour until the page draws.</summary>
	public WebView2 View { get; }

	/// <summary>What the window shows now.</summary>
	public WindowState State => model.State;

	/// <summary>
	/// A web view not started yet (<see cref="StartAsync"/>), painted <paramref name="background"/>, for the Pi at the
	/// other end of <paramref name="channel"/>, which <paramref name="prepare"/> makes ready in the web view;
	/// <paramref name="pageProcessEndedUnshown"/> carries the web view's it replaces (PageModel).
	/// </summary>
	public PageHost(
		Color background, IPiChannel channel, Action<CoreWebView2> prepare, PageEvents events,
		bool pageProcessEndedUnshown)
	{
		View = new WebView2 { DefaultBackgroundColor = background };
		this.events = events;
		this.prepare = prepare;
		key = channel.Key;
		model = new PageModel(channel, this, TimeSpan.FromSeconds(1), pageProcessEndedUnshown);
	}

	/// <summary>Whether the page's process ended and no page came on screen since (PageModel).</summary>
	public bool PageProcessEndedUnshown => model.PageProcessEndedUnshown;

	/// <summary>Starts the web view in <paramref name="started"/>, then signs in.</summary>
	public async Task StartAsync(Task<CoreWebView2Environment> started)
	{
		var ready = await started;
		if (model.Closed) return;
		environment = ready;
		ready.BrowserProcessExited += OnBrowserProcessExited;
		// From the environment's start to the web view set up, a browser that ends is caught here, wherever it ended
		// (Astra, review round 1 and the Polish review; Opus, the Polish re-review).
		try
		{
			HoldBrowser(ready);
			await View.EnsureCoreWebView2Async(ready, PiWebView.ControllerOptions(ready, key));
			if (model.Closed) return;
			core = View.CoreWebView2;
			Hold((int)core.BrowserProcessId);
			core.ProcessFailed += OnProcessFailed;
			SetUp(core);
		}
		catch (Exception) when (model.Closed)
		{
			// Closed while it started (the window closed in its first moments).
			return;
		}
		catch (Exception) when (BrowserExited)
		{
			model.BrowserExited();
			return;
		}
		// One that ended before ProcessFailed was subscribed is never told by it.
		if (BrowserExited)
		{
			model.BrowserExited();
			return;
		}
		model.Start();
	}

	/// <summary>
	/// Sets <paramref name="started"/> up: page zoom 1 (the safe areas are the page's CSS pixels), no browser chrome,
	/// the bridge, the channel's preparation and the events.
	/// </summary>
	void SetUp(CoreWebView2 started)
	{
		started.Settings.IsZoomControlEnabled = false;
		started.Settings.IsPinchZoomEnabled = false;
		started.Settings.IsSwipeNavigationEnabled = false;
		started.Settings.IsStatusBarEnabled = false;
		bridge = new WebViewBridge(started, ObserveScript, ObserveInstall);
		if (areas is not null) bridge.Update(areas);
		prepare(started);
		started.NavigationStarting += OnNavigationStarting;
		started.NewWindowRequested += OnNewWindowRequested;
		// A link in a frame, a redirect or a script's navigation to another app's scheme never reaches NavigationStarting
		// as one this window decides: WebView2 asks here, and the app opens no other app but on a person's click.
		started.LaunchingExternalUriScheme += (_, args) => args.Cancel = true;
		started.ContentLoading += OnContentLoading;
		started.NavigationCompleted += OnNavigationCompleted;
		started.WebMessageReceived += OnWebMessage;
	}

	/// <summary>
	/// Holds the browser process <paramref name="environment"/> lists; an environment that lists none has lost it. One
	/// that cannot say leaves it unknown (Astra, the Polish re-review: taken for ended, it hid the start's own error);
	/// the environment's own event still says when it ends.
	/// </summary>
	void HoldBrowser(CoreWebView2Environment environment)
	{
		IReadOnlyList<CoreWebView2ProcessInfo> processes;
		try
		{
			processes = environment.GetProcessInfos();
		}
		catch (Exception)
		{
			browser = new BrowserProcess.Unknown();
			return;
		}
		Hold(processes.FirstOrDefault(info => info.Kind == CoreWebView2ProcessKind.Browser)?.ProcessId);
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
		if (environment is not null) environment.BrowserProcessExited -= OnBrowserProcessExited;
		View.Close();
		if (browser is BrowserProcess.Held held) held.Process.Dispose();
	}

	/// <summary>
	/// Holds WebView2's browser process <paramref name="id"/> by its handle, if it still runs; none: the environment
	/// lists no browser, which it does once it ended.
	/// </summary>
	void Hold(int? id)
	{
		if (browser is BrowserProcess.Held { Process.Id: var heldId } && heldId == id) return;
		if (browser is BrowserProcess.Held held) held.Process.Dispose();
		browser = new BrowserProcess.Ended();
		if (id is not { } running) return;
		Process? process = null;
		try
		{
			process = Process.GetProcessById(running);
			// Opened now and kept: its exit is read from this handle, never from an id another process may get later.
			_ = process.SafeHandle;
			browser = new BrowserProcess.Held(process);
		}
		catch (Exception error) when (error is ArgumentException or InvalidOperationException)
		{
			// It ended already.
			process?.Dispose();
		}
		catch (Win32Exception)
		{
			// It runs but cannot be opened: unknown, never taken for ended (Astra, the Polish re-review); the
			// environment still says when it ends.
			process?.Dispose();
			browser = new BrowserProcess.Unknown();
		}
	}

	/// <inheritdoc/>
	public bool BrowserExited => browser switch
	{
		BrowserProcess.Held held => held.Process.HasExited,
		BrowserProcess.Ended => true,
		_ => false,
	};

	/// <summary>Every process of the environment's browser ended (also at a close: then the model is closed).</summary>
	void OnBrowserProcessExited(CoreWebView2Environment sender, CoreWebView2BrowserProcessExitedEventArgs args)
	{
		if (browser is BrowserProcess.Held held) held.Process.Dispose();
		browser = new BrowserProcess.Ended();
		model.BrowserExited();
	}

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
	public bool ScriptServes(Uri origin) => bridge!.ScriptServes(origin);

	/// <inheritdoc/>
	public void Gone(WebViewEnd reason) => events.Gone(this, reason);

	/// <inheritdoc/>
	public void EndApp(Exception error) => App.End(error);

	/// <summary>Tells the model if the script <paramref name="sent"/> fails, with the document it was sent to.</summary>
	async void ObserveScript(Task sent)
	{
		int generation = model.Generation;
		try
		{
			await sent;
		}
		catch (Exception error)
		{
			model.ScriptFailed(error, generation);
		}
	}

	/// <summary>Tells the model if the install <paramref name="installing"/> fails.</summary>
	async void ObserveInstall(Task installing)
	{
		int signIn = model.SignIns;
		try
		{
			await installing;
		}
		catch (Exception error)
		{
			model.InstallFailed(error, signIn);
		}
	}

	void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
	{
		var decision = args.IsRedirected
			? model.Redirecting(args.Uri)
			: model.NavigationStarting(args.NavigationId, args.Uri);
		if (decision == Navigation.Allow) return;
		args.Cancel = true;
		// Only a person's click opens another app; a page's script or a redirect does not.
		if (decision == Navigation.OpenOutside && args.IsUserInitiated && !args.IsRedirected) OpenOutside(args.Uri);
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

	/// <summary>
	/// A message of the top-level document (WebView2 delivers no frame's here), read only when it is from the Pi's
	/// origin.
	/// </summary>
	void OnWebMessage(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
	{
		string source = args.Source;
		if (model.Admits(source)) model.Message(source, args.WebMessageAsJson);
	}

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

/// <summary>WebView2's browser process as a web view knows it.</summary>
abstract record BrowserProcess
{
	/// <summary>Not known yet.</summary>
	public sealed record Unknown : BrowserProcess;

	/// <summary>Running when looked up, held by <paramref name="Process"/>'s handle.</summary>
	public sealed record Held(Process Process) : BrowserProcess;

	/// <summary>Ended (the environment listed none, it could not be opened, or the environment said so).</summary>
	public sealed record Ended : BrowserProcess;
}
