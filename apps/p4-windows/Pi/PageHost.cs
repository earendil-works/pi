// One web view showing the Pi's page, and everything that lives and dies with it: the app's link to the page (PageLink
// in Pi.Core: the host bridge's scripts, which it runs with WebView2, and the pointer as the page hears of it), the
// sign-in's scripts, which it runs through DevTools' `Runtime.evaluate` (PageScript), the document there inert while
// the window covers it (PageInert, its scripts through DevTools too), and WebView2's navigation, message and process
// events, each told to the window's model of the page (PageModel in Pi.Core), which signs in, says what the window
// shows and decides what to do. This is the model's view: it does what the model asks with WebView2. The window
// (PiWindow.xaml.cs) measures, follows the cursor, draws the cover and marks the caption; it makes a new PageHost when
// the window's table needs one after this one's browser ended (at once to recover a page or a sign-in, else at the
// person's Reload or Sign in, or the load once measured), which starts where the table left this one (`WindowStart`). A
// host that is closed changes nothing more: its late events are dropped and its unfinished work ends quietly.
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

/// <summary>
/// What the window hears from its page: what it shows, where it may drag, the page's appearance, the web view gone.
/// </summary>
/// <param name="State">What the window shows now (the cover in every state but shown).</param>
/// <param name="Drag">The point the window may drag from (none: nowhere), as the page answered it.</param>
/// <param name="Follow">The page's light or dark preference, which the window follows.</param>
/// <param name="Gone">
/// The window's table needs a new web view after this one's browser ended: this one is closed and shows nothing more;
/// the next one starts from the start given.
/// </param>
/// <param name="Uncovered">The page shown is inert no more: it can take the focus (PageInert).</param>
sealed record PageEvents(
	Action<WindowState> State,
	Action<CssPoint?> Drag,
	Action<Appearance> Follow,
	Action<PageHost, WindowStart> Gone,
	Action<PageHost> Uncovered);

/// <summary>One web view showing the Pi's page.</summary>
sealed class PageHost : IPageView
{
	readonly PageEvents events;
	readonly PageModel model;
	/// <summary>The document there inert while the window covers it, its focus kept.</summary>
	readonly PageInert inert;
	/// <summary>What the Pi's channel needs in the web view before it signs in (the stand-in serves its page).</summary>
	readonly Action<CoreWebView2> prepare;
	/// <summary>The Pi's profile key (PiProfile), from its channel.</summary>
	readonly string key;
	// Set in StartAsync before SetUp, before the model starts: the model loads, reloads and runs scripts only once
	// started (those calls below use it unchecked); the link's calls go nowhere before (a host whose browser ended while
	// it started).
	CoreWebView2? core;
	/// <summary>The app's link to the page; a pointer or a cover before it is set up goes nowhere.</summary>
	PageLink? link;
	SafeAreas? areas;
	/// <summary>WebView2's environment, once started: it says when its browser ended.</summary>
	CoreWebView2Environment? environment;
	/// <summary>WebView2's browser process as known last: unknown, held by its handle, or found ended.</summary>
	BrowserProcess browser = new BrowserProcess.Unknown();
	/// <summary>The address of the document there as WebView2 said it last (kept once the browser ended).</summary>
	string? address;

	/// <summary>The web view, in the page's background colour until the page draws.</summary>
	public WebView2 View { get; }

	/// <summary>What the window shows now.</summary>
	public WindowState State => model.State;

	/// <summary>
	/// A web view not started yet (<see cref="StartAsync"/>), painted <paramref name="background"/>, for the Pi at the
	/// other end of <paramref name="channel"/>, which <paramref name="prepare"/> makes ready in the web view, starting
	/// from <paramref name="start"/> (PageModel).
	/// </summary>
	public PageHost(
		Color background, IPiChannel channel, Action<CoreWebView2> prepare, PageEvents events, WindowStart start)
	{
		View = new WebView2 { DefaultBackgroundColor = background };
		this.events = events;
		this.prepare = prepare;
		key = channel.Key;
		model = new PageModel(channel, this, start, PageTimes.App);
		inert = new PageInert(
			(method, parameters) => core!.CallDevToolsProtocolMethodAsync(method, parameters).AsTask(),
			() =>
			{
				if (model.Closed) return;
				// The window first: the pointer's script may raise an event that covers the page again.
				events.Uncovered(this);
				link?.GiveAgain();
			},
			App.End);
	}

	/// <summary>
	/// Starts the web view in <paramref name="started"/>, then the model from where the window's table is
	/// (<see cref="WindowStart"/>: a sign-in, or the route's load).
	/// </summary>
	public async Task StartAsync(Task<CoreWebView2Environment> started)
	{
		// From the environment's start to the web view set up, a browser that ends is caught here, wherever it ended, and
		// any failure once the window closed meanwhile is dropped (the environment's own start among them).
		try
		{
			var ready = await started;
			if (model.Closed) return;
			environment = ready;
			ready.BrowserProcessExited += OnBrowserProcessExited;
			HoldBrowser(ready);
			await View.EnsureCoreWebView2Async(ready, PiWebView.ControllerOptions(ready, key));
			if (model.Closed) return;
			core = View.CoreWebView2;
			Hold((int)core.BrowserProcessId);
			core.ProcessFailed += OnProcessFailed;
			// Before the first navigation: every document of this web view starts inert.
			await core.AddScriptToExecuteOnDocumentCreatedAsync(PageInert.DocumentCreated);
			if (model.Closed) return;
			SetUp(core);
		}
		catch (Exception) when (model.Closed)
		{
			// Closed while it started (the window closed in its first moments).
			return;
		}
		catch (Exception) when (BrowserGone)
		{
			model.BrowserExited();
			return;
		}
		// One that ended before ProcessFailed was subscribed is never told by it.
		if (BrowserGone)
		{
			model.BrowserExited();
			return;
		}
		model.Start();
	}

	/// <summary>
	/// Sets <paramref name="started"/> up: page zoom 1 (the safe areas are the page's CSS pixels), no browser chrome,
	/// the bridge, the channel's preparation and the events. DevTools and the browser's own keys (reload, find, print)
	/// stay as WebView2 has them in every build while the app is a developer's; the packaged app decides them
	/// (ERNDL-1087).
	/// </summary>
	void SetUp(CoreWebView2 started)
	{
		started.Settings.IsZoomControlEnabled = false;
		started.Settings.IsPinchZoomEnabled = false;
		started.Settings.IsSwipeNavigationEnabled = false;
		started.Settings.IsStatusBarEnabled = false;
		link = new PageLink(
			source => started.ExecuteScriptAsync(source).AsTask(), model.ScriptFailed, model.Delivered, events.Drag,
			App.End);
		if (areas is not null) link.Update(areas);
		prepare(started);
		started.NavigationStarting += OnNavigationStarting;
		started.NewWindowRequested += OnNewWindowRequested;
		// A frame's link to another app's scheme never reaches NavigationStarting: WebView2 asks here, and the window
		// opens another app only from its own decisions (PageNavigation).
		started.LaunchingExternalUriScheme += (_, args) => args.Cancel = true;
		started.SourceChanged += OnSourceChanged;
		started.ContentLoading += OnContentLoading;
		started.NavigationCompleted += OnNavigationCompleted;
		started.WebMessageReceived += OnWebMessage;
	}

	/// <summary>
	/// Holds the browser process <paramref name="environment"/> lists; an environment that lists none has lost it. One
	/// that cannot say leaves it unknown (taken for ended, it hid the start's own error); the environment's own event
	/// still says when it ends.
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

	/// <summary>
	/// The cursor is at <paramref name="at"/> in the titlebar area (none: not in it): given to the page when it moved.
	/// </summary>
	public void PointerAt(CssPoint? at)
	{
		if (!model.Closed) link?.PointerAt(at);
	}

	/// <summary>The window's safe areas changed: to the page, and the route loaded if it waited for them.</summary>
	public void Update(SafeAreas measured)
	{
		if (model.Closed) return;
		areas = measured;
		link?.Update(measured);
		model.Measured();
	}

	/// <summary>The person pressed Sign in or Reload on the cover: the window signs in; whether it was taken.</summary>
	public bool SignIn() => model.SignIn();

	/// <summary>The person pressed Show anyway on the cover: the page there is shown; whether it was taken.</summary>
	public bool ShowAnyway() => model.ShowAnyway();

	/// <summary>Ends this web view: nothing it still does or hears changes the window from now on.</summary>
	public void Close()
	{
		model.Close();
		// Nothing waiting in the bridge runs in the closed web view.
		link?.Trust(null);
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
			// It runs but cannot be opened: unknown, never taken for ended; the environment still says when it ends.
			process?.Dispose();
			browser = new BrowserProcess.Unknown();
		}
	}

	/// <inheritdoc/>
	public bool BrowserGone => browser switch
	{
		BrowserProcess.Held held => held.Process.HasExited,
		BrowserProcess.Ended => true,
		_ => false,
	};

	/// <summary>Every process of the environment's browser ended (also at a close: then the model is closed).</summary>
	void OnBrowserProcessExited(CoreWebView2Environment sender, CoreWebView2BrowserProcessExitedEventArgs args)
	{
		Ended();
		model.BrowserExited();
	}

	/// <summary>The browser process is known ended: its handle let go.</summary>
	void Ended()
	{
		if (browser is BrowserProcess.Held held) held.Process.Dispose();
		browser = new BrowserProcess.Ended();
	}

	/// <inheritdoc/>
	public void Show(WindowState state)
	{
		// The page's pointer leaves as the cover rises, before the window hears of it.
		link?.Show(state);
		// What the table says now: a browser's end heard inside the pointer's leave (its script into the dead web view)
		// moved it, and the window drew that already. Retired, the next web view draws its own.
		if (model.Closed) return;
		inert.Show(model.State);
		events.State(model.State);
	}

	// The link's calls below reach a host not set up yet only when its browser ended while it started: they go nowhere.

	/// <inheritdoc/>
	public void Trust(Uri? origin) => link?.Trust(origin);

	/// <inheritdoc/>
	public void Speak(bool speaks) => link?.Speak(speaks);

	/// <inheritdoc/>
	public long? SendHello() => link?.SendHello();

	/// <inheritdoc/>
	public void GiveAgain() => link?.GiveAgain();

	/// <inheritdoc/>
	public void Answered(PageMessage.Pointer answer) => link?.Answered(answer);

	/// <inheritdoc/>
	public void Follow(Appearance preference) => events.Follow(preference);

	/// <inheritdoc/>
	public void Report(string why) => Trace.WriteLine($"Pi: the host bridge: {why}");

	/// <inheritdoc/>
	public string? Address => address;

	/// <inheritdoc/>
	public void Navigate(string address) => core!.Navigate(address);

	/// <inheritdoc/>
	public void Reload() => core!.Reload();

	/// <inheritdoc/>
	public void Stop() => core!.Stop();

	/// <inheritdoc/>
	public async Task<string> EvaluateAsync(string script) =>
		PageScript.Value(await core!.CallDevToolsProtocolMethodAsync(PageScript.Method, PageScript.Parameters(script)));

	/// <inheritdoc/>
	public void Gone(WindowStart next)
	{
		// Nothing waiting in the bridge runs in a web view that is done.
		link?.Trust(null);
		events.Gone(this, next);
	}

	/// <inheritdoc/>
	public void EndApp(Exception error) => App.End(error);

	void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
	{
		var cause = new NavigationCause(args.IsUserInitiated, args.IsRedirected);
		var decision = model.NavigationStarting(args.NavigationId, args.Uri, cause);
		args.Cancel = decision is not Navigation.Allow;
		OpenOutside(decision);
	}

	void OnNewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
	{
		// Never a window of WebView2's own.
		args.Handled = true;
		OpenOutside(model.NewWindow(args.Uri, args.IsUserInitiated));
	}

	/// <summary>
	/// Opens the address <paramref name="decision"/> gives the person's default app, if it does; one that fails to open
	/// changes nothing here.
	/// </summary>
	static void OpenOutside(Navigation decision)
	{
		if (decision is Navigation.OpenOutside open) _ = Launcher.LaunchUriAsync(open.Address);
	}

	/// <summary>The address of the document there changed: a new document's, or a move inside it.</summary>
	void OnSourceChanged(CoreWebView2 sender, CoreWebView2SourceChangedEventArgs args)
	{
		address = sender.Source;
		model.SourceChanged(args.IsNewDocument);
	}

	void OnContentLoading(CoreWebView2 sender, CoreWebView2ContentLoadingEventArgs args) =>
		// The new document's address: WebView2 raises SourceChanged before ContentLoading. With two commits queued back
		// to back, the first may be told the second's address: only a document replaced already is mislabelled, and the
		// second's own ContentLoading follows.
		model.ContentLoading(args.NavigationId, args.IsErrorPage, sender.Source);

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
	/// A message of the top-level document (WebView2 delivers no frame's here), taken by the model from the Pi's origin
	/// only.
	/// </summary>
	void OnWebMessage(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args) =>
		model.Message(args.Source, args.WebMessageAsJson);

	/// <summary>
	/// The page's process ended: the model decides (PageModel.RendererExited). The browser's ended: the model's table
	/// makes a new web view.
	/// </summary>
	void OnProcessFailed(CoreWebView2 sender, CoreWebView2ProcessFailedEventArgs args)
	{
		switch (args.ProcessFailedKind)
		{
			case CoreWebView2ProcessFailedKind.RenderProcessExited:
				// Before the model covers the page: the next document starts inert.
				inert.ProcessEnded();
				model.RendererExited();
				break;
			case CoreWebView2ProcessFailedKind.BrowserProcessExited:
				// Known ended from now on, also for a start still setting the web view up (its next call's failure is the
				// browser's, not the app's).
				Ended();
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

	/// <summary>Ended (the environment listed none, it was gone when looked up, or the environment said so).</summary>
	public sealed record Ended : BrowserProcess;
}
